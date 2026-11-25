export type PostFormat = 'Reel' | 'Video' | 'Carrusel' | 'Imagen';
export type MediaOriginType = 'Redes Sociales' | 'Prensa Digital' | 'Radio Regional' | 'Televisión' | 'Portales Web';
export type SentimentType = 'Positivo' | 'Neutral' | 'Negativo';
export type TermType = 'keyword' | 'exact_phrase' | 'hashtag' | 'synonym';
export type SourceChannel = 'fanpage_karma' | 'free_rss' | 'webhook' | 'csv_import' | 'manual';
export type CycleLabel = 'actual' | 'anterior';
export type AlertMetric = 'ER' | 'PPI';
export type AlertCondition = 'gte' | 'lte';

export interface AccountRecord {
  id: number;
  handle: string;
  name: string;
  category: string;
  network: string;
  followers: number;
  avatar_hue: string;
  feed_url?: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SnapshotRecord {
  id: number;
  account_id: number;
  snapshot_date: string;
  cycle_label: CycleLabel;
  week_index: number; // 1..4
  followers: number;
  posts_count: number;
  likes: number;
  comments: number;
  er_percent: number;
  ppi_score: number;
  source_channel: SourceChannel;
  created_at: string;
}

export interface PostRecord {
  id: number;
  post_id: string;
  account_id: number;
  handle: string;
  published_at: string;
  format: PostFormat;
  source_media: MediaOriginType;
  caption: string;
  hashtags: string[];
  likes: number;
  comments: number;
  er_percent: number;
  sentiment: SentimentType;
  source_channel: SourceChannel;
  created_at: string;
}

export interface SearchTermRecord {
  id: number;
  term: string;
  term_type: TermType;
  cluster: string;
  aliases: string[];
  is_active: boolean;
  mention_count: number;
  avg_er: number;
  trend_delta: number;
  created_at: string;
  updated_at: string;
}

export interface TermMatchSummary {
  term_id: number;
  term: string;
  cluster: string;
  term_type: TermType;
  aliases: string[];
  is_active: boolean;
  mention_count: number;
  avg_er: number;
  trend_delta: number;
  leading_actors: Array<{
    account_id: number;
    handle: string;
    name: string;
    mentions: number;
    avg_er: number;
  }>;
  recent_posts: Array<{
    post_id: string;
    handle: string;
    published_at: string;
    format: PostFormat;
    caption: string;
    er_percent: number;
    matched_text: string;
  }>;
}

export interface SemanticEdge {
  source: string;
  target: string;
  weight: number;
}

export interface SemanticNode {
  id: string;
  label: string;
  kind: 'term' | 'hashtag';
  cluster: string;
  frequency: number;
  avg_er: number;
  trend_delta: number;
}

export interface SemanticGraphData {
  nodes: SemanticNode[];
  edges: SemanticEdge[];
  last_indexed_at: string;
}

export interface RankedAccount extends AccountRecord {
  rank: number;
  latest_er: number;
  prev_er: number;
  er_delta_pts: number;
  er_delta_pct: number;
  latest_ppi: number;
  prev_ppi: number;
  ppi_delta_pts: number;
  total_posts: number;
  total_likes: number;
  total_comments: number;
  estimated_reach: number;
  weekly_series: Array<{
    week_label: string;
    week_index: number;
    actual_er: number;
    anterior_er: number;
    actual_ppi: number;
    anterior_ppi: number;
    actual_interactions: number;
    anterior_interactions: number;
    actual_likes: number;
    anterior_likes: number;
    actual_reach: number;
    anterior_reach: number;
    actual_followers: number;
    anterior_followers: number;
  }>;
  dominant_format: PostFormat;
  format_breakdown: Array<{
    format: PostFormat;
    count: number;
    avg_er: number;
    avg_likes: number;
    avg_comments: number;
  }>;
}

export interface FormatEfficiencySummary {
  format: PostFormat;
  total_posts: number;
  share_percent: number;
  avg_er: number;
  avg_ppi: number;
  avg_likes: number;
  avg_comments: number;
  top_post: PostRecord | null;
}

export interface SyncRunRecord {
  id: number;
  channel: SourceChannel;
  status: 'success' | 'warning' | 'error';
  records_processed: number;
  details: string;
  created_at: string;
}

export interface AuditLogRecord {
  id: number;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  ip_address: string;
  created_at: string;
}

export interface DeepListeningMetrics {
  volumen_real: number;
  velocidad_viral_uh: number;
  impacto_potencial: number;
  relevancia_est: number;
  polaridad_positiva_pct: number;
  tema_critico: string;
  media_origins: Array<{
    channel: MediaOriginType;
    count: number;
    avg_er: number;
    share_pct: number;
  }>;
  viral_curve: Array<{
    slot: string;
    impact_score: number;
    velocity_score: number;
  }>;
}

export interface AlertRuleRecord {
  id: number;
  account_id: number;
  handle: string;
  account_name: string;
  metric: AlertMetric;
  condition: AlertCondition;
  threshold: number;
  is_active: boolean;
  last_triggered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AlertEventRecord {
  id: number;
  rule_id: number;
  account_id: number;
  handle: string;
  account_name: string;
  metric: AlertMetric;
  condition: AlertCondition;
  threshold: number;
  observed_value: number;
  message: string;
  acknowledged: boolean;
  created_at: string;
}

export interface ApiErrorLogRecord {
  id: number;
  channel: SourceChannel | 'system';
  endpoint: string;
  http_status: number;
  error_code: string;
  message: string;
  response_body: string;
  context_info: string;
  created_at: string;
}

export interface Last24hSummary {
  window_start: string;
  window_end: string;
  posts_count: number;
  total_interactions: number;
  likes: number;
  comments: number;
  avg_er: number;
  active_accounts_count: number;
  top_post: {
    handle: string;
    format: PostFormat;
    er_percent: number;
    interactions: number;
    published_at: string;
  } | null;
  prev_24h_posts_count: number;
  prev_24h_interactions: number;
  prev_24h_avg_er: number;
}

export interface DashboardPayload {
  storage_engine: 'supabase' | 'sqlite_local';
  period: {
    from: string | null;
    to: string | null;
    min_date: string | null;
    max_date: string | null;
    is_filtered: boolean;
  };
  accounts: RankedAccount[];
  global_kpis: {
    total_accounts: number;
    total_posts: number;
    avg_er: number;
    avg_ppi: number;
    total_mentions_indexed: number;
    er_change_pts: number;
    ppi_change_pts: number;
    total_likes: number;
    total_comments: number;
    total_interactions: number;
    estimated_reach: number;
    total_followers: number;
  };
  last_24h_summary: Last24hSummary;
  deep_listening: DeepListeningMetrics;
  format_efficiency: FormatEfficiencySummary[];
  sync_status: {
    fanpage_karma_configured: boolean;
    webhook_configured: boolean;
    supabase_configured: boolean;
    gemini_configured: boolean;
    free_sync_enabled: boolean;
    last_free_sync_at: string | null;
    karma_interval_minutes: number;
    last_karma_sync_at: string | null;
    recent_runs: SyncRunRecord[];
  };
  semantic_graph: SemanticGraphData;
  terms: TermMatchSummary[];
  posts: PostRecord[];
  alert_rules: AlertRuleRecord[];
  alert_events: AlertEventRecord[];
}

export interface KarmaConnectionTestResult {
  ok: boolean;
  key_present: boolean;
  token_valid: boolean;
  profile_valid: boolean;
  http_status: number;
  latency_ms: number;
  network: string;
  profile_id: string;
  endpoint: string;
  message: string;
  raw_excerpt: string;
  checked_at: string;
}

export interface KarmaRuntimeStatus {
  key_present: boolean;
  profile_ids_env_present: boolean;
  in_progress: boolean;
  started_at: string | null;
  finished_at: string | null;
  last_karma_sync_at: string | null;
  interval_minutes: number;
  default_test_profile: string;
  default_test_network: string;
  last_http_status: number | null;
  last_message: string | null;
  last_records_processed: number;
  last_test: KarmaConnectionTestResult | null;
  recent_runs: SyncRunRecord[];
}
