import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  claimInitialPasscode,
  getAuthStatus,
  loginAnalyst,
  requireAnalystAuth,
  verifySessionToken,
  type AuthRequest,
} from './src/server/auth.ts';
import {
  acknowledgeAlertEvent,
  acknowledgeAllAlertEvents,
  addAuditLog,
  clearApiErrorLogs,
  closeDb,
  createAlertRule,
  createSearchTerm,
  deleteAccount,
  deleteAlertRule,
  deleteSearchTerm,
  ensureInitialized,
  getApiErrorLogs,
  getAuditLogs,
  setSetting,
  updateAccount,
  updateAlertRule,
  updateSearchTerm,
  upsertAccount,
  upsertSnapshot,
} from './src/server/db.ts';
import { evaluateAllAlertRules } from './src/server/alerts.ts';
import { askAnalyticsCopilot, synthesizeExecutiveSpeech } from './src/server/aiCopilot.ts';
import { assertSafePublicFeedUrl, runFreeOpenFeedSync, startFreeFeedScheduler } from './src/server/freeFeeds.ts';
import { buildDashboardPayload, reindexAllPosts } from './src/server/indexer.ts';
import {
  getKarmaRuntimeStatus,
  parseSpreadsheetBuffer,
  processNormalizedIngest,
  runFanpageKarmaSync,
  startKarmaScheduler,
  testFanpageKarmaConnection,
  type NormalizedIngestPayload,
} from './src/server/ingestion.ts';
import type { AlertCondition, AlertMetric, TermType } from './src/types/intel.ts';

dotenv.config();

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '15mb' }));

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.ip || '';
}

function safeCompare(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const apiRouter = express.Router();

// Public dashboard read endpoint (reads real DB data, supports ?from=YYYY-MM-DD&to=YYYY-MM-DD)
apiRouter.get('/dashboard', async (req: Request, res: Response) => {
  try {
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : undefined;
    const payload = await buildDashboardPayload({ from, to });
    res.json(payload);
  } catch (err) {
    console.error('Error en GET /api/dashboard:', err);
    res.status(500).json({ error: 'No fue posible cargar el tablero desde la base de datos.' });
  }
});

// Auth status & login routes
apiRouter.get('/auth/status', async (req: Request, res: Response) => {
  try {
    const status = await getAuthStatus();
    const authHeader = req.headers.authorization;
    let authenticated = false;
    let role: string | null = null;
    if (authHeader?.startsWith('Bearer ')) {
      const session = verifySessionToken(authHeader.slice(7).trim());
      if (session) {
        authenticated = true;
        role = session.role;
      }
    }
    res.json({ ...status, authenticated, role });
  } catch (err) {
    console.error('Error en GET /api/auth/status:', err);
    res.status(500).json({ error: 'Error consultando estado de autenticación.' });
  }
});

apiRouter.post('/auth/claim', async (req: Request, res: Response) => {
  try {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = await claimInitialPasscode(passcode, getClientIp(req));
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ token: result.token, role: 'Analista Principal' });
  } catch (err) {
    console.error('Error en POST /api/auth/claim:', err);
    res.status(500).json({ error: 'Error registrando la clave inicial.' });
  }
});

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = await loginAnalyst(passcode, getClientIp(req));
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result);
  } catch (err) {
    console.error('Error en POST /api/auth/login:', err);
    res.status(500).json({ error: 'Error validando acceso.' });
  }
});

