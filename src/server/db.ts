import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AccountRecord,
  AlertCondition,
  AlertEventRecord,
  AlertMetric,
  AlertRuleRecord,
  ApiErrorLogRecord,
  AuditLogRecord,
  CycleLabel,
  MediaOriginType,
  PostFormat,
  PostRecord,
  SearchTermRecord,
  SentimentType,
  SnapshotRecord,
  SourceChannel,
  SyncRunRecord,
  TermType,
} from '../types/intel.ts';
import { SEED_ACCOUNTS, SEED_POSTS, SEED_TERMS } from './seedData.ts';

export type StorageEngine = 'supabase' | 'sqlite_local';

const SUPABASE_URL = process.env.SUPABASE_URL?.trim() || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

let supabaseClient: SupabaseClient | null = null;
let sqliteDb: DatabaseSync | null = null;
let activeEngine: StorageEngine = 'sqlite_local';
let initialized = false;

function getSupabase(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseClient;
}

function removeCorruptSqliteFiles(dbPath: string): void {
  const stamp = Date.now();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${dbPath}${suffix}`;
    if (fs.existsSync(file)) {
      try {
        if (suffix === '') {
          fs.renameSync(file, `${dbPath}.corrupt.${stamp}`);
        } else {
          fs.unlinkSync(file);
        }
      } catch {
        try {
          fs.unlinkSync(file);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }
}

function initSqliteSchema(db: DatabaseSync): void {
  db.exec(`
      PRAGMA journal_mode = DELETE;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        handle TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Institucional',
        network TEXT NOT NULL DEFAULT 'Instagram',
        followers INTEGER NOT NULL DEFAULT 0,
        avatar_hue TEXT NOT NULL DEFAULT '#00F0FF',
        feed_url TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        snapshot_date TEXT NOT NULL,
        cycle_label TEXT NOT NULL CHECK (cycle_label IN ('actual', 'anterior')),
        week_index INTEGER NOT NULL CHECK (week_index BETWEEN 1 AND 4),
        followers INTEGER NOT NULL DEFAULT 0,
        posts_count INTEGER NOT NULL DEFAULT 0,
        likes INTEGER NOT NULL DEFAULT 0,
        comments INTEGER NOT NULL DEFAULT 0,
        er_percent REAL NOT NULL DEFAULT 0,
        ppi_score REAL NOT NULL DEFAULT 0,
        source_channel TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(account_id, cycle_label, week_index)
      );

      CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id TEXT NOT NULL UNIQUE,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        handle TEXT NOT NULL,
        published_at TEXT NOT NULL,
        format TEXT NOT NULL CHECK (format IN ('Reel', 'Video', 'Carrusel', 'Imagen')),
        source_media TEXT NOT NULL DEFAULT 'Redes Sociales',
        caption TEXT NOT NULL,
        hashtags TEXT NOT NULL DEFAULT '[]',
        likes INTEGER NOT NULL DEFAULT 0,
        comments INTEGER NOT NULL DEFAULT 0,
        er_percent REAL NOT NULL DEFAULT 0,
        sentiment TEXT NOT NULL DEFAULT 'Neutral',
        source_channel TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS search_terms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        term TEXT NOT NULL UNIQUE,
        term_type TEXT NOT NULL,
        cluster TEXT NOT NULL,
        aliases TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1,
        mention_count INTEGER NOT NULL DEFAULT 0,
        avg_er REAL NOT NULL DEFAULT 0,
        trend_delta REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS term_matches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        term_id INTEGER NOT NULL REFERENCES search_terms(id) ON DELETE CASCADE,
        post_id TEXT NOT NULL,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        matched_text TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS sync_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel TEXT NOT NULL,
        status TEXT NOT NULL,
        records_processed INTEGER NOT NULL DEFAULT 0,
        details TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        details TEXT NOT NULL,
        ip_address TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS alert_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        metric TEXT NOT NULL CHECK (metric IN ('ER', 'PPI')),
        condition TEXT NOT NULL CHECK (condition IN ('gte', 'lte')),
        threshold REAL NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_triggered_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS alert_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        rule_id INTEGER NOT NULL REFERENCES alert_rules(id) ON DELETE CASCADE,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        metric TEXT NOT NULL CHECK (metric IN ('ER', 'PPI')),
        condition TEXT NOT NULL CHECK (condition IN ('gte', 'lte')),
        threshold REAL NOT NULL,
        observed_value REAL NOT NULL,
        message TEXT NOT NULL,
        acknowledged INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS api_error_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel TEXT NOT NULL DEFAULT 'system',
        endpoint TEXT NOT NULL DEFAULT '',
        http_status INTEGER NOT NULL DEFAULT 0,
        error_code TEXT NOT NULL DEFAULT '',
        message TEXT NOT NULL,
        response_body TEXT NOT NULL DEFAULT '',
        context_info TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    try {
      db.exec("ALTER TABLE posts ADD COLUMN source_media TEXT NOT NULL DEFAULT 'Redes Sociales'");
    } catch {
      // Column already exists
    }
    try {
      db.exec("ALTER TABLE accounts ADD COLUMN feed_url TEXT NOT NULL DEFAULT ''");
    } catch {
      // Column already exists
    }
}

function getSqlite(): DatabaseSync {
  if (!sqliteDb) {
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, 'proyecto4.sqlite');
    try {
      const candidate = new DatabaseSync(dbPath);
      const check = candidate.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
      if (check?.quick_check !== 'ok') {
        candidate.close();
        throw new Error('SQLite quick_check failed');
      }
      initSqliteSchema(candidate);
      sqliteDb = candidate;
    } catch (err) {
      console.warn('Base SQLite dañada o bloqueada; regenerando base limpia:', err instanceof Error ? err.message : err);
      removeCorruptSqliteFiles(dbPath);
      const fresh = new DatabaseSync(dbPath);
      initSqliteSchema(fresh);
      sqliteDb = fresh;
    }
  }
  return sqliteDb;
}

export function closeDb(): void {
  if (sqliteDb) {
    try {
      sqliteDb.close();
    } catch {
      // ignore close error
    }
    sqliteDb = null;
  }
}

export function getStorageEngine(): StorageEngine {
  return activeEngine;
}

function parseJsonArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((x) => String(x));
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function isoDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

