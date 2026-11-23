import ExcelJS from 'exceljs';
import type { CycleLabel, MediaOriginType, PostFormat, SentimentType, SourceChannel } from '../types/intel.ts';
import {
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

export async function runFanpageKarmaSync(actorRole: string, ipAddress = ''): Promise<{
  ok: boolean;
  configured: boolean;
  message: string;
  records_processed: number;
}> {
  const apiKey = process.env.FANPAGE_KARMA_API_KEY?.trim();
  if (!apiKey) {
    await addSyncRun({
      channel: 'fanpage_karma',
      status: 'warning',
      records_processed: 0,
      details: 'Sincronización Fanpage Karma omitida: falta definir FANPAGE_KARMA_API_KEY en las variables del servidor.',
    });
    return {
      ok: false,
      configured: false,
      message: 'FANPAGE_KARMA_API_KEY no está configurada en el entorno del servidor. Configúrala en Secrets / .env para habilitar la descarga automática.',
      records_processed: 0,
    };
  }

  const profileIdsRaw = process.env.FANPAGE_KARMA_PROFILE_IDS?.trim() || '';
  const profileIds = profileIdsRaw.split(',').map((s) => s.trim()).filter(Boolean);
  if (profileIds.length === 0) {
    return {
      ok: false,
      configured: true,
      message: 'Define FANPAGE_KARMA_PROFILE_IDS (separados por coma) en las variables de entorno del servidor.',
      records_processed: 0,
    };
  }

  try {
    const posts: NonNullable<NormalizedIngestPayload['posts']> = [];
    const snapshots: NonNullable<NormalizedIngestPayload['snapshots']> = [];

    for (const profileId of profileIds) {
      const url = `https://app.fanpagekarma.com/api/v1/instagram/${encodeURIComponent(profileId)}/posts?token=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!resp.ok) {
        throw new Error(`Fanpage Karma respondió HTTP ${resp.status} para perfil ${profileId}`);
      }
      const json = (await resp.json()) as { data?: Array<Record<string, unknown>> };
      const items = Array.isArray(json.data) ? json.data : [];
      for (const item of items.slice(0, 25)) {
        posts.push({
          post_id: String(item.id || `fk_${profileId}_${Date.now()}`),
          handle: `@${profileId}`,
          published_at: String(item.date || new Date().toISOString()).slice(0, 10),
          format: String(item.type || 'Imagen'),
          caption: String(item.message || item.text || 'Publicación sincronizada'),
          likes: Number(item.likes || 0),
          comments: Number(item.comments || 0),
          er_percent: item.engagement ? Number(item.engagement) * 100 : undefined,
        });
      }
      snapshots.push({
        handle: `@${profileId}`,
        snapshot_date: new Date().toISOString().slice(0, 10),
        cycle_label: 'actual',
        week_index: 4,
        posts_count: items.length,
      });
    }

    const result = await processNormalizedIngest({ snapshots, posts }, 'fanpage_karma', actorRole, ipAddress);
    await setSetting('last_karma_sync_at', new Date().toISOString());

    return {
      ok: true,
      configured: true,
      message: `Sincronización completada con Fanpage Karma API: ${result.posts_processed} publicaciones procesadas.`,
      records_processed: result.posts_processed + result.snapshots_processed,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error al consultar Fanpage Karma API';
    await addSyncRun({
      channel: 'fanpage_karma',
      status: 'error',
      records_processed: 0,
      details: msg,
    });
    return {
      ok: false,
      configured: true,
      message: msg,
      records_processed: 0,
    };
  }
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