// Monitored Multi-Network Accounts CRUD (Instagram, Facebook, TikTok, X, YouTube, Noticias, etc.)
apiRouter.post('/accounts', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rawHandle = typeof req.body?.handle === 'string' ? req.body.handle.trim() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const network = typeof req.body?.network === 'string' ? req.body.network.trim() : 'Instagram';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim() : 'Institucional';
    const followers = Number(req.body?.followers ?? 0);
    const avatarHue = typeof req.body?.avatar_hue === 'string' ? req.body.avatar_hue.trim() : '#00F0FF';
    const feedUrlRaw = typeof req.body?.feed_url === 'string' ? req.body.feed_url.trim() : '';
    const initialEr = Number(req.body?.initial_er ?? 0);
    const initialPpi = Number(req.body?.initial_ppi ?? 0);

    if (!rawHandle || rawHandle.length < 2) {
      res.status(400).json({ error: 'El usuario / @handle o medio es obligatorio.' });
      return;
    }
    if (!Number.isFinite(followers) || followers < 0) {
      res.status(400).json({ error: 'Ingresa una cantidad válida de seguidores.' });
      return;
    }
    if (feedUrlRaw) {
      await assertSafePublicFeedUrl(feedUrlRaw);
    }

    const created = await upsertAccount({
      handle: rawHandle,
      name: name || rawHandle,
      network: network || 'Instagram',
      category: category || 'Institucional',
      followers: Math.round(followers),
      avatar_hue: avatarHue || '#00F0FF',
      feed_url: feedUrlRaw,
    });

    if ((Number.isFinite(initialEr) && initialEr > 0) || (Number.isFinite(initialPpi) && initialPpi > 0)) {
      const safeEr = Number.isFinite(initialEr) && initialEr > 0 ? initialEr : 2.5;
      const safePpi = Number.isFinite(initialPpi) && initialPpi > 0 ? initialPpi : Math.min(99, safeEr * 17.5);
      await upsertSnapshot({
        account_id: created.id,
        snapshot_date: new Date().toISOString().slice(0, 10),
        cycle_label: 'actual',
        week_index: 4,
        followers: created.followers,
        posts_count: 1,
        likes: Math.round((created.followers * safeEr) / 100),
        comments: Math.round(((created.followers * safeEr) / 100) * 0.08),
        er_percent: safeEr,
        ppi_score: safePpi,
        source_channel: 'manual',
      });
    }

    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'UPSERT_ACCOUNT',
      entity_type: 'account',
      entity_id: String(created.id),
      details: `Cuenta ${created.handle} (${created.network}) agregada/actualizada.`,
      ip_address: getClientIp(req),
    });

    await evaluateAllAlertRules(req.analystRole || 'Analista', getClientIp(req));
    res.status(201).json({ account: created });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error guardando la cuenta monitoreada.';
    res.status(400).json({ error: msg });
  }
});

apiRouter.patch('/accounts/:id', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID de cuenta inválido.' });
      return;
    }

    const patch: Partial<{
      handle: string;
      name: string;
      category: string;
      network: string;
      followers: number;
      feed_url: string;
      active: boolean;
    }> = {};

    if (typeof req.body?.handle === 'string' && req.body.handle.trim().length > 1) patch.handle = req.body.handle.trim();
    if (typeof req.body?.name === 'string') patch.name = req.body.name.trim();
    if (typeof req.body?.category === 'string') patch.category = req.body.category.trim();
    if (typeof req.body?.network === 'string') patch.network = req.body.network.trim();
    if (typeof req.body?.followers === 'number' && Number.isFinite(req.body.followers) && req.body.followers >= 0) {
      patch.followers = req.body.followers;
    }
    if (typeof req.body?.active === 'boolean') patch.active = req.body.active;
    if (typeof req.body?.feed_url === 'string') {
      const trimmedFeed = req.body.feed_url.trim();
      if (trimmedFeed) {
        await assertSafePublicFeedUrl(trimmedFeed);
      }
      patch.feed_url = trimmedFeed;
    }

    const updated = await updateAccount(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Cuenta no encontrada.' });
      return;
    }

    if (patch.handle) {
      await reindexAllPosts();
    }

    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'UPDATE_ACCOUNT',
      entity_type: 'account',
      entity_id: String(id),
      details: `Cuenta ${updated.handle} (${updated.network}) actualizada.`,
      ip_address: getClientIp(req),
    });

    res.json({ account: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error actualizando la cuenta.';
    res.status(400).json({ error: msg });
  }
});

apiRouter.delete('/accounts/:id', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const ok = await deleteAccount(id);
    if (!ok) {
      res.status(404).json({ error: 'Cuenta no encontrada.' });
      return;
    }
    const reindex = await reindexAllPosts();
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'DELETE_ACCOUNT',
      entity_type: 'account',
      entity_id: String(id),
      details: `Cuenta #${id} eliminada y catálogo re-indexado.`,
      ip_address: getClientIp(req),
    });
    res.json({ deleted: true, reindex });
  } catch (err) {
    console.error('Error en DELETE /api/accounts/:id:', err);
    res.status(500).json({ error: 'Error eliminando la cuenta.' });
  }
});

