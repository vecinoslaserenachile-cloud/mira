-- Proyecto 4 · Plataforma Dinámica de Inteligencia Digital y Monitoreo Continuo
-- Esquema PostgreSQL listo para ejecutar en Supabase SQL Editor

create table if not exists public.accounts (
  id bigserial primary key,
  handle text not null unique,
  name text not null,
  category text not null default 'Institucional',
  network text not null default 'Instagram',
  followers integer not null default 0,
  avatar_hue text not null default '#00F0FF',
  feed_url text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.snapshots (
  id bigserial primary key,
  account_id bigint not null references public.accounts(id) on delete cascade,
  snapshot_date text not null,
  cycle_label text not null check (cycle_label in ('actual', 'anterior')),
  week_index integer not null check (week_index between 1 and 4),
  followers integer not null default 0,
  posts_count integer not null default 0,
  likes integer not null default 0,
  comments integer not null default 0,
  er_percent double precision not null default 0,
  ppi_score double precision not null default 0,
  source_channel text not null default 'manual',
  created_at timestamptz not null default now(),
  unique(account_id, cycle_label, week_index)
);

create table if not exists public.posts (
  id bigserial primary key,
  post_id text not null unique,
  account_id bigint not null references public.accounts(id) on delete cascade,
  handle text not null,
  published_at text not null,
  format text not null check (format in ('Reel', 'Video', 'Carrusel', 'Imagen')),
  source_media text not null default 'Redes Sociales',
  caption text not null,
  hashtags jsonb not null default '[]'::jsonb,
  likes integer not null default 0,
  comments integer not null default 0,
  er_percent double precision not null default 0,
  sentiment text not null default 'Neutral' check (sentiment in ('Positivo', 'Neutral', 'Negativo')),
  source_channel text not null default 'manual',
  created_at timestamptz not null default now()
);

create table if not exists public.search_terms (
  id bigserial primary key,
  term text not null unique,
  term_type text not null check (term_type in ('keyword', 'exact_phrase', 'hashtag', 'synonym')),
  cluster text not null,
  aliases jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  mention_count integer not null default 0,
  avg_er double precision not null default 0,
  trend_delta double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.term_matches (
  id bigserial primary key,
  term_id bigint not null references public.search_terms(id) on delete cascade,
  post_id text not null,
  account_id bigint not null references public.accounts(id) on delete cascade,
  matched_text text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.sync_runs (
  id bigserial primary key,
  channel text not null,
  status text not null,
  records_processed integer not null default 0,
  details text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id bigserial primary key,
  actor_role text not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  details text not null,
  ip_address text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.alert_rules (
  id bigserial primary key,
  account_id bigint not null references public.accounts(id) on delete cascade,
  metric text not null check (metric in ('ER', 'PPI')),
  condition text not null check (condition in ('gte', 'lte')),
  threshold double precision not null,
  is_active boolean not null default true,
  last_triggered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.alert_events (
  id bigserial primary key,
  rule_id bigint not null references public.alert_rules(id) on delete cascade,
  account_id bigint not null references public.accounts(id) on delete cascade,
  metric text not null check (metric in ('ER', 'PPI')),
  condition text not null check (condition in ('gte', 'lte')),
  threshold double precision not null,
  observed_value double precision not null,
  message text not null,
  acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.api_error_logs (
  id bigserial primary key,
  channel text not null default 'system',
  endpoint text not null default '',
  http_status integer not null default 0,
  error_code text not null default '',
  message text not null,
  response_body text not null default '',
  context_info text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_snapshots_account on public.snapshots(account_id, cycle_label, week_index);
create index if not exists idx_posts_account on public.posts(account_id, published_at);
create index if not exists idx_term_matches_term on public.term_matches(term_id);
create index if not exists idx_audit_logs_created on public.audit_logs(created_at desc);
create index if not exists idx_alert_events_ack on public.alert_events(acknowledged, created_at desc);
create index if not exists idx_api_error_logs_created on public.api_error_logs(created_at desc);

-- Habilitar RLS (el servidor Express opera con SERVICE_ROLE_KEY)
alter table public.accounts enable row level security;
alter table public.snapshots enable row level security;
alter table public.posts enable row level security;
alter table public.search_terms enable row level security;
alter table public.term_matches enable row level security;
alter table public.sync_runs enable row level security;
alter table public.audit_logs enable row level security;
alter table public.app_settings enable row level security;
alter table public.alert_rules enable row level security;
alter table public.alert_events enable row level security;
alter table public.api_error_logs enable row level security;

alter table public.accounts add column if not exists feed_url text not null default '';