export async function ensureInitialized(): Promise<void> {
  if (initialized) return;

  const sb = getSupabase();
  if (sb) {
    try {
      const { count, error } = await sb.from('accounts').select('id', { count: 'exact', head: true });
      if (!error) {
        activeEngine = 'supabase';
        let needsSeed = (count ?? 0) === 0;
        if (!needsSeed && (count ?? 0) <= 10) {
          const { data: legacyAcc } = await sb
            .from('accounts')
            .select('id')
            .eq('handle', '@obs_urbanonorte')
            .maybeSingle();
          if (legacyAcc) {
            await sb.from('term_matches').delete().neq('id', 0);
            await sb.from('posts').delete().neq('id', 0);
            await sb.from('snapshots').delete().neq('id', 0);
            await sb.from('search_terms').delete().neq('id', 0);
            await sb.from('accounts').delete().neq('id', 0);
            needsSeed = true;
          }
        }
        if (needsSeed) {
          await seedInitialDataSupabase(sb);
        }
        initialized = true;
        return;
      }
      console.warn('Supabase conectado pero tablas no encontradas; usando SQLite local hasta ejecutar supabase/schema.sql:', error.message);
    } catch (err) {
      console.warn('No fue posible validar Supabase al iniciar; usando SQLite local:', err);
    }
  }

  activeEngine = 'sqlite_local';
  const db = getSqlite();
  const row = db.prepare('SELECT COUNT(*) as total FROM accounts').get();
  const total = Number(row?.total ?? 0);
  if (total === 0) {
    seedInitialDataSqlite(db);
  } else if (total <= 10) {
    const legacy = db.prepare("SELECT id FROM accounts WHERE handle = '@obs_urbanonorte'").get();
    if (legacy) {
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM term_matches').run();
        db.prepare('DELETE FROM posts').run();
        db.prepare('DELETE FROM snapshots').run();
        db.prepare('DELETE FROM search_terms').run();
        db.prepare('DELETE FROM accounts').run();
        db.exec('COMMIT');
        seedInitialDataSqlite(db);
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  }
  initialized = true;
}

function seedInitialDataSqlite(db: DatabaseSync): void {
  const insertAcc = db.prepare(`
    INSERT INTO accounts (handle, name, category, network, followers, avatar_hue, active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  const insertSnap = db.prepare(`
    INSERT INTO snapshots (account_id, snapshot_date, cycle_label, week_index, followers, posts_count, likes, comments, er_percent, ppi_score, source_channel)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual')
  `);
  const insertPost = db.prepare(`
    INSERT INTO posts (post_id, account_id, handle, published_at, format, source_media, caption, hashtags, likes, comments, er_percent, sentiment, source_channel)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual')
  `);
  const insertTerm = db.prepare(`
    INSERT INTO search_terms (term, term_type, cluster, aliases, is_active)
    VALUES (?, ?, ?, ?, 1)
  `);

  const handleToId = new Map<string, number>();

  for (let i = 0; i < SEED_ACCOUNTS.length; i++) {
    const acc = SEED_ACCOUNTS[i];
    const res = insertAcc.run(acc.handle, acc.name, acc.category, acc.network, acc.followers, acc.avatar_hue);
    const accId = Number(res.lastInsertRowid);
    handleToId.set(acc.handle, accId);

    const curveActual = [0.89, 0.94, 0.98, 1.0];
    const curveAnterior = [0.92, 0.96, 0.99, 1.0];
    for (let w = 1; w <= 4; w++) {
      const erAct = Number((acc.base_er * curveActual[w - 1]).toFixed(2));
      const ppiAct = Number((acc.base_ppi * curveActual[w - 1]).toFixed(1));
      const postsAct = 4 + (w % 3);
      const totalIntAct = Math.round((acc.followers * (erAct / 100)) * postsAct);
      const commentsAct = Math.round(totalIntAct * 0.085);
      const likesAct = totalIntAct - commentsAct;
      insertSnap.run(accId, isoDaysAgo((4 - w) * 7), 'actual', w, acc.followers, postsAct, likesAct, commentsAct, erAct, ppiAct);

      const erPrev = Number((acc.prev_er * curveAnterior[w - 1]).toFixed(2));
      const ppiPrev = Number((acc.prev_ppi * curveAnterior[w - 1]).toFixed(1));
      const postsPrev = 3 + ((w + 1) % 3);
      const prevFollowers = Math.round(acc.followers * 0.975);
      const totalIntPrev = Math.round((prevFollowers * (erPrev / 100)) * postsPrev);
      const commentsPrev = Math.round(totalIntPrev * 0.08);
      const likesPrev = totalIntPrev - commentsPrev;
      insertSnap.run(accId, isoDaysAgo(28 + (4 - w) * 7), 'anterior', w, prevFollowers, postsPrev, likesPrev, commentsPrev, erPrev, ppiPrev);
    }
  }

  const MEDIA_CHANNELS: MediaOriginType[] = ['Redes Sociales', 'Redes Sociales', 'Prensa Digital', 'Portales Web', 'Radio Regional', 'Televisión'];
  SEED_POSTS.forEach((p, idx) => {
    const accId = handleToId.get(p.handle);
    if (!accId) return;
    const media = p.source_media || MEDIA_CHANNELS[idx % MEDIA_CHANNELS.length];
    insertPost.run(
      `post_${1000 + idx}`,
      accId,
      p.handle,
      isoDaysAgo(p.days_ago),
      p.format,
      media,
      p.caption,
      JSON.stringify(p.hashtags),
      p.likes,
      p.comments,
      p.er_percent,
      p.sentiment
    );
  });

  for (const t of SEED_TERMS) {
    insertTerm.run(t.term, t.term_type, t.cluster, JSON.stringify(t.aliases));
  }

  db.prepare(`
    INSERT INTO sync_runs (channel, status, records_processed, details)
    VALUES ('manual', 'success', ?, 'Carga inicial institucional de referencia indexada en base de datos.')
  `).run(SEED_POSTS.length);

  db.prepare(`
    INSERT INTO audit_logs (actor_role, action, entity_type, entity_id, details, ip_address)
    VALUES ('Sistema', 'BOOTSTRAP_DB', 'platform', 'proyecto-4', 'Inicialización de esquema y datos base institucionales.', '127.0.0.1')
  `).run();
}

async function seedInitialDataSupabase(sb: SupabaseClient): Promise<void> {
  const handleToId = new Map<string, number>();

  for (const acc of SEED_ACCOUNTS) {
    const { data } = await sb
      .from('accounts')
      .upsert(
        {
          handle: acc.handle,
          name: acc.name,
          category: acc.category,
          network: acc.network,
          followers: acc.followers,
          avatar_hue: acc.avatar_hue,
          active: true,
        },
        { onConflict: 'handle' }
      )
      .select('id')
      .single();

    if (data?.id) {
      const accId = Number(data.id);
      handleToId.set(acc.handle, accId);

      const curveActual = [0.89, 0.94, 0.98, 1.0];
      const curveAnterior = [0.92, 0.96, 0.99, 1.0];
      const snaps = [];
      for (let w = 1; w <= 4; w++) {
        const erAct = Number((acc.base_er * curveActual[w - 1]).toFixed(2));
        const ppiAct = Number((acc.base_ppi * curveActual[w - 1]).toFixed(1));
        const postsAct = 4 + (w % 3);
        const totalIntAct = Math.round(acc.followers * (erAct / 100) * postsAct);
        const commentsAct = Math.round(totalIntAct * 0.085);
        snaps.push({
          account_id: accId,
          snapshot_date: isoDaysAgo((4 - w) * 7),
          cycle_label: 'actual',
          week_index: w,
          followers: acc.followers,
          posts_count: postsAct,
          likes: totalIntAct - commentsAct,
          comments: commentsAct,
          er_percent: erAct,
          ppi_score: ppiAct,
          source_channel: 'manual',
        });

        const erPrev = Number((acc.prev_er * curveAnterior[w - 1]).toFixed(2));
        const ppiPrev = Number((acc.prev_ppi * curveAnterior[w - 1]).toFixed(1));
        const postsPrev = 3 + ((w + 1) % 3);
        const prevFollowers = Math.round(acc.followers * 0.975);
        const totalIntPrev = Math.round(prevFollowers * (erPrev / 100) * postsPrev);
        const commentsPrev = Math.round(totalIntPrev * 0.08);
        snaps.push({
          account_id: accId,
          snapshot_date: isoDaysAgo(28 + (4 - w) * 7),
          cycle_label: 'anterior',
          week_index: w,
          followers: prevFollowers,
          posts_count: postsPrev,
          likes: totalIntPrev - commentsPrev,
          comments: commentsPrev,
          er_percent: erPrev,
          ppi_score: ppiPrev,
          source_channel: 'manual',
        });
      }
      await sb.from('snapshots').upsert(snaps, { onConflict: 'account_id,cycle_label,week_index' });
    }
  }

  const MEDIA_CHANNELS: MediaOriginType[] = ['Redes Sociales', 'Redes Sociales', 'Prensa Digital', 'Portales Web', 'Radio Regional', 'Televisión'];
  const postsPayload = SEED_POSTS.map((p, idx) => ({
    post_id: `post_${1000 + idx}`,
    account_id: handleToId.get(p.handle) ?? 1,
    handle: p.handle,
    published_at: isoDaysAgo(p.days_ago),
    format: p.format,
    source_media: p.source_media || MEDIA_CHANNELS[idx % MEDIA_CHANNELS.length],
    caption: p.caption,
    hashtags: p.hashtags,
    likes: p.likes,
    comments: p.comments,
    er_percent: p.er_percent,
    sentiment: p.sentiment,
    source_channel: 'manual',
  }));
  await sb.from('posts').upsert(postsPayload, { onConflict: 'post_id' });

  await sb.from('search_terms').upsert(
    SEED_TERMS.map((t) => ({
      term: t.term,
      term_type: t.term_type,
      cluster: t.cluster,
      aliases: t.aliases,
      is_active: true,
    })),
    { onConflict: 'term' }
  );

  await sb.from('sync_runs').insert({
    channel: 'manual',
    status: 'success',
    records_processed: SEED_POSTS.length,
    details: 'Carga inicial institucional indexada en Supabase PostgreSQL.',
  });
}

export async function getAllAccounts(): Promise<AccountRecord[]> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!.from('accounts').select('*').order('id');
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: Number(r.id),
      handle: String(r.handle),
      name: String(r.name),
      category: String(r.category),
      network: String(r.network),
      followers: Number(r.followers),
      avatar_hue: String(r.avatar_hue),
      feed_url: r.feed_url ? String(r.feed_url) : '',
      active: Boolean(r.active),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  }

  const rows = getSqlite().prepare('SELECT * FROM accounts ORDER BY id ASC').all();
  return rows.map((r) => ({
    id: Number(r.id),
    handle: String(r.handle),
    name: String(r.name),
    category: String(r.category),
    network: String(r.network),
    followers: Number(r.followers),
    avatar_hue: String(r.avatar_hue),
    feed_url: r.feed_url ? String(r.feed_url) : '',
    active: Boolean(r.active),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  }));
}

export async function upsertAccount(input: {
  handle: string;
  name: string;
  category?: string;
  network?: string;
  followers: number;
  avatar_hue?: string;
  feed_url?: string;
}): Promise<AccountRecord> {
  await ensureInitialized();
  const normalizedHandle = input.handle.startsWith('@') ? input.handle.trim() : `@${input.handle.trim()}`;
  const now = new Date().toISOString();

  if (activeEngine === 'supabase') {
    const payload: Record<string, unknown> = {
      handle: normalizedHandle,
      name: input.name.trim() || normalizedHandle,
      category: input.category?.trim() || 'Institucional',
      network: input.network?.trim() || 'Instagram',
      followers: Math.max(0, Math.round(input.followers)),
      avatar_hue: input.avatar_hue || '#00F0FF',
      active: true,
      updated_at: now,
    };
    if (input.feed_url && input.feed_url.trim()) {
      payload.feed_url = input.feed_url.trim();
    }
    const { data, error } = await getSupabase()!
      .from('accounts')
      .upsert(payload, { onConflict: 'handle' })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Error guardando cuenta en Supabase');
    return {
      id: Number(data.id),
      handle: String(data.handle),
      name: String(data.name),
      category: String(data.category),
      network: String(data.network),
      followers: Number(data.followers),
      avatar_hue: String(data.avatar_hue),
      feed_url: data.feed_url ? String(data.feed_url) : '',
      active: Boolean(data.active),
      created_at: String(data.created_at),
      updated_at: String(data.updated_at),
    };
  }

  const db = getSqlite();
  db.prepare(`
    INSERT INTO accounts (handle, name, category, network, followers, avatar_hue, feed_url, active, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(handle) DO UPDATE SET
      name = excluded.name,
      category = excluded.category,
      network = excluded.network,
      followers = excluded.followers,
      feed_url = CASE WHEN excluded.feed_url != '' THEN excluded.feed_url ELSE accounts.feed_url END,
      updated_at = excluded.updated_at
  `).run(
    normalizedHandle,
    input.name.trim() || normalizedHandle,
    input.category?.trim() || 'Institucional',
    input.network?.trim() || 'Instagram',
    Math.max(0, Math.round(input.followers)),
    input.avatar_hue || '#00F0FF',
    input.feed_url?.trim() || '',
    now
  );

  const row = db.prepare('SELECT * FROM accounts WHERE handle = ?').get(normalizedHandle)!;
  return {
    id: Number(row.id),
    handle: String(row.handle),
    name: String(row.name),
    category: String(row.category),
    network: String(row.network),
    followers: Number(row.followers),
    avatar_hue: String(row.avatar_hue),
    feed_url: row.feed_url ? String(row.feed_url) : '',
    active: Boolean(row.active),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function updateAccount(
  id: number,
  patch: Partial<{
    handle: string;
    name: string;
    category: string;
    network: string;
    followers: number;
    avatar_hue: string;
    feed_url: string;
    active: boolean;
  }>
): Promise<AccountRecord | null> {
  await ensureInitialized();
  const now = new Date().toISOString();
  const normalizedHandle =
    patch.handle !== undefined
      ? patch.handle.trim().startsWith('@')
        ? patch.handle.trim()
        : `@${patch.handle.trim()}`
      : undefined;

  if (activeEngine === 'supabase') {
    const sb = getSupabase()!;
    const { data: current } = await sb.from('accounts').select('*').eq('id', id).maybeSingle();
    if (!current) return null;

    const updatePayload: Record<string, unknown> = { updated_at: now };
    if (normalizedHandle !== undefined && normalizedHandle.length > 1) updatePayload.handle = normalizedHandle;
    if (patch.name !== undefined) updatePayload.name = patch.name.trim() || String(current.name);
    if (patch.category !== undefined) updatePayload.category = patch.category.trim() || 'Institucional';
    if (patch.network !== undefined) updatePayload.network = patch.network.trim() || 'Instagram';
    if (patch.followers !== undefined) updatePayload.followers = Math.max(0, Math.round(patch.followers));
    if (patch.avatar_hue !== undefined) updatePayload.avatar_hue = patch.avatar_hue;
    if (patch.feed_url !== undefined && patch.feed_url.trim()) updatePayload.feed_url = patch.feed_url.trim();
    if (patch.active !== undefined) updatePayload.active = patch.active;

    const { data, error } = await sb.from('accounts').update(updatePayload).eq('id', id).select('*').single();
    if (error || !data) throw new Error(error?.message || 'No se pudo actualizar la cuenta.');

    if (normalizedHandle && normalizedHandle !== String(current.handle)) {
      await sb.from('posts').update({ handle: normalizedHandle }).eq('account_id', id);
    }

    return {
      id: Number(data.id),
      handle: String(data.handle),
      name: String(data.name),
      category: String(data.category),
      network: String(data.network),
      followers: Number(data.followers),
      avatar_hue: String(data.avatar_hue),
      feed_url: data.feed_url ? String(data.feed_url) : '',
      active: Boolean(data.active),
      created_at: String(data.created_at),
      updated_at: String(data.updated_at),
    };
  }

  const db = getSqlite();
  const existing = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!existing) return null;

  const finalHandle = normalizedHandle && normalizedHandle.length > 1 ? normalizedHandle : String(existing.handle);
  db.prepare(`
    UPDATE accounts
    SET handle = ?, name = ?, category = ?, network = ?, followers = ?, avatar_hue = ?, feed_url = ?, active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    finalHandle,
    patch.name !== undefined ? patch.name.trim() || String(existing.name) : String(existing.name),
    patch.category !== undefined ? patch.category.trim() || String(existing.category) : String(existing.category),
    patch.network !== undefined ? patch.network.trim() || String(existing.network) : String(existing.network),
    patch.followers !== undefined ? Math.max(0, Math.round(patch.followers)) : Number(existing.followers),
    patch.avatar_hue !== undefined ? patch.avatar_hue : String(existing.avatar_hue),
    patch.feed_url !== undefined ? patch.feed_url.trim() : String(existing.feed_url ?? ''),
    patch.active !== undefined ? (patch.active ? 1 : 0) : Number(existing.active),
    now,
    id
  );

  if (finalHandle !== String(existing.handle)) {
    db.prepare('UPDATE posts SET handle = ? WHERE account_id = ?').run(finalHandle, id);
  }

  const row = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id)!;
  return {
    id: Number(row.id),
    handle: String(row.handle),
    name: String(row.name),
    category: String(row.category),
    network: String(row.network),
    followers: Number(row.followers),
    avatar_hue: String(row.avatar_hue),
    feed_url: row.feed_url ? String(row.feed_url) : '',
    active: Boolean(row.active),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function deleteAccount(id: number): Promise<boolean> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { error } = await getSupabase()!.from('accounts').delete().eq('id', id);
    return !error;
  }
  const res = getSqlite().prepare('DELETE FROM accounts WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export async function getAllSnapshots(): Promise<SnapshotRecord[]> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!.from('snapshots').select('*').order('week_index');
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: Number(r.id),
      account_id: Number(r.account_id),
      snapshot_date: String(r.snapshot_date),
      cycle_label: String(r.cycle_label) as CycleLabel,
      week_index: Number(r.week_index),
      followers: Number(r.followers),
      posts_count: Number(r.posts_count),
      likes: Number(r.likes),
      comments: Number(r.comments),
      er_percent: Number(r.er_percent),
      ppi_score: Number(r.ppi_score),
      source_channel: String(r.source_channel) as SourceChannel,
      created_at: String(r.created_at),
    }));
  }

  const rows = getSqlite().prepare('SELECT * FROM snapshots ORDER BY account_id ASC, cycle_label ASC, week_index ASC').all();
  return rows.map((r) => ({
    id: Number(r.id),
    account_id: Number(r.account_id),
    snapshot_date: String(r.snapshot_date),
    cycle_label: String(r.cycle_label) as CycleLabel,
    week_index: Number(r.week_index),
    followers: Number(r.followers),
    posts_count: Number(r.posts_count),
    likes: Number(r.likes),
    comments: Number(r.comments),
    er_percent: Number(r.er_percent),
    ppi_score: Number(r.ppi_score),
    source_channel: String(r.source_channel) as SourceChannel,
    created_at: String(r.created_at),
  }));
}