// Search Terms CRUD + Backend Re-indexing (Protected)
apiRouter.post('/terms', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const term = typeof req.body?.term === 'string' ? req.body.term.trim() : '';
    const termTypeRaw = typeof req.body?.term_type === 'string' ? req.body.term_type : 'keyword';
    const cluster = typeof req.body?.cluster === 'string' ? req.body.cluster.trim() : 'General';
    const aliasesInput = Array.isArray(req.body?.aliases)
      ? req.body.aliases.map((x: unknown) => String(x).trim()).filter(Boolean)
      : typeof req.body?.aliases === 'string'
        ? req.body.aliases.split(',').map((x: string) => x.trim()).filter(Boolean)
        : [];

    if (!term) {
      res.status(400).json({ error: 'El término o hashtag es obligatorio.' });
      return;
    }

    const allowedTypes: TermType[] = ['keyword', 'exact_phrase', 'hashtag', 'synonym'];
    const term_type: TermType = allowedTypes.includes(termTypeRaw as TermType) ? (termTypeRaw as TermType) : 'keyword';

    const created = await createSearchTerm({
      term,
      term_type,
      cluster: cluster || 'General',
      aliases: aliasesInput,
      is_active: true,
    });

    const reindex = await reindexAllPosts();
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'CREATE_TERM',
      entity_type: 'search_term',
      entity_id: String(created.id),
      details: `Término "${created.term}" (${created.cluster}) agregado e indexado (${reindex.matches_found} hallazgos).`,
      ip_address: getClientIp(req),
    });

    res.status(201).json({ term: created, reindex });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error creando término';
    res.status(400).json({ error: msg.includes('UNIQUE') || msg.includes('duplicate') ? 'Ese término ya existe en la consola.' : msg });
  }
});

apiRouter.patch('/terms/:id', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }

    const patch: Partial<{ term: string; term_type: TermType; cluster: string; aliases: string[]; is_active: boolean }> = {};
    if (typeof req.body?.term === 'string') patch.term = req.body.term;
    if (typeof req.body?.term_type === 'string') patch.term_type = req.body.term_type as TermType;
    if (typeof req.body?.cluster === 'string') patch.cluster = req.body.cluster;
    if (typeof req.body?.is_active === 'boolean') patch.is_active = req.body.is_active;
    if (Array.isArray(req.body?.aliases)) {
      patch.aliases = req.body.aliases.map((x: unknown) => String(x).trim()).filter(Boolean);
    } else if (typeof req.body?.aliases === 'string') {
      patch.aliases = req.body.aliases.split(',').map((x: string) => x.trim()).filter(Boolean);
    }

    const updated = await updateSearchTerm(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Término no encontrado.' });
      return;
    }

    const reindex = await reindexAllPosts();
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'UPDATE_TERM',
      entity_type: 'search_term',
      entity_id: String(id),
      details: `Término "${updated.term}" actualizado (activo: ${updated.is_active ? 'Sí' : 'Pausado'}).`,
      ip_address: getClientIp(req),
    });

    res.json({ term: updated, reindex });
  } catch (err) {
    console.error('Error en PATCH /api/terms/:id:', err);
    res.status(500).json({ error: 'Error actualizando el término.' });
  }
});

apiRouter.delete('/terms/:id', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const ok = await deleteSearchTerm(id);
    if (!ok) {
      res.status(404).json({ error: 'Término no encontrado.' });
      return;
    }
    const reindex = await reindexAllPosts();
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'DELETE_TERM',
      entity_type: 'search_term',
      entity_id: String(id),
      details: `Término eliminado y catálogo re-indexado.`,
      ip_address: getClientIp(req),
    });
    res.json({ deleted: true, reindex });
  } catch (err) {
    console.error('Error en DELETE /api/terms/:id:', err);
    res.status(500).json({ error: 'Error eliminando el término.' });
  }
});

apiRouter.post('/terms/reindex', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const reindex = await reindexAllPosts();
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'REINDEX_ALL',
      entity_type: 'search_term',
      entity_id: 'all',
      details: `Re-indexación manual ejecutada: ${reindex.terms_indexed} términos activos, ${reindex.matches_found} coincidencias.`,
      ip_address: getClientIp(req),
    });
    res.json(reindex);
  } catch (err) {
    console.error('Error en POST /api/terms/reindex:', err);
    res.status(500).json({ error: 'Error ejecutando motor de indexación.' });
  }
});

