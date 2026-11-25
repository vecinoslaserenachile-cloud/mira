import ExcelJS from 'exceljs';
import type { CycleLabel, MediaOriginType, PostFormat, SentimentType, SourceChannel } from '../types/intel.ts';
import {
  addApiErrorLog,
  addAuditLog,
  addSyncRun,
  getAllAccounts,
  getSetting,
  setSetting,
  upsertAccount,
  upsertPost,
  upsertSnapshot,
} from './db.ts';
import { evaluateAllAlertRules } from './alerts.ts';
import { reindexAllPosts } from './indexer.ts';

export interface NormalizedIngestPayload {
  accounts?: Array<{
    handle: string;
    name: string;
    category?: string;
    network?: string;
    followers: number;
  }>;
  snapshots?: Array<{
    handle: string;
    snapshot_date?: string;
    cycle_label?: CycleLabel;
    week_index?: number;
    followers?: number;
    posts_count?: number;
    likes?: number;
    comments?: number;
    er_percent?: number;
    ppi_score?: number;
  }>;
  posts?: Array<{
    post_id?: string;
    handle: string;
    published_at?: string;
    format?: string;
    source_media?: string;
    caption: string;
    hashtags?: string[] | string;
    likes?: number;
    comments?: number;
    er_percent?: number;
    sentiment?: string;
  }>;
}

function normalizeFormat(raw?: string): PostFormat {
  const v = (raw || '').toLowerCase();
  if (v.includes('reel') || v.includes('short')) return 'Reel';
  if (v.includes('video')) return 'Video';
  if (v.includes('carrusel') || v.includes('carousel') || v.includes('album') || v.includes('sidecar')) return 'Carrusel';
  return 'Imagen';
}

function normalizeSourceMedia(raw?: string): MediaOriginType {
  const v = (raw || '').toLowerCase();
  if (v.includes('prensa') || v.includes('diario') || v.includes('news')) return 'Prensa Digital';
  if (v.includes('radio')) return 'Radio Regional';
  if (v.includes('tv') || v.includes('telev')) return 'Televisión';
  if (v.includes('web') || v.includes('portal')) return 'Portales Web';
  return 'Redes Sociales';
}

function normalizeSentiment(raw?: string, caption = ''): SentimentType {
  const v = (raw || '').toLowerCase();
  if (v.includes('pos')) return 'Positivo';
  if (v.includes('neg')) return 'Negativo';
  if (v.includes('neu')) return 'Neutral';
  const low = caption.toLowerCase();
  if (low.includes('avance') || low.includes('mejora') || low.includes('éxito') || low.includes('exito') || low.includes('optimiza')) {
    return 'Positivo';
  }
  if (low.includes('retraso') || low.includes('alerta') || low.includes('congestión') || low.includes('congestion')) {
    return 'Negativo';
  }
  return 'Neutral';
}