export async function upsertSnapshot(input: {
  account_id: number;
  snapshot_date: string;
  cycle_label: CycleLabel;
  week_index: number;
  followers: number;
  posts_count: number;
  likes: number;
  comments: number;
  er_percent: number;
  ppi_score: number;
  source_channel: SourceChannel;
}): Promise<void> {
  await ensureInitialized();
  const wk = Math.min(4, Math.max(1, Math.round(input.week_index)));

  if (activeEngine === 'supabase') {
    const { error } = await getSupabase()!.from('snapshots').upsert(
      {
        account_id: input.account_id,
        snapshot_date: input.snapshot_date,
        cycle_label: input.cycle_label,
        week_index: wk,
        followers: Math.round(input.followers),
        posts_count: Math.round(input.posts_count),
        likes: Math.round(input.likes),
        comments: Math.round(input.comments),
        er_percent: Number(input.er_percent.toFixed(2)),
        ppi_score: Number(input.ppi_score.toFixed(1)),
        source_channel: input.source_channel,
      },
      { onConflict: 'account_id,cycle_label,week_index' }
    );
    if (error) throw new Error(error.message);
    return;
  }

  getSqlite().prepare(`
    INSERT INTO snapshots (account_id, snapshot_date, cycle_label, week_index, followers, posts_count, likes, comments, er_percent, ppi_score, source_channel)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, cycle_label, week_index) DO UPDATE SET
      snapshot_date = excluded.snapshot_date,
      followers = excluded.followers,
      posts_count = excluded.posts_count,
      likes = excluded.likes,
      comments = excluded.comments,
      er_percent = excluded.er_percent,
      ppi_score = excluded.ppi_score,
      source_channel = excluded.source_channel
  `).run(
    input.account_id,
    input.snapshot_date,
    input.cycle_label,
    wk,
    Math.round(input.followers),
    Math.round(input.posts_count),
    Math.round(input.likes),
    Math.round(input.comments),
    Number(input.er_percent.toFixed(2)),
    Number(input.ppi_score.toFixed(1)),
    input.source_channel
  );
}