// Channel 2: Authenticated Webhook endpoint (POST /api/monitoring/ingest)
apiRouter.post('/monitoring/ingest', async (req: Request, res: Response) => {
  try {
    const webhookSecret = process.env.INGEST_WEBHOOK_SECRET?.trim();
    const headerSecret = typeof req.headers['x-webhook-secret'] === 'string' ? req.headers['x-webhook-secret'].trim() : '';
    const authHeader = req.headers.authorization;
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    let authorized = false;
    let actor = 'Webhook Externo';

    if (webhookSecret && headerSecret && safeCompare(headerSecret, webhookSecret)) {
      authorized = true;
    } else if (webhookSecret && bearer && safeCompare(bearer, webhookSecret)) {
      authorized = true;
    } else if (bearer) {
      const session = verifySessionToken(bearer);
      if (session) {
        authorized = true;
        actor = `${session.role} (Webhook)`;
      }
    }

    if (!authorized) {
      res.status(401).json({
        error: 'Webhook no autorizado. Envía X-Webhook-Secret válido o sesión de analista autenticada.',
      });
      return;
    }

    const body = req.body as NormalizedIngestPayload;
    if (!body || (!body.accounts?.length && !body.snapshots?.length && !body.posts?.length)) {
      res.status(400).json({ error: 'El payload JSON debe incluir accounts, snapshots o posts.' });
      return;
    }

    const result = await processNormalizedIngest(body, 'webhook', actor, getClientIp(req));
    res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error('Error en POST /api/monitoring/ingest:', err);
    res.status(500).json({ error: 'Error procesando ingesta webhook.' });
  }
});

// Channel 3: Assisted CSV / XLSX / Pasted-table importer (preview & commit)
apiRouter.post('/monitoring/import-preview', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : 'datos.csv';
    const contentBase64 = typeof req.body?.content_base64 === 'string' ? req.body.content_base64 : '';
    const pastedText = typeof req.body?.pasted_text === 'string' ? req.body.pasted_text.trim() : '';

    if (!contentBase64 && !pastedText) {
      res.status(400).json({ error: 'Adjunta un archivo CSV/XLSX o pega una tabla de datos válida.' });
      return;
    }

    const buffer = pastedText ? Buffer.from(pastedText, 'utf8') : Buffer.from(contentBase64, 'base64');
    const parsed = await parseSpreadsheetBuffer(buffer, pastedText ? 'pegado_directo.csv' : filename);
    res.json(parsed);
  } catch (err) {
    console.error('Error en POST /api/monitoring/import-preview:', err);
    res.status(400).json({ error: 'No se pudo analizar el archivo o texto pegado. Verifica las columnas.' });
  }
});

apiRouter.post('/monitoring/import-commit', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const normalized = req.body?.normalized as NormalizedIngestPayload;
    if (!normalized || (!normalized.posts?.length && !normalized.snapshots?.length)) {
      res.status(400).json({ error: 'No hay registros válidos para confirmar la importación.' });
      return;
    }
    const result = await processNormalizedIngest(normalized, 'csv_import', req.analystRole || 'Analista', getClientIp(req));
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('Error en POST /api/monitoring/import-commit:', err);
    res.status(500).json({ error: 'Error guardando la importación en base de datos.' });
  }
});

// Channel 1 (Free $0): Open Google News RSS + public RSS/Atom/YouTube feed sync
apiRouter.post('/monitoring/sync-free', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const customFeedUrl = typeof req.body?.custom_feed_url === 'string' ? req.body.custom_feed_url.trim() : '';
    const autoGoogleNews = req.body?.auto_google_news !== false;
    const enableSchedule = typeof req.body?.enable_schedule === 'boolean' ? req.body.enable_schedule : undefined;
    const intervalMinutes = typeof req.body?.interval_minutes === 'number' ? req.body.interval_minutes : undefined;

    const result = await runFreeOpenFeedSync(
      { customFeedUrl, autoGoogleNews, enableSchedule, intervalMinutes },
      req.analystRole || 'Analista',
      getClientIp(req)
    );
    await startFreeFeedScheduler();
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'SYNC_FREE_OPEN_FEEDS',
      entity_type: 'sync',
      entity_id: 'free_rss',
      details: result.message,
      ip_address: getClientIp(req),
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error consultando fuentes abiertas gratuitas.';
    res.status(400).json({ ok: false, error: msg, message: msg });
  }
});