function extractHashtags(raw: string[] | string | undefined, caption: string): string[] {
  const set = new Set<string>();
  if (Array.isArray(raw)) {
    for (const h of raw) {
      const clean = String(h).trim();
      if (clean) set.add(clean.startsWith('#') ? clean : `#${clean}`);
    }
  } else if (typeof raw === 'string') {
    for (const token of raw.split(/[\s,;]+/)) {
      const clean = token.trim();
      if (clean) set.add(clean.startsWith('#') ? clean : `#${clean}`);
    }
  }
  const matches = caption.match(/#[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_]+/g);
  if (matches) {
    for (const m of matches) set.add(m);
  }
  return Array.from(set);
}

export async function processNormalizedIngest(
  payload: NormalizedIngestPayload,
  channel: SourceChannel,
  actorRole: string,
  ipAddress = ''
): Promise<{
  accounts_processed: number;
  snapshots_processed: number;
  posts_processed: number;
  reindex: { terms_indexed: number; matches_found: number };
}> {
  const existingAccounts = await getAllAccounts();
  const handleToAccount = new Map(existingAccounts.map((a) => [a.handle.toLowerCase(), a]));

  let accountsProcessed = 0;
  let snapshotsProcessed = 0;
  let postsProcessed = 0;

  for (const acc of payload.accounts ?? []) {
    if (!acc.handle) continue;
    const saved = await upsertAccount({
      handle: acc.handle,
      name: acc.name || acc.handle,
      category: acc.category || 'Institucional',
      network: acc.network || 'Instagram',
      followers: Number(acc.followers || 0),
    });
    handleToAccount.set(saved.handle.toLowerCase(), saved);
    accountsProcessed += 1;
  }

  for (const snap of payload.snapshots ?? []) {
    if (!snap.handle) continue;
    const normHandle = snap.handle.startsWith('@') ? snap.handle.trim() : `@${snap.handle.trim()}`;
    let acc = handleToAccount.get(normHandle.toLowerCase());
    if (!acc) {
      acc = await upsertAccount({
        handle: normHandle,
        name: normHandle,
        followers: Number(snap.followers || 10000),
      });
      handleToAccount.set(acc.handle.toLowerCase(), acc);
      accountsProcessed += 1;
    }
    const followers = Number(snap.followers || acc.followers || 10000);
    const likes = Number(snap.likes || 0);
    const comments = Number(snap.comments || 0);
    const er =
      snap.er_percent !== undefined
        ? Number(snap.er_percent)
        : followers > 0
          ? Number((((likes + comments) / followers) * 100).toFixed(2))
          : 0;
    const ppi =
      snap.ppi_score !== undefined
        ? Number(snap.ppi_score)
        : Number(Math.min(99, Math.max(20, er * 17.5 + 8)).toFixed(1));

    await upsertSnapshot({
      account_id: acc.id,
      snapshot_date: snap.snapshot_date || new Date().toISOString().slice(0, 10),
      cycle_label: snap.cycle_label === 'anterior' ? 'anterior' : 'actual',
      week_index: snap.week_index ?? 4,
      followers,
      posts_count: Number(snap.posts_count || 1),
      likes,
      comments,
      er_percent: er,
      ppi_score: ppi,
      source_channel: channel,
    });
    snapshotsProcessed += 1;
  }

  for (let i = 0; i < (payload.posts ?? []).length; i++) {
    const p = payload.posts![i];
    if (!p.handle || !p.caption) continue;
    const normHandle = p.handle.startsWith('@') ? p.handle.trim() : `@${p.handle.trim()}`;
    let acc = handleToAccount.get(normHandle.toLowerCase());
    if (!acc) {
      acc = await upsertAccount({
        handle: normHandle,
        name: normHandle,
        followers: 25000,
      });
      handleToAccount.set(acc.handle.toLowerCase(), acc);
      accountsProcessed += 1;
    }

    const likes = Math.max(0, Number(p.likes || 0));
    const comments = Math.max(0, Number(p.comments || 0));
    const er =
      p.er_percent !== undefined
        ? Number(p.er_percent)
        : acc.followers > 0
          ? Number((((likes + comments) / acc.followers) * 100).toFixed(2))
          : 0;

    const postId = p.post_id?.trim() || `${channel}_${Date.now()}_${i}`;
    await upsertPost({
      post_id: postId,
      account_id: acc.id,
      handle: acc.handle,
      published_at: (p.published_at || new Date().toISOString()).slice(0, 10),
      format: normalizeFormat(p.format),
      source_media: normalizeSourceMedia(p.source_media),
      caption: String(p.caption).trim(),
      hashtags: extractHashtags(p.hashtags, String(p.caption)),
      likes,
      comments,
      er_percent: er,
      sentiment: normalizeSentiment(p.sentiment, String(p.caption)),
      source_channel: channel,
    });
    postsProcessed += 1;
  }

  const reindex = await reindexAllPosts();
  await evaluateAllAlertRules(actorRole, ipAddress);
  const totalProcessed = accountsProcessed + snapshotsProcessed + postsProcessed;

  await addSyncRun({
    channel,
    status: 'success',
    records_processed: totalProcessed,
    details: `Ingesta normalizada (${accountsProcessed} cuentas, ${snapshotsProcessed} cortes, ${postsProcessed} publicaciones).`,
  });

  await addAuditLog({
    actor_role: actorRole,
    action: `INGEST_${channel.toUpperCase()}`,
    entity_type: 'ingestion',
    entity_id: channel,
    details: `Procesados ${totalProcessed} registros e indexados ${reindex.matches_found} hallazgos semánticos.`,
    ip_address: ipAddress,
  });

  return {
    accounts_processed: accountsProcessed,
    snapshots_processed: snapshotsProcessed,
    posts_processed: postsProcessed,
    reindex: { terms_indexed: reindex.terms_indexed, matches_found: reindex.matches_found },
  };
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export async function parseSpreadsheetBuffer(
  buffer: Buffer,
  filename: string
): Promise<{
  detected_columns: string[];
  row_count: number;
  validation_errors: string[];
  normalized: NormalizedIngestPayload;
  preview_rows: Array<Record<string, unknown>>;
}> {
  const rows: Array<Record<string, string>> = [];
  const lowerName = filename.toLowerCase();

  if (lowerName.endsWith('.xlsx')) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
      return {
        detected_columns: [],
        row_count: 0,
        validation_errors: ['El archivo XLSX no contiene hojas de cálculo legibles.'],
        normalized: {},
        preview_rows: [],
      };
    }
    const headers: string[] = [];
    worksheet.eachRow((row, rowNumber) => {
      const vals = (row.values as Array<unknown>).slice(1).map((v) => {
        if (v && typeof v === 'object' && 'text' in v) return String((v as { text: string }).text);
        return v === null || v === undefined ? '' : String(v);
      });
      if (rowNumber === 1) {
        for (const h of vals) headers.push(h.trim());
      } else if (vals.some((v) => v.trim().length > 0)) {
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          if (h) obj[h] = (vals[idx] ?? '').trim();
        });
        rows.push(obj);
      }
    });
  } else {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      return {
        detected_columns: [],
        row_count: 0,
        validation_errors: ['El CSV debe contener una fila de encabezados y al menos una fila de datos.'],
        normalized: {},
        preview_rows: [],
      };
    }
    const headerLine = lines[0];
    const delimiter = headerLine.includes('\t')
      ? '\t'
      : headerLine.includes(';') && !headerLine.includes(',')
        ? ';'
        : ',';
    const headers = parseCsvLine(headerLine, delimiter);
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i], delimiter);
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = (cols[idx] ?? '').trim();
      });
      rows.push(obj);
    }
  }

  const detected_columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const validation_errors: string[] = [];

  const getField = (r: Record<string, string>, candidates: string[]): string => {
    const keys = Object.keys(r);
    for (const c of candidates) {
      const found = keys.find((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === c.toLowerCase().replace(/[^a-z0-9]/g, ''));
      if (found && r[found]) return r[found];
    }
    return '';
  };

  const posts: NonNullable<NormalizedIngestPayload['posts']> = [];
  const snapshots: NonNullable<NormalizedIngestPayload['snapshots']> = [];
  const accountsMap = new Map<string, NonNullable<NormalizedIngestPayload['accounts']>[number]>();

  rows.forEach((r, idx) => {
    const handle = getField(r, ['handle', 'account', 'cuenta', 'page', 'perfil', 'author']);
    if (!handle) {
      validation_errors.push(`Fila ${idx + 2}: Falta columna de identificador/handle de cuenta.`);
      return;
    }

    const name = getField(r, ['name', 'nombre', 'account_name', 'page_name']) || handle;
    const followersRaw = Number(getField(r, ['followers', 'seguidores', 'fans']).replace(/[^0-9.]/g, '') || 0);
    if (followersRaw > 0 || !accountsMap.has(handle)) {
      accountsMap.set(handle, {
        handle,
        name,
        followers: followersRaw || 50000,
        category: getField(r, ['category', 'categoria']) || 'Institucional',
        network: getField(r, ['network', 'red']) || 'Instagram',
      });
    }

    const caption = getField(r, ['caption', 'message', 'text', 'texto', 'mensaje', 'descripcion']);
    const likes = Number(getField(r, ['likes', 'megusta', 'reactions']).replace(/[^0-9.]/g, '') || 0);
    const comments = Number(getField(r, ['comments', 'comentarios']).replace(/[^0-9.]/g, '') || 0);
    const erRaw = Number(getField(r, ['er_percent', 'er', 'engagement_rate', 'tasa_interaccion']).replace(/[^0-9.]/g, '') || 0);
    const ppiRaw = Number(getField(r, ['ppi', 'ppi_score']).replace(/[^0-9.]/g, '') || 0);
    const dateVal = getField(r, ['published_at', 'date', 'fecha', 'snapshot_date', 'created_time']) || new Date().toISOString().slice(0, 10);

    if (caption) {
      posts.push({
        post_id: getField(r, ['post_id', 'postid', 'id']) || undefined,
        handle,
        published_at: dateVal.slice(0, 10),
        format: getField(r, ['format', 'formato', 'type', 'tipo']) || 'Imagen',
        source_media: getField(r, ['source_media', 'medio', 'canal', 'origen', 'channel']) || 'Redes Sociales',
        caption,
        hashtags: getField(r, ['hashtags', 'etiquetas']),
        likes,
        comments,
        er_percent: erRaw || undefined,
        sentiment: getField(r, ['sentiment', 'sentimiento']) || undefined,
      });
    } else if (erRaw > 0 || ppiRaw > 0 || likes > 0) {
      snapshots.push({
        handle,
        snapshot_date: dateVal.slice(0, 10),
        cycle_label: getField(r, ['cycle', 'ciclo', 'cycle_label']).toLowerCase().includes('ant') ? 'anterior' : 'actual',
        week_index: Number(getField(r, ['week', 'semana', 'week_index']) || 4),
        followers: followersRaw || undefined,
        posts_count: Number(getField(r, ['posts_count', 'publicaciones']) || 1),
        likes,
        comments,
        er_percent: erRaw || undefined,
        ppi_score: ppiRaw || undefined,
      });
    } else {
      validation_errors.push(`Fila ${idx + 2}: Sin texto de publicación ni métricas válidas.`);
    }
  });

  return {
    detected_columns,
    row_count: rows.length,
    validation_errors: validation_errors.slice(0, 12),
    normalized: {
      accounts: Array.from(accountsMap.values()),
      snapshots,
      posts,
    },
    preview_rows: rows.slice(0, 8),
  };
}