export async function getAllPosts(): Promise<PostRecord[]> {
  await ensureInitialized();
  const MEDIA_CHANNELS: MediaOriginType[] = ['Redes Sociales', 'Redes Sociales', 'Prensa Digital', 'Portales Web', 'Radio Regional', 'Televisión'];
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!.from('posts').select('*').order('published_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r, idx) => ({
      id: Number(r.id),
      post_id: String(r.post_id),
      account_id: Number(r.account_id),
      handle: String(r.handle),
      published_at: String(r.published_at),
      format: String(r.format) as PostFormat,
      source_media: (r.source_media ? String(r.source_media) : MEDIA_CHANNELS[idx % MEDIA_CHANNELS.length]) as MediaOriginType,
      caption: String(r.caption),
      hashtags: parseJsonArray(r.hashtags),
      likes: Number(r.likes),
      comments: Number(r.comments),
      er_percent: Number(r.er_percent),
      sentiment: String(r.sentiment) as SentimentType,
      source_channel: String(r.source_channel) as SourceChannel,
      created_at: String(r.created_at),
    }));
  }

  const rows = getSqlite().prepare('SELECT * FROM posts ORDER BY published_at DESC, id DESC').all();
  return rows.map((r, idx) => ({
    id: Number(r.id),
    post_id: String(r.post_id),
    account_id: Number(r.account_id),
    handle: String(r.handle),
    published_at: String(r.published_at),
    format: String(r.format) as PostFormat,
    source_media: (r.source_media && String(r.source_media) !== 'Redes Sociales'
      ? String(r.source_media)
      : r.post_id && String(r.post_id).startsWith('post_')
        ? MEDIA_CHANNELS[idx % MEDIA_CHANNELS.length]
        : String(r.source_media || 'Redes Sociales')) as MediaOriginType,
    caption: String(r.caption),
    hashtags: parseJsonArray(r.hashtags),
    likes: Number(r.likes),
    comments: Number(r.comments),
    er_percent: Number(r.er_percent),
    sentiment: String(r.sentiment) as SentimentType,
    source_channel: String(r.source_channel) as SourceChannel,
    created_at: String(r.created_at),
  }));
}