// Channel 1 (Optional Paid API): Fanpage Karma real-time status, config, connection test & sync trigger
apiRouter.get('/monitoring/karma-status', requireAnalystAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const status = await getKarmaRuntimeStatus();
    res.json(status);
  } catch (err) {
    console.error('Error en GET /api/monitoring/karma-status:', err);
    res.status(500).json({ error: 'Error consultando estado de Fanpage Karma.' });
  }
});

apiRouter.post('/monitoring/karma-settings', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const intervalRaw = Number(req.body?.interval_minutes);
    if (Number.isFinite(intervalRaw) && intervalRaw >= 5 && intervalRaw <= 1440) {
      await setSetting('karma_interval_minutes', String(Math.round(intervalRaw)));
      await startKarmaScheduler();
    }
    if (typeof req.body?.default_test_profile === 'string') {
      await setSetting('karma_test_profile', req.body.default_test_profile.trim().slice(0, 120));
    }
    if (typeof req.body?.default_test_network === 'string') {
      await setSetting('karma_test_network', req.body.default_test_network.trim().slice(0, 40));
    }
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'UPDATE_KARMA_SETTINGS',
      entity_type: 'settings',
      entity_id: 'fanpage_karma',
      details: `Configuración Fanpage Karma actualizada (intervalo ${Math.round(intervalRaw || 60)} min).`,
      ip_address: getClientIp(req),
    });
    const status = await getKarmaRuntimeStatus();
    res.json({ ok: true, status });
  } catch (err) {
    console.error('Error en POST /api/monitoring/karma-settings:', err);
    res.status(500).json({ error: 'Error guardando configuración de Fanpage Karma.' });
  }
});

apiRouter.post('/monitoring/test-karma-connection', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profileId = typeof req.body?.profile_id === 'string' ? req.body.profile_id.trim() : undefined;
    const network = typeof req.body?.network === 'string' ? req.body.network.trim() : undefined;
    const period = typeof req.body?.period === 'string' ? req.body.period.trim() : undefined;
    const result = await testFanpageKarmaConnection({ profileId, network, period });
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'TEST_FANPAGE_KARMA_CONNECTION',
      entity_type: 'sync',
      entity_id: result.profile_id,
      details: result.message,
      ip_address: getClientIp(req),
    });
    res.json(result);
  } catch (err) {
    console.error('Error en POST /api/monitoring/test-karma-connection:', err);
    res.status(500).json({ error: 'Error validando conexión con Fanpage Karma.' });
  }
});

apiRouter.post('/monitoring/sync-karma', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (typeof req.body?.interval_minutes === 'number' && req.body.interval_minutes >= 5) {
      await setSetting('karma_interval_minutes', String(Math.round(req.body.interval_minutes)));
      await startKarmaScheduler();
    }
    const profileId = typeof req.body?.profile_id === 'string' ? req.body.profile_id.trim() : undefined;
    const network = typeof req.body?.network === 'string' ? req.body.network.trim() : undefined;
    const period = typeof req.body?.period === 'string' ? req.body.period.trim() : undefined;
    const result = await runFanpageKarmaSync(
      req.analystRole || 'Analista',
      getClientIp(req),
      profileId || period ? { profileId, network, period } : undefined
    );
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'SYNC_FANPAGE_KARMA',
      entity_type: 'sync',
      entity_id: profileId || 'fanpage_karma',
      details: result.message,
      ip_address: getClientIp(req),
    });
    res.json(result);
  } catch (err) {
    console.error('Error en POST /api/monitoring/sync-karma:', err);
    res.status(500).json({ error: 'Error ejecutando sincronización con Fanpage Karma.' });
  }
});