function sanitizeUrlForLog(rawUrl: string): string {
  return rawUrl.replace(/([?&](?:token|key|api_key|secret)=)[^&]+/gi, '$1***');
}

function redactSecret(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join('***');
}

function mapKarmaNetwork(raw?: string, profileId = ''): string {
  const clean = (raw || '').trim().toLowerCase();
  if (clean.includes('facebook') || clean === 'fb') return 'facebook';
  if (clean.includes('youtube') || clean === 'yt') return 'youtube';
  if (clean.includes('twitter') || clean === 'x' || clean.includes('x /')) return 'twitter';
  if (clean.includes('linkedin')) return 'linkedin';
  if (clean.includes('tiktok')) return 'tiktok';
  if (clean.includes('instagram') || clean === 'ig') return 'instagram';
  if (/^\d{10,}$/.test(profileId.trim())) return 'facebook';
  return 'instagram';
}

function interpretHttpError(status: number, network: string, profileId: string): string {
  if (status === 401) {
    return `HTTP 401 No autorizado en Fanpage Karma (perfil ${profileId}, red ${network}): token inválido, expirado o no reconocido.`;
  }
  if (status === 403) {
    return `HTTP 403 Acceso denegado en Fanpage Karma (perfil ${profileId}, red ${network}): tu plan/token no tiene permisos para este endpoint o perfil.`;
  }
  if (status === 404) {
    return `HTTP 404 No encontrado en Fanpage Karma (perfil ${profileId}, red ${network}): verifica que el ID/usuario exista en esa red.`;
  }
  if (status === 429) {
    return `HTTP 429 Límite de tasa excedido en Fanpage Karma (perfil ${profileId}).`;
  }
  return `Fanpage Karma respondió HTTP ${status} para ${network}/${profileId}.`;
}