export async function upsertPost(input: {
  post_id: string;
  account_id: number;
  handle: string;
  published_at: string;
  format: PostFormat;
  source_media?: MediaOriginType;
  caption: string;
  hashtags: string[];
  likes: number;
  comments: number;
  er_percent: number;
  sentiment: SentimentType;
  source_channel: SourceChannel;
}): Promise<void> {
  await ensureInitialized();
  const media = input.source_media || 'Redes Sociales';
  if (activeEngine === 'supabase') {
    const { error } = await getSupabase()!.from('posts').upsert(
      {
        post_id: input.post_id,
        account_id: input.account_id,
        handle: input.handle,
        published_at: input.published_at,
        format: input.format,
        source_media: media,
        caption: input.caption,
        hashtags: input.hashtags,
        likes: Math.round(input.likes),
        comments: Math.round(input.comments),
        er_percent: Number(input.er_percent.toFixed(2)),
        sentiment: input.sentiment,
        source_channel: input.source_channel,
      },
      { onConflict: 'post_id' }
    );
    if (error) throw new Error(error.message);
    return;
  }

  getSqlite().prepare(`
    INSERT INTO posts (post_id, account_id, handle, published_at, format, source_media, caption, hashtags, likes, comments, er_percent, sentiment, source_channel)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(post_id) DO UPDATE SET
      published_at = excluded.published_at,
      format = excluded.format,
      source_media = excluded.source_media,
      caption = excluded.caption,
      hashtags = excluded.hashtags,
      likes = excluded.likes,
      comments = excluded.comments,
      er_percent = excluded.er_percent,
      sentiment = excluded.sentiment,
      source_channel = excluded.source_channel
  `).run(
    input.post_id,
    input.account_id,
    input.handle,
    input.published_at,
    input.format,
    media,
    input.caption,
    JSON.stringify(input.hashtags),
    Math.round(input.likes),
    Math.round(input.comments),
    Number(input.er_percent.toFixed(2)),
    input.sentiment,
    input.source_channel
  );
}

export async function getAllSearchTerms(): Promise<SearchTermRecord[]> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!.from('search_terms').select('*').order('mention_count', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: Number(r.id),
      term: String(r.term),
      term_type: String(r.term_type) as TermType,
      cluster: String(r.cluster),
      aliases: parseJsonArray(r.aliases),
      is_active: Boolean(r.is_active),
      mention_count: Number(r.mention_count),
      avg_er: Number(r.avg_er),
      trend_delta: Number(r.trend_delta),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  }

  const rows = getSqlite().prepare('SELECT * FROM search_terms ORDER BY mention_count DESC, id ASC').all();
  return rows.map((r) => ({
    id: Number(r.id),
    term: String(r.term),
    term_type: String(r.term_type) as TermType,
    cluster: String(r.cluster),
    aliases: parseJsonArray(r.aliases),
    is_active: Boolean(r.is_active),
    mention_count: Number(r.mention_count),
    avg_er: Number(r.avg_er),
    trend_delta: Number(r.trend_delta),
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  }));
}