// Protected Alert Rules & Events endpoints (ER% & PPI thresholds)
apiRouter.post('/alerts', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const accountId = Number(req.body?.account_id);
    const metricRaw = typeof req.body?.metric === 'string' ? req.body.metric.toUpperCase() : '';
    const condRaw = typeof req.body?.condition === 'string' ? req.body.condition.toLowerCase() : '';
    const threshold = Number(req.body?.threshold);

    if (!Number.isInteger(accountId) || accountId <= 0) {
      res.status(400).json({ error: 'Selecciona una cuenta válida.' });
      return;
    }
    if (metricRaw !== 'ER' && metricRaw !== 'PPI') {
      res.status(400).json({ error: 'El indicador debe ser ER o PPI.' });
      return;
    }
    if (condRaw !== 'gte' && condRaw !== 'lte') {
      res.status(400).json({ error: 'La condición debe ser gte (mayor o igual) o lte (menor o igual).' });
      return;
    }
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1000) {
      res.status(400).json({ error: 'Ingresa un umbral numérico válido.' });
      return;
    }

    const rule = await createAlertRule({
      account_id: accountId,
      metric: metricRaw as AlertMetric,
      condition: condRaw as AlertCondition,
      threshold,
    });

    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'CREATE_ALERT_RULE',
      entity_type: 'alert_rule',
      entity_id: String(rule.id),
      details: `Alerta creada para ${rule.handle}: ${rule.metric} ${rule.condition === 'gte' ? '≥' : '≤'} ${rule.threshold}.`,
      ip_address: getClientIp(req),
    });

    const evalRes = await evaluateAllAlertRules(req.analystRole || 'Analista', getClientIp(req));
    res.status(201).json({ rule, ...evalRes });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error creando regla de alerta.';
    res.status(400).json({ error: msg });
  }
});

apiRouter.patch('/alerts/:id', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID de alerta inválido.' });
      return;
    }
    const patch: Partial<{ is_active: boolean; threshold: number; condition: AlertCondition }> = {};
    if (typeof req.body?.is_active === 'boolean') patch.is_active = req.body.is_active;
    if (typeof req.body?.threshold === 'number' && Number.isFinite(req.body.threshold)) patch.threshold = req.body.threshold;
    if (req.body?.condition === 'gte' || req.body?.condition === 'lte') patch.condition = req.body.condition;

    const updated = await updateAlertRule(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Regla de alerta no encontrada.' });
      return;
    }
    const evalRes = await evaluateAllAlertRules(req.analystRole || 'Analista', getClientIp(req));
    res.json({ rule: updated, ...evalRes });
  } catch (err) {
    console.error('Error en PATCH /api/alerts/:id:', err);
    res.status(500).json({ error: 'Error actualizando regla de alerta.' });
  }
});

apiRouter.delete('/alerts/:id', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const ok = await deleteAlertRule(id);
    if (!ok) {
      res.status(404).json({ error: 'Regla de alerta no encontrada.' });
      return;
    }
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'DELETE_ALERT_RULE',
      entity_type: 'alert_rule',
      entity_id: String(id),
      details: `Regla de alerta #${id} eliminada.`,
      ip_address: getClientIp(req),
    });
    res.json({ deleted: true });
  } catch (err) {
    console.error('Error en DELETE /api/alerts/:id:', err);
    res.status(500).json({ error: 'Error eliminando regla de alerta.' });
  }
});

apiRouter.post('/alerts/evaluate', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const evalRes = await evaluateAllAlertRules(req.analystRole || 'Analista', getClientIp(req));
    res.json(evalRes);
  } catch (err) {
    console.error('Error en POST /api/alerts/evaluate:', err);
    res.status(500).json({ error: 'Error evaluando umbrales de alerta.' });
  }
});

apiRouter.post('/alerts/events/ack-all', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const count = await acknowledgeAllAlertEvents();
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'ACK_ALL_ALERTS',
      entity_type: 'alert_event',
      entity_id: 'all',
      details: `Marcadas como atendidas ${count} notificaciones de alerta.`,
      ip_address: getClientIp(req),
    });
    res.json({ acknowledged_count: count });
  } catch (err) {
    console.error('Error en POST /api/alerts/events/ack-all:', err);
    res.status(500).json({ error: 'Error actualizando alertas.' });
  }
});

apiRouter.post('/alerts/events/:id/ack', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const ok = await acknowledgeAlertEvent(id);
    if (!ok) {
      res.status(404).json({ error: 'Notificación de alerta no encontrada.' });
      return;
    }
    res.json({ acknowledged: true });
  } catch (err) {
    console.error('Error en POST /api/alerts/events/:id/ack:', err);
    res.status(500).json({ error: 'Error atendiendo notificación.' });
  }
});