export async function runFanpageKarmaSync(
  actorRole: string,
  ipAddress = '',
  options?: { profileId?: string; network?: string; period?: string }
): Promise<{
  ok: boolean;
  configured: boolean;
  http_status?: number;
  errors_logged: number;
  message: string;
  records_processed: number;
}> {
  const apiKey = process.env.FANPAGE_KARMA_API_KEY?.trim();
  if (!apiKey) {
    const msg = 'FANPAGE_KARMA_API_KEY no está configurada en el entorno del servidor (Secrets).';
    await addSyncRun({
      channel: 'fanpage_karma',
      status: 'warning',
      records_processed: 0,
      details: msg,
    });
    await addApiErrorLog({
      channel: 'fanpage_karma',
      endpoint: 'https://app.fanpagekarma.com/api/v1/{network}/{profileId}/posts?token=***',
      http_status: 0,
      error_code: 'MISSING_API_KEY',
      message: msg,
      response_body: 'Variable FANPAGE_KARMA_API_KEY vacía o ausente en process.env.',
      context_info: 'Configuración de Secrets',
    });
    return {
      ok: false,
      configured: false,
      http_status: 0,
      errors_logged: 1,
      message: msg,
      records_processed: 0,
    };
  }

  type KarmaTarget = { network: string; profileId: string; displayHandle: string };
  const targets: KarmaTarget[] = [];

  if (options?.profileId?.trim()) {
    const cleanId = options.profileId.trim().replace(/^@/, '');
    const net = mapKarmaNetwork(options.network, cleanId);
    targets.push({
      network: net,
      profileId: cleanId,
      displayHandle: /^\d+$/.test(cleanId) ? cleanId : `@${cleanId}`,
    });
  } else {
    const profileIdsRaw = process.env.FANPAGE_KARMA_PROFILE_IDS?.trim() || '';
    if (profileIdsRaw) {
      for (const entry of profileIdsRaw.split(',').map((s) => s.trim()).filter(Boolean)) {
        const colonIdx = entry.indexOf(':');
        if (colonIdx > 0) {
          const netPart = entry.slice(0, colonIdx).trim();
          const idPart = entry.slice(colonIdx + 1).trim().replace(/^@/, '');
          if (idPart) {
            targets.push({
              network: mapKarmaNetwork(netPart, idPart),
              profileId: idPart,
              displayHandle: /^\d+$/.test(idPart) ? idPart : `@${idPart}`,
            });
          }
        } else {
          const cleanId = entry.replace(/^@/, '');
          targets.push({
            network: mapKarmaNetwork('', cleanId),
            profileId: cleanId,
            displayHandle: /^\d+$/.test(cleanId) ? cleanId : `@${cleanId}`,
          });
        }
      }
    } else {
      const dbAccounts = await getAllAccounts();
      for (const acc of dbAccounts) {
        const netLow = acc.network.toLowerCase();
        if (netLow.includes('noticia') || netLow.includes('prensa') || netLow.includes('rss')) continue;
        const cleanId = acc.handle.trim().replace(/^@/, '');
        if (!cleanId) continue;
        targets.push({
          network: mapKarmaNetwork(acc.network, cleanId),
          profileId: cleanId,
          displayHandle: acc.handle.trim(),
        });
      }
    }
  }

  if (targets.length === 0) {
    return {
      ok: false,
      configured: true,
      http_status: 0,
      errors_logged: 0,
      message: 'No hay cuentas sociales registradas ni FANPAGE_KARMA_PROFILE_IDS definido.',
      records_processed: 0,
    };
  }

  const posts: NonNullable<NormalizedIngestPayload['posts']> = [];
  const snapshots: NonNullable<NormalizedIngestPayload['snapshots']> = [];
  let errorsLogged = 0;
  let lastHttpStatus: number | undefined;
  let lastErrorMessage = '';

  const periodParam =
    options?.period && /^\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}$/.test(options.period.trim())
      ? `&period=${encodeURIComponent(options.period.trim())}`
      : '';

  for (const target of targets) {
    const url = `https://app.fanpagekarma.com/api/v1/${encodeURIComponent(target.network)}/${encodeURIComponent(target.profileId)}/posts?token=${encodeURIComponent(apiKey)}${periodParam}`;
    const safeUrl = sanitizeUrlForLog(url);
    try {
      const resp = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      const rawText = await resp.text().catch(() => '');

      if (!resp.ok) {
        lastHttpStatus = resp.status;
        const interpreted = interpretHttpError(resp.status, target.network, target.profileId);
        lastErrorMessage = interpreted;
        errorsLogged += 1;
        await addApiErrorLog({
          channel: 'fanpage_karma',
          endpoint: safeUrl,
          http_status: resp.status,
          error_code: `HTTP_${resp.status}`,
          message: interpreted,
          response_body: redactSecret(rawText || resp.statusText || 'Sin cuerpo de respuesta', apiKey),
          context_info: `Red: ${target.network} · Perfil: ${target.profileId}`,
        });
        if (resp.status === 401) {
          break;
        }
        continue;
      }

      let json: { data?: Array<Record<string, unknown>>; error?: unknown; message?: unknown } = {};
      try {
        json = JSON.parse(rawText) as { data?: Array<Record<string, unknown>>; error?: unknown; message?: unknown };
      } catch {
        lastHttpStatus = resp.status;
        lastErrorMessage = `Fanpage Karma devolvió respuesta no JSON (HTTP ${resp.status}) para ${target.profileId}.`;
        errorsLogged += 1;
        await addApiErrorLog({
          channel: 'fanpage_karma',
          endpoint: safeUrl,
          http_status: resp.status,
          error_code: 'INVALID_JSON',
          message: lastErrorMessage,
          response_body: redactSecret(rawText, apiKey),
          context_info: `Red: ${target.network} · Perfil: ${target.profileId}`,
        });
        continue;
      }

      if (json.error) {
        lastHttpStatus = resp.status;
        lastErrorMessage = `Fanpage Karma reportó error en payload (HTTP ${resp.status}): ${String(json.message || json.error)}`;
        errorsLogged += 1;
        await addApiErrorLog({
          channel: 'fanpage_karma',
          endpoint: safeUrl,
          http_status: resp.status,
          error_code: 'API_PAYLOAD_ERROR',
          message: lastErrorMessage,
          response_body: redactSecret(rawText, apiKey),
          context_info: `Red: ${target.network} · Perfil: ${target.profileId}`,
        });
        continue;
      }

      const items = Array.isArray(json.data) ? json.data : [];
      for (const item of items.slice(0, 25)) {
        posts.push({
          post_id: String(item.id || `fk_${target.profileId}_${Date.now()}`),
          handle: target.displayHandle,
          published_at: String(item.date || new Date().toISOString()).slice(0, 10),
          format: String(item.type || 'Imagen'),
          caption: String(item.message || item.text || 'Publicación sincronizada'),
          likes: Number(item.likes || 0),
          comments: Number(item.comments || 0),
          er_percent: item.engagement ? Number(item.engagement) * 100 : undefined,
        });
      }
      snapshots.push({
        handle: target.displayHandle,
        snapshot_date: new Date().toISOString().slice(0, 10),
        cycle_label: 'actual',
        week_index: 4,
        posts_count: items.length,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error de red consultando Fanpage Karma';
      lastHttpStatus = 0;
      lastErrorMessage = `Fallo de red/timeout en ${target.network}/${target.profileId}: ${msg}`;
      errorsLogged += 1;
      await addApiErrorLog({
        channel: 'fanpage_karma',
        endpoint: safeUrl,
        http_status: 0,
        error_code: 'NETWORK_OR_TIMEOUT',
        message: lastErrorMessage,
        response_body: redactSecret(msg, apiKey),
        context_info: `Red: ${target.network} · Perfil: ${target.profileId}`,
      });
    }
  }

  if (posts.length === 0 && snapshots.length === 0) {
    const finalMsg =
      lastErrorMessage || 'No se obtuvieron registros desde Fanpage Karma API.';
    await addSyncRun({
      channel: 'fanpage_karma',
      status: 'error',
      records_processed: 0,
      details: finalMsg,
    });
    return {
      ok: false,
      configured: true,
      http_status: lastHttpStatus,
      errors_logged: errorsLogged,
      message: `${finalMsg} Revisa la pestaña "Log de Errores" para ver el detalle completo.`,
      records_processed: 0,
    };
  }

  const result = await processNormalizedIngest({ snapshots, posts }, 'fanpage_karma', actorRole, ipAddress);
  await setSetting('last_karma_sync_at', new Date().toISOString());

  return {
    ok: true,
    configured: true,
    http_status: 200,
    errors_logged: errorsLogged,
    message:
      errorsLogged > 0
        ? `Sincronización parcial Fanpage Karma: ${result.posts_processed} publicaciones procesadas (${errorsLogged} errores registrados en Log de Errores).`
        : `Sincronización completada con Fanpage Karma API: ${result.posts_processed} publicaciones procesadas.`,
    records_processed: result.posts_processed + result.snapshots_processed,
  };
}

let karmaTimer: ReturnType<typeof setInterval> | null = null;

export async function startKarmaScheduler(): Promise<void> {
  if (karmaTimer) clearInterval(karmaTimer);
  const minsStr = await getSetting('karma_interval_minutes');
  const mins = Math.max(5, Number(minsStr || 60));
  karmaTimer = setInterval(() => {
    if (process.env.FANPAGE_KARMA_API_KEY?.trim()) {
      void runFanpageKarmaSync('Scheduler Automático', '127.0.0.1');
    }
  }, mins * 60 * 1000);
}