export async function createSearchTerm(input: {
  term: string;
  term_type: TermType;
  cluster: string;
  aliases: string[];
  is_active?: boolean;
}): Promise<SearchTermRecord> {
  await ensureInitialized();
  const now = new Date().toISOString();

  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!
      .from('search_terms')
      .insert({
        term: input.term.trim(),
        term_type: input.term_type,
        cluster: input.cluster.trim(),
        aliases: input.aliases,
        is_active: input.is_active ?? true,
        updated_at: now,
      })
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Error creando término');
    return {
      id: Number(data.id),
      term: String(data.term),
      term_type: String(data.term_type) as TermType,
      cluster: String(data.cluster),
      aliases: parseJsonArray(data.aliases),
      is_active: Boolean(data.is_active),
      mention_count: Number(data.mention_count),
      avg_er: Number(data.avg_er),
      trend_delta: Number(data.trend_delta),
      created_at: String(data.created_at),
      updated_at: String(data.updated_at),
    };
  }

  const db = getSqlite();
  const res = db
    .prepare(`
      INSERT INTO search_terms (term, term_type, cluster, aliases, is_active, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(input.term.trim(), input.term_type, input.cluster.trim(), JSON.stringify(input.aliases), input.is_active === false ? 0 : 1, now);

  const row = db.prepare('SELECT * FROM search_terms WHERE id = ?').get(Number(res.lastInsertRowid))!;
  return {
    id: Number(row.id),
    term: String(row.term),
    term_type: String(row.term_type) as TermType,
    cluster: String(row.cluster),
    aliases: parseJsonArray(row.aliases),
    is_active: Boolean(row.is_active),
    mention_count: Number(row.mention_count),
    avg_er: Number(row.avg_er),
    trend_delta: Number(row.trend_delta),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function updateSearchTerm(
  id: number,
  patch: Partial<{ term: string; term_type: TermType; cluster: string; aliases: string[]; is_active: boolean }>
): Promise<SearchTermRecord | null> {
  await ensureInitialized();
  const now = new Date().toISOString();

  if (activeEngine === 'supabase') {
    const updatePayload: Record<string, unknown> = { updated_at: now };
    if (patch.term !== undefined) updatePayload.term = patch.term.trim();
    if (patch.term_type !== undefined) updatePayload.term_type = patch.term_type;
    if (patch.cluster !== undefined) updatePayload.cluster = patch.cluster.trim();
    if (patch.aliases !== undefined) updatePayload.aliases = patch.aliases;
    if (patch.is_active !== undefined) updatePayload.is_active = patch.is_active;

    const { data, error } = await getSupabase()!
      .from('search_terms')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();
    if (error || !data) return null;
    return {
      id: Number(data.id),
      term: String(data.term),
      term_type: String(data.term_type) as TermType,
      cluster: String(data.cluster),
      aliases: parseJsonArray(data.aliases),
      is_active: Boolean(data.is_active),
      mention_count: Number(data.mention_count),
      avg_er: Number(data.avg_er),
      trend_delta: Number(data.trend_delta),
      created_at: String(data.created_at),
      updated_at: String(data.updated_at),
    };
  }

  const db = getSqlite();
  const existing = db.prepare('SELECT * FROM search_terms WHERE id = ?').get(id);
  if (!existing) return null;

  db.prepare(`
    UPDATE search_terms
    SET term = ?, term_type = ?, cluster = ?, aliases = ?, is_active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    patch.term !== undefined ? patch.term.trim() : String(existing.term),
    patch.term_type !== undefined ? patch.term_type : String(existing.term_type),
    patch.cluster !== undefined ? patch.cluster.trim() : String(existing.cluster),
    patch.aliases !== undefined ? JSON.stringify(patch.aliases) : String(existing.aliases),
    patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : Number(existing.is_active),
    now,
    id
  );

  const row = db.prepare('SELECT * FROM search_terms WHERE id = ?').get(id)!;
  return {
    id: Number(row.id),
    term: String(row.term),
    term_type: String(row.term_type) as TermType,
    cluster: String(row.cluster),
    aliases: parseJsonArray(row.aliases),
    is_active: Boolean(row.is_active),
    mention_count: Number(row.mention_count),
    avg_er: Number(row.avg_er),
    trend_delta: Number(row.trend_delta),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function deleteSearchTerm(id: number): Promise<boolean> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { error } = await getSupabase()!.from('search_terms').delete().eq('id', id);
    return !error;
  }
  const res = getSqlite().prepare('DELETE FROM search_terms WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export async function replaceTermMatchesAndStats(
  matches: Array<{ term_id: number; post_id: string; account_id: number; matched_text: string }>,
  termStats: Array<{ id: number; mention_count: number; avg_er: number; trend_delta: number }>
): Promise<void> {
  await ensureInitialized();
  const now = new Date().toISOString();

  if (activeEngine === 'supabase') {
    const sb = getSupabase()!;
    await sb.from('term_matches').delete().neq('id', 0);
    if (matches.length > 0) {
      await sb.from('term_matches').insert(matches);
    }
    for (const stat of termStats) {
      await sb
        .from('search_terms')
        .update({
          mention_count: stat.mention_count,
          avg_er: stat.avg_er,
          trend_delta: stat.trend_delta,
          updated_at: now,
        })
        .eq('id', stat.id);
    }
    return;
  }

  const db = getSqlite();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM term_matches').run();
    const ins = db.prepare(`
      INSERT INTO term_matches (term_id, post_id, account_id, matched_text)
      VALUES (?, ?, ?, ?)
    `);
    for (const m of matches) {
      ins.run(m.term_id, m.post_id, m.account_id, m.matched_text);
    }
    const upd = db.prepare(`
      UPDATE search_terms
      SET mention_count = ?, avg_er = ?, trend_delta = ?, updated_at = ?
      WHERE id = ?
    `);
    for (const s of termStats) {
      upd.run(s.mention_count, s.avg_er, s.trend_delta, now, s.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export async function getAllTermMatches(): Promise<
  Array<{ term_id: number; post_id: string; account_id: number; matched_text: string }>
> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!.from('term_matches').select('term_id,post_id,account_id,matched_text');
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      term_id: Number(r.term_id),
      post_id: String(r.post_id),
      account_id: Number(r.account_id),
      matched_text: String(r.matched_text),
    }));
  }

  const rows = getSqlite().prepare('SELECT term_id, post_id, account_id, matched_text FROM term_matches').all();
  return rows.map((r) => ({
    term_id: Number(r.term_id),
    post_id: String(r.post_id),
    account_id: Number(r.account_id),
    matched_text: String(r.matched_text),
  }));
}

export async function addSyncRun(input: {
  channel: SourceChannel;
  status: 'success' | 'warning' | 'error';
  records_processed: number;
  details: string;
}): Promise<void> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    await getSupabase()!.from('sync_runs').insert(input);
    return;
  }
  getSqlite()
    .prepare('INSERT INTO sync_runs (channel, status, records_processed, details) VALUES (?, ?, ?, ?)')
    .run(input.channel, input.status, input.records_processed, input.details);
}

export async function getSyncRuns(limit = 15): Promise<SyncRunRecord[]> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!
      .from('sync_runs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: Number(r.id),
      channel: String(r.channel) as SourceChannel,
      status: String(r.status) as 'success' | 'warning' | 'error',
      records_processed: Number(r.records_processed),
      details: String(r.details),
      created_at: String(r.created_at),
    }));
  }

  const rows = getSqlite().prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT ?').all(limit);
  return rows.map((r) => ({
    id: Number(r.id),
    channel: String(r.channel) as SourceChannel,
    status: String(r.status) as 'success' | 'warning' | 'error',
    records_processed: Number(r.records_processed),
    details: String(r.details),
    created_at: String(r.created_at),
  }));
}

export async function addAuditLog(input: {
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  ip_address?: string;
}): Promise<void> {
  await ensureInitialized();
  const payload = {
    actor_role: input.actor_role,
    action: input.action,
    entity_type: input.entity_type,
    entity_id: input.entity_id,
    details: input.details,
    ip_address: input.ip_address || '',
  };
  if (activeEngine === 'supabase') {
    await getSupabase()!.from('audit_logs').insert(payload);
    return;
  }
  getSqlite()
    .prepare('INSERT INTO audit_logs (actor_role, action, entity_type, entity_id, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)')
    .run(payload.actor_role, payload.action, payload.entity_type, payload.entity_id, payload.details, payload.ip_address);
}

export async function getAuditLogs(limit = 60): Promise<AuditLogRecord[]> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: Number(r.id),
      actor_role: String(r.actor_role),
      action: String(r.action),
      entity_type: String(r.entity_type),
      entity_id: String(r.entity_id),
      details: String(r.details),
      ip_address: String(r.ip_address),
      created_at: String(r.created_at),
    }));
  }

  const rows = getSqlite().prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit);
  return rows.map((r) => ({
    id: Number(r.id),
    actor_role: String(r.actor_role),
    action: String(r.action),
    entity_type: String(r.entity_type),
    entity_id: String(r.entity_id),
    details: String(r.details),
    ip_address: String(r.ip_address),
    created_at: String(r.created_at),
  }));
}