// Protected Audit Log endpoint
apiRouter.get('/audit-logs', requireAnalystAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const logs = await getAuditLogs(80);
    res.json({ logs });
  } catch (err) {
    console.error('Error en GET /api/audit-logs:', err);
    res.status(500).json({ error: 'Error consultando bitácora de auditoría.' });
  }
});

// Protected API Error Log endpoints (HTTP status & raw error diagnostics, secrets redacted)
apiRouter.get('/error-logs', requireAnalystAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const logs = await getApiErrorLogs(60);
    res.json({
      logs,
      diagnostics: {
        fanpage_karma_key_present: Boolean(process.env.FANPAGE_KARMA_API_KEY?.trim()),
        fanpage_karma_profiles_present: Boolean(process.env.FANPAGE_KARMA_PROFILE_IDS?.trim()),
        webhook_secret_present: Boolean(process.env.INGEST_WEBHOOK_SECRET?.trim()),
      },
    });
  } catch (err) {
    console.error('Error en GET /api/error-logs:', err);
    res.status(500).json({ error: 'Error consultando log de errores de API.' });
  }
});

apiRouter.delete('/error-logs', requireAnalystAuth, async (req: AuthRequest, res: Response) => {
  try {
    const cleared = await clearApiErrorLogs();
    await addAuditLog({
      actor_role: req.analystRole || 'Analista',
      action: 'CLEAR_API_ERROR_LOGS',
      entity_type: 'api_error_logs',
      entity_id: 'all',
      details: `Log de errores limpiado (${cleared} registros eliminados).`,
      ip_address: getClientIp(req),
    });
    res.json({ cleared });
  } catch (err) {
    console.error('Error en DELETE /api/error-logs:', err);
    res.status(500).json({ error: 'Error limpiando log de errores.' });
  }
});

// Server-side Gemini analytical copilot grounded in live DB state
apiRouter.post('/analytics/ask', async (req: Request, res: Response) => {
  try {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 600) {
      res.status(400).json({ error: 'Ingresa una consulta analítica válida (máximo 600 caracteres).' });
      return;
    }
    const payload = await buildDashboardPayload();
    const result = await askAnalyticsCopilot(question, payload);
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error al consultar el motor analítico.';
    res.status(500).json({ error: msg });
  }
});

// Server-side natural neural TTS endpoint (Gemini 3.8 Flash Lite TTS)
apiRouter.post('/analytics/narrate', async (req: Request, res: Response) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 2400) {
      res.status(400).json({ error: 'Texto de narración inválido o demasiado extenso.' });
      return;
    }
    const audio = await synthesizeExecutiveSpeech(text);
    res.json(audio);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error generando voz neuronal.';
    const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
    res.status(status).json({ error: msg, fallbackRecommended: true });
  }
});

// Mount API on both root (/api) and subpath (/mira/api for farito.cl/mira)
app.use('/api', apiRouter);
app.use('/mira/api', apiRouter);

async function bootstrap() {
  await ensureInitialized();
  await reindexAllPosts();
  await startKarmaScheduler();
  await startFreeFeedScheduler();

  // Ensure exact /mira without trailing slash redirects cleanly to /mira/ so relative assets resolve inside /mira/
  app.use((req, res, next) => {
    if (req.method === 'GET' && req.path === '/mira' && !req.originalUrl.startsWith('/mira/')) {
      const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      res.redirect(302, `/mira/${qs}`);
      return;
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use('/mira', vite.middlewares);
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use('/mira', express.static(distDir));
    app.use('/', express.static(distDir));
    const sendSpaIndex = (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build no encontrado.');
      }
    };
    app.get('/mira', sendSpaIndex);
    app.get('/mira/*', sendSpaIndex);
    app.get('*', sendSpaIndex);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Proyecto 4 servidor ejecutándose en http://0.0.0.0:${PORT} (raíz / y subruta /mira/)`);
  });

  const shutdown = () => {
    closeDb();
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

bootstrap().catch((err) => {
  console.error('Error fatal al iniciar servidor:', err);
  closeDb();
  process.exit(1);
});