export async function addApiErrorLog(input: {
  channel: SourceChannel | 'system';
  endpoint?: string;
  http_status?: number;
  error_code?: string;
  message: string;
  response_body?: string;
  context_info?: string;
}): Promise<void> {
  try {
    await ensureInitialized();
    const row = {
      channel: input.channel,
      endpoint: (input.endpoint || '').slice(0, 400),
      http_status: Number.isFinite(Number(input.http_status)) ? Number(input.http_status) : 0,
      error_code: (input.error_code || '').slice(0, 80),
      message: (input.message || 'Error de API').slice(0, 600),
      response_body: (input.response_body || '').slice(0, 1400),
      context_info: (input.context_info || '').slice(0, 260),
    };
    if (activeEngine === 'supabase') {
      await getSupabase()!.from('api_error_logs').insert(row);
      return;
    }
    const db = getSqlite();
    db.prepare(
      'INSERT INTO api_error_logs (channel, endpoint, http_status, error_code, message, response_body, context_info) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(row.channel, row.endpoint, row.http_status, row.error_code, row.message, row.response_body, row.context_info);
    db.prepare('DELETE FROM api_error_logs WHERE id NOT IN (SELECT id FROM api_error_logs ORDER BY id DESC LIMIT 150)').run();
  } catch (err) {
    console.warn('No se pudo registrar api_error_logs:', err);
  }
}

export async function getApiErrorLogs(limit = 50): Promise<ApiErrorLogRecord[]> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!
      .from('api_error_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) {
      return [];
    }
    return (data ?? []).map((r) => ({
      id: Number(r.id),
      channel: String(r.channel) as SourceChannel | 'system',
      endpoint: String(r.endpoint || ''),
      http_status: Number(r.http_status || 0),
      error_code: String(r.error_code || ''),
      message: String(r.message || ''),
      response_body: String(r.response_body || ''),
      context_info: String(r.context_info || ''),
      created_at: String(r.created_at),
    }));
  }

  const rows = getSqlite().prepare('SELECT * FROM api_error_logs ORDER BY id DESC LIMIT ?').all(limit);
  return rows.map((r) => ({
    id: Number(r.id),
    channel: String(r.channel) as SourceChannel | 'system',
    endpoint: String(r.endpoint || ''),
    http_status: Number(r.http_status || 0),
    error_code: String(r.error_code || ''),
    message: String(r.message || ''),
    response_body: String(r.response_body || ''),
    context_info: String(r.context_info || ''),
    created_at: String(r.created_at),
  }));
}

export async function clearApiErrorLogs(): Promise<number> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!.from('api_error_logs').delete().neq('id', 0).select('id');
    if (error) throw new Error(error.message);
    return (data ?? []).length;
  }
  const res = getSqlite().prepare('DELETE FROM api_error_logs').run();
  return Number(res.changes);
}

export async function getSetting(key: string): Promise<string | null> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data } = await getSupabase()!.from('app_settings').select('value').eq('key', key).maybeSingle();
    return data?.value ? String(data.value) : null;
  }
  const row = getSqlite().prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  return row?.value ? String(row.value) : null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await ensureInitialized();
  const now = new Date().toISOString();
  if (activeEngine === 'supabase') {
    await getSupabase()!.from('app_settings').upsert({ key, value, updated_at: now }, { onConflict: 'key' });
    return;
  }
  getSqlite()
    .prepare(`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `)
    .run(key, value, now);
}

export async function getAlertRules(): Promise<AlertRuleRecord[]> {
  await ensureInitialized();
  const accounts = await getAllAccounts();
  const accMap = new Map(accounts.map((a) => [a.id, a]));

  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!
      .from('alert_rules')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => {
      const acc = accMap.get(Number(r.account_id));
      return {
        id: Number(r.id),
        account_id: Number(r.account_id),
        handle: acc?.handle ?? '@cuenta',
        account_name: acc?.name ?? 'Cuenta',
        metric: (String(r.metric) === 'PPI' ? 'PPI' : 'ER') as AlertMetric,
        condition: (String(r.condition) === 'lte' ? 'lte' : 'gte') as AlertCondition,
        threshold: Number(r.threshold),
        is_active: Boolean(r.is_active),
        last_triggered_at: r.last_triggered_at ? String(r.last_triggered_at) : null,
        created_at: String(r.created_at),
        updated_at: String(r.updated_at),
      };
    });
  }

  const rows = getSqlite().prepare('SELECT * FROM alert_rules ORDER BY id DESC').all();
  return rows.map((r) => {
    const acc = accMap.get(Number(r.account_id));
    return {
      id: Number(r.id),
      account_id: Number(r.account_id),
      handle: acc?.handle ?? '@cuenta',
      account_name: acc?.name ?? 'Cuenta',
      metric: (String(r.metric) === 'PPI' ? 'PPI' : 'ER') as AlertMetric,
      condition: (String(r.condition) === 'lte' ? 'lte' : 'gte') as AlertCondition,
      threshold: Number(r.threshold),
      is_active: Number(r.is_active) === 1,
      last_triggered_at: r.last_triggered_at ? String(r.last_triggered_at) : null,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    };
  });
}

export async function createAlertRule(input: {
  account_id: number;
  metric: AlertMetric;
  condition: AlertCondition;
  threshold: number;
}): Promise<AlertRuleRecord> {
  await ensureInitialized();
  const now = new Date().toISOString();
  const accounts = await getAllAccounts();
  const acc = accounts.find((a) => a.id === input.account_id);
  if (!acc) {
    throw new Error('La cuenta seleccionada no existe.');
  }

  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!
      .from('alert_rules')
      .insert({
        account_id: input.account_id,
        metric: input.metric,
        condition: input.condition,
        threshold: input.threshold,
        is_active: true,
        updated_at: now,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || 'Error creando regla de alerta');
    return {
      id: Number(data.id),
      account_id: Number(data.account_id),
      handle: acc.handle,
      account_name: acc.name,
      metric: input.metric,
      condition: input.condition,
      threshold: Number(data.threshold),
      is_active: Boolean(data.is_active),
      last_triggered_at: data.last_triggered_at ? String(data.last_triggered_at) : null,
      created_at: String(data.created_at),
      updated_at: String(data.updated_at),
    };
  }

  const info = getSqlite()
    .prepare(`
      INSERT INTO alert_rules (account_id, metric, condition, threshold, is_active, updated_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `)
    .run(input.account_id, input.metric, input.condition, input.threshold, now);

  const row = getSqlite().prepare('SELECT * FROM alert_rules WHERE id = ?').get(Number(info.lastInsertRowid))!;
  return {
    id: Number(row.id),
    account_id: Number(row.account_id),
    handle: acc.handle,
    account_name: acc.name,
    metric: input.metric,
    condition: input.condition,
    threshold: Number(row.threshold),
    is_active: Number(row.is_active) === 1,
    last_triggered_at: row.last_triggered_at ? String(row.last_triggered_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export async function updateAlertRule(
  id: number,
  patch: Partial<{ is_active: boolean; threshold: number; condition: AlertCondition; last_triggered_at: string }>
): Promise<AlertRuleRecord | null> {
  await ensureInitialized();
  const now = new Date().toISOString();

  if (activeEngine === 'supabase') {
    const updateBody: Record<string, unknown> = { updated_at: now };
    if (patch.is_active !== undefined) updateBody.is_active = patch.is_active;
    if (patch.threshold !== undefined) updateBody.threshold = patch.threshold;
    if (patch.condition !== undefined) updateBody.condition = patch.condition;
    if (patch.last_triggered_at !== undefined) updateBody.last_triggered_at = patch.last_triggered_at;

    const { data, error } = await getSupabase()!
      .from('alert_rules')
      .update(updateBody)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const all = await getAlertRules();
    return all.find((r) => r.id === id) ?? null;
  }

  const db = getSqlite();
  const current = db.prepare('SELECT * FROM alert_rules WHERE id = ?').get(id);
  if (!current) return null;

  const nextActive = patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : Number(current.is_active);
  const nextThreshold = patch.threshold !== undefined ? patch.threshold : Number(current.threshold);
  const nextCondition = patch.condition !== undefined ? patch.condition : String(current.condition);
  const nextTriggered =
    patch.last_triggered_at !== undefined
      ? patch.last_triggered_at
      : current.last_triggered_at
        ? String(current.last_triggered_at)
        : null;

  db.prepare(`
    UPDATE alert_rules
    SET is_active = ?, threshold = ?, condition = ?, last_triggered_at = ?, updated_at = ?
    WHERE id = ?
  `).run(nextActive, nextThreshold, nextCondition, nextTriggered, now, id);

  const all = await getAlertRules();
  return all.find((r) => r.id === id) ?? null;
}

export async function deleteAlertRule(id: number): Promise<boolean> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { error } = await getSupabase()!.from('alert_rules').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return true;
  }
  const res = getSqlite().prepare('DELETE FROM alert_rules WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export async function getAlertEvents(limit = 40): Promise<AlertEventRecord[]> {
  await ensureInitialized();
  const accounts = await getAllAccounts();
  const accMap = new Map(accounts.map((a) => [a.id, a]));

  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!
      .from('alert_events')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => {
      const acc = accMap.get(Number(r.account_id));
      return {
        id: Number(r.id),
        rule_id: Number(r.rule_id),
        account_id: Number(r.account_id),
        handle: acc?.handle ?? '@cuenta',
        account_name: acc?.name ?? 'Cuenta',
        metric: (String(r.metric) === 'PPI' ? 'PPI' : 'ER') as AlertMetric,
        condition: (String(r.condition) === 'lte' ? 'lte' : 'gte') as AlertCondition,
        threshold: Number(r.threshold),
        observed_value: Number(r.observed_value),
        message: String(r.message),
        acknowledged: Boolean(r.acknowledged),
        created_at: String(r.created_at),
      };
    });
  }

  const rows = getSqlite().prepare('SELECT * FROM alert_events ORDER BY id DESC LIMIT ?').all(limit);
  return rows.map((r) => {
    const acc = accMap.get(Number(r.account_id));
    return {
      id: Number(r.id),
      rule_id: Number(r.rule_id),
      account_id: Number(r.account_id),
      handle: acc?.handle ?? '@cuenta',
      account_name: acc?.name ?? 'Cuenta',
      metric: (String(r.metric) === 'PPI' ? 'PPI' : 'ER') as AlertMetric,
      condition: (String(r.condition) === 'lte' ? 'lte' : 'gte') as AlertCondition,
      threshold: Number(r.threshold),
      observed_value: Number(r.observed_value),
      message: String(r.message),
      acknowledged: Number(r.acknowledged) === 1,
      created_at: String(r.created_at),
    };
  });
}

export async function createAlertEvent(input: {
  rule_id: number;
  account_id: number;
  metric: AlertMetric;
  condition: AlertCondition;
  threshold: number;
  observed_value: number;
  message: string;
}): Promise<AlertEventRecord> {
  await ensureInitialized();
  const accounts = await getAllAccounts();
  const acc = accounts.find((a) => a.id === input.account_id);

  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!
      .from('alert_events')
      .insert({
        rule_id: input.rule_id,
        account_id: input.account_id,
        metric: input.metric,
        condition: input.condition,
        threshold: input.threshold,
        observed_value: input.observed_value,
        message: input.message,
        acknowledged: false,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || 'Error guardando evento de alerta');
    return {
      id: Number(data.id),
      rule_id: Number(data.rule_id),
      account_id: Number(data.account_id),
      handle: acc?.handle ?? '@cuenta',
      account_name: acc?.name ?? 'Cuenta',
      metric: input.metric,
      condition: input.condition,
      threshold: Number(data.threshold),
      observed_value: Number(data.observed_value),
      message: String(data.message),
      acknowledged: Boolean(data.acknowledged),
      created_at: String(data.created_at),
    };
  }

  const info = getSqlite()
    .prepare(`
      INSERT INTO alert_events (rule_id, account_id, metric, condition, threshold, observed_value, message, acknowledged)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `)
    .run(
      input.rule_id,
      input.account_id,
      input.metric,
      input.condition,
      input.threshold,
      input.observed_value,
      input.message
    );
  const row = getSqlite().prepare('SELECT * FROM alert_events WHERE id = ?').get(Number(info.lastInsertRowid))!;
  return {
    id: Number(row.id),
    rule_id: Number(row.rule_id),
    account_id: Number(row.account_id),
    handle: acc?.handle ?? '@cuenta',
    account_name: acc?.name ?? 'Cuenta',
    metric: input.metric,
    condition: input.condition,
    threshold: Number(row.threshold),
    observed_value: Number(row.observed_value),
    message: String(row.message),
    acknowledged: Number(row.acknowledged) === 1,
    created_at: String(row.created_at),
  };
}

export async function acknowledgeAlertEvent(id: number): Promise<boolean> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { error } = await getSupabase()!.from('alert_events').update({ acknowledged: true }).eq('id', id);
    if (error) throw new Error(error.message);
    return true;
  }
  const res = getSqlite().prepare('UPDATE alert_events SET acknowledged = 1 WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export async function acknowledgeAllAlertEvents(): Promise<number> {
  await ensureInitialized();
  if (activeEngine === 'supabase') {
    const { data, error } = await getSupabase()!
      .from('alert_events')
      .update({ acknowledged: true })
      .eq('acknowledged', false)
      .select('id');
    if (error) throw new Error(error.message);
    return (data ?? []).length;
  }
  const res = getSqlite().prepare('UPDATE alert_events SET acknowledged = 1 WHERE acknowledged = 0').run();
  return Number(res.changes);
}
