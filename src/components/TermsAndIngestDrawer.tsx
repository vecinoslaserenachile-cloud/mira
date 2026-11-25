import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe,
  KeyRound,
  Lock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Webhook,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AccountRecord,
  AlertCondition,
  AlertMetric,
  ApiErrorLogRecord,
  AuditLogRecord,
  DashboardPayload,
  KarmaConnectionTestResult,
  KarmaRuntimeStatus,
  TermMatchSummary,
  TermType,
} from '../types/intel.ts';
import { apiUrl, getNetworkBadgeStyle, NETWORK_OPTIONS } from '../utils/api.ts';
import { IndicatorTooltip } from './IndicatorTooltip.tsx';

export type ConsoleTabId = 'terms' | 'accounts' | 'ingest' | 'alerts' | 'deploy' | 'audit' | 'errors';

interface TermsAndIngestDrawerProps {
  open: boolean;
  initialTab?: ConsoleTabId;
  onClose: () => void;
  payload: DashboardPayload;
  authToken: string | null;
  authRole: string | null;
  onAuthSuccess: (token: string, role: string) => void;
  onLogout: () => void;
  onRefreshDashboard: () => Promise<void>;
  activePeriod?: string;
}

const CLUSTERS = [
  'Seguridad Ciudadana',
  'Hídrico y Aguas',
  'DIDECO (Desarrollo Comunitario)',
  'DOM (Obras Municipales)',
  'DISERCO (Tránsito y Servicios)',
  'Territorio y Borde Costero',
  'SECPLAN (Planificación y SIG)',
  'DAF y Control Interno',
  'Alcaldía y Concejo Municipal',
  'Salud y Urgencias',
  'Turismo y Patrimonio',
  'Modernización y TIC',
  'Contingencia y Economía',
];

const CATEGORY_PRESETS = [
  'Medio Informativo',
  'Comunidad / Viral',
  'Institucional / Alcaldía',
  'Institucional / Municipalidad',
  'Institucional / Autoridad',
  'Institucional / Turismo',
  'Prensa Digital',
  'Radio Regional',
  'Televisión',
  'Portal Web',
];

export function TermsAndIngestDrawer({
  open,
  initialTab = 'terms',
  onClose,
  payload,
  authToken,
  authRole,
  onAuthSuccess,
  onLogout,
  onRefreshDashboard,
  activePeriod,
}: TermsAndIngestDrawerProps) {
  const [activeTab, setActiveTab] = useState<ConsoleTabId>(initialTab);
  const [authStatus, setAuthStatus] = useState<{ env_configured: boolean; needs_initial_claim: boolean } | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Terms CRUD state
  const [termInput, setTermInput] = useState('');
  const [termType, setTermType] = useState<TermType>('keyword');
  const [clusterInput, setClusterInput] = useState('Seguridad Ciudadana');
  const [termClusterFilter, setTermClusterFilter] = useState('Todas');
  const [aliasesInput, setAliasesInput] = useState('');
  const [editingTermId, setEditingTermId] = useState<number | null>(null);
  const [selectedTermDetail, setSelectedTermDetail] = useState<TermMatchSummary | null>(payload.terms[0] ?? null);
  const [termBusy, setTermBusy] = useState(false);
  const [termFeedback, setTermFeedback] = useState('');

  // Multi-platform Accounts CRUD state
  const [editingAccountId, setEditingAccountId] = useState<number | null>(null);
  const [accHandle, setAccHandle] = useState('');
  const [accName, setAccName] = useState('');
  const [accNetwork, setAccNetwork] = useState<string>('Instagram');
  const [accCategory, setAccCategory] = useState('Institucional');
  const [accFollowers, setAccFollowers] = useState('15000');
  const [accFeedUrl, setAccFeedUrl] = useState('');
  const [accInitialEr, setAccInitialEr] = useState('');
  const [accNetworkFilter, setAccNetworkFilter] = useState<string>('Todas');
  const [accBusy, setAccBusy] = useState(false);
  const [accFeedback, setAccFeedback] = useState('');

  // Ingest state
  const [karmaInterval, setKarmaInterval] = useState(payload.sync_status.karma_interval_minutes || 60);
  const [customFeedUrl, setCustomFeedUrl] = useState('');
  const [autoGoogleNews, setAutoGoogleNews] = useState(true);
  const [freeScheduleEnabled, setFreeScheduleEnabled] = useState(payload.sync_status.free_sync_enabled);
  const [pasteMode, setPasteMode] = useState<'file' | 'paste'>('paste');
  const [pastedText, setPastedText] = useState('');
  const [ingestFeedback, setIngestFeedback] = useState('');
  const [ingestBusy, setIngestBusy] = useState(false);
  const [csvPreview, setCsvPreview] = useState<{
    detected_columns: string[];
    row_count: number;
    validation_errors: string[];
    normalized: Record<string, unknown>;
    preview_rows: Array<Record<string, unknown>>;
  } | null>(null);

  // Deploy copy state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Audit logs
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  // API Error logs & Fanpage Karma credential/sync diagnostics
  const [errorLogs, setErrorLogs] = useState<ApiErrorLogRecord[]>([]);
  const [errorLoading, setErrorLoading] = useState(false);
  const [karmaDiag, setKarmaDiag] = useState<{
    fanpage_karma_key_present: boolean;
    fanpage_karma_profiles_present: boolean;
    webhook_secret_present: boolean;
  } | null>(null);
  const [karmaTestProfile, setKarmaTestProfile] = useState('5978667527192576');
  const [karmaTestNetwork, setKarmaTestNetwork] = useState('facebook');
  const [karmaStatus, setKarmaStatus] = useState<KarmaRuntimeStatus | null>(null);
  const [karmaTestResult, setKarmaTestResult] = useState<KarmaConnectionTestResult | null>(null);
  const [karmaTesting, setKarmaTesting] = useState(false);
  const [karmaSavingSettings, setKarmaSavingSettings] = useState(false);
  const [karmaSettingsLoaded, setKarmaSettingsLoaded] = useState(false);

  // Alert rules state
  const [alertAccountId, setAlertAccountId] = useState<number>(payload.accounts[0]?.id ?? 0);
  const [alertMetric, setAlertMetric] = useState<AlertMetric>('ER');
  const [alertCondition, setAlertCondition] = useState<AlertCondition>('gte');
  const [alertThreshold, setAlertThreshold] = useState<string>('4.50');
  const [alertBusy, setAlertBusy] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState('');

  useEffect(() => {
    if (!alertAccountId && payload.accounts[0]) {
      setAlertAccountId(payload.accounts[0].id);
    }
  }, [payload.accounts, alertAccountId]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    fetch(apiUrl('/api/auth/status'))
      .then((r) => r.json())
      .then((d) => setAuthStatus({ env_configured: Boolean(d.env_configured), needs_initial_claim: Boolean(d.needs_initial_claim) }))
      .catch(() => {});
  }, [open]);

  const fetchErrorLogs = useCallback(async () => {
    if (!authToken) return;
    setErrorLoading(true);
    try {
      const resp = await fetch(apiUrl('/api/error-logs'), {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const d = await resp.json();
      setErrorLogs(Array.isArray(d.logs) ? d.logs : []);
      if (d.diagnostics) setKarmaDiag(d.diagnostics);
    } catch {
      // ignore transient network failure
    } finally {
      setErrorLoading(false);
    }
  }, [authToken]);

  const fetchKarmaStatus = useCallback(async () => {
    if (!authToken) return;
    try {
      const resp = await fetch(apiUrl('/api/monitoring/karma-status'), {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!resp.ok) return;
      const d = (await resp.json()) as KarmaRuntimeStatus;
      setKarmaStatus(d);
      if (d.last_test) {
        setKarmaTestResult((prev) => prev ?? d.last_test);
      }
      if (!karmaSettingsLoaded) {
        if (d.interval_minutes) setKarmaInterval(d.interval_minutes);
        if (d.default_test_profile) setKarmaTestProfile(d.default_test_profile);
        if (d.default_test_network) setKarmaTestNetwork(d.default_test_network);
        setKarmaSettingsLoaded(true);
      }
    } catch {
      // ignore transient network failure
    }
  }, [authToken, karmaSettingsLoaded]);

  useEffect(() => {
    if (open && activeTab === 'audit' && authToken) {
      setAuditLoading(true);
      fetch(apiUrl('/api/audit-logs'), { headers: { Authorization: `Bearer ${authToken}` } })
        .then((r) => r.json())
        .then((d) => setAuditLogs(Array.isArray(d.logs) ? d.logs : []))
        .catch(() => {})
        .finally(() => setAuditLoading(false));
    }
  }, [open, activeTab, authToken]);

  useEffect(() => {
    if (open && authToken && (activeTab === 'errors' || activeTab === 'ingest')) {
      void fetchErrorLogs();
    }
  }, [open, activeTab, authToken, fetchErrorLogs]);

  useEffect(() => {
    if (!open || !authToken || activeTab !== 'ingest') return;
    void fetchKarmaStatus();
    const pollMs = karmaStatus?.in_progress || ingestBusy || karmaTesting ? 2000 : 5000;
    const timer = window.setInterval(() => {
      void fetchKarmaStatus();
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [open, activeTab, authToken, fetchKarmaStatus, karmaStatus?.in_progress, ingestBusy, karmaTesting]);

  useEffect(() => {
    if (selectedTermDetail) {
      const updated = payload.terms.find((t) => t.term_id === selectedTermDetail.term_id);
      if (updated && updated !== selectedTermDetail) {
        setSelectedTermDetail(updated);
      }
    } else if (payload.terms[0]) {
      setSelectedTermDetail(payload.terms[0]);
    }
  }, [payload.terms, selectedTermDetail]);

  if (!open) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const endpoint = authStatus?.needs_initial_claim ? apiUrl('/api/auth/claim') : apiUrl('/api/auth/login');
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || 'Error de autenticación');
      } else {
        setPasscodeInput('');
        onAuthSuccess(data.token, data.role || 'Analista Principal');
        setAuthStatus((prev) => (prev ? { ...prev, needs_initial_claim: false } : prev));
      }
    } catch {
      setAuthError('Error de conexión con el servidor.');
    } finally {
      setAuthLoading(false);
    }
  };

  const resetAccountForm = () => {
    setEditingAccountId(null);
    setAccHandle('');
    setAccName('');
    setAccNetwork('Instagram');
    setAccCategory('Institucional');
    setAccFollowers('15000');
    setAccFeedUrl('');
    setAccInitialEr('');
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken || !accHandle.trim()) return;
    setAccBusy(true);
    setAccFeedback('');
    try {
      const url = editingAccountId ? apiUrl(`/api/accounts/${editingAccountId}`) : apiUrl('/api/accounts');
      const method = editingAccountId ? 'PATCH' : 'POST';
      const resp = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          handle: accHandle.trim(),
          name: accName.trim() || accHandle.trim(),
          network: accNetwork,
          category: accCategory.trim() || 'Institucional',
          followers: Number(accFollowers) || 0,
          feed_url: accFeedUrl.trim(),
          initial_er: !editingAccountId && accInitialEr ? Number(accInitialEr) : undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAccFeedback(data.error || 'No se pudo guardar la cuenta.');
      } else {
        setAccFeedback(
          editingAccountId
            ? `Cuenta ${data.account?.handle ?? ''} (${data.account?.network ?? accNetwork}) actualizada.`
            : `Cuenta ${data.account?.handle ?? ''} agregada a ${data.account?.network ?? accNetwork}.`
        );
        resetAccountForm();
        await onRefreshDashboard();
      }
    } catch {
      setAccFeedback('Error de red al guardar la cuenta.');
    } finally {
      setAccBusy(false);
    }
  };

  const handleToggleAccount = async (acc: AccountRecord) => {
    if (!authToken) return;
    setAccBusy(true);
    try {
      await fetch(apiUrl(`/api/accounts/${acc.id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ active: !acc.active }),
      });
      await onRefreshDashboard();
    } finally {
      setAccBusy(false);
    }
  };

  const handleDeleteAccount = async (id: number) => {
    if (!authToken) return;
    setAccBusy(true);
    setAccFeedback('');
    try {
      const resp = await fetch(apiUrl(`/api/accounts/${id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (resp.ok) {
        if (editingAccountId === id) resetAccountForm();
        setAccFeedback('Cuenta eliminada del monitoreo.');
        await onRefreshDashboard();
      }
    } finally {
      setAccBusy(false);
    }
  };

  const handleSaveTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken || !termInput.trim()) return;
    setTermBusy(true);
    setTermFeedback('');
    try {
      const url = editingTermId ? apiUrl(`/api/terms/${editingTermId}`) : apiUrl('/api/terms');
      const method = editingTermId ? 'PATCH' : 'POST';
      const resp = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          term: termInput.trim(),
          term_type: termType,
          cluster: clusterInput.trim() || 'General',
          aliases: aliasesInput,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setTermFeedback(data.error || 'No se pudo guardar el término.');
      } else {
        setTermInput('');
        setAliasesInput('');
        setEditingTermId(null);
        setTermFeedback(
          `Catálogo actualizado e indexado: ${data.reindex?.matches_found ?? 0} coincidencias registradas.`
        );
        await onRefreshDashboard();
      }
    } catch {
      setTermFeedback('Error de red al guardar el término.');
    } finally {
      setTermBusy(false);
    }
  };

  const handleToggleTerm = async (t: TermMatchSummary) => {
    if (!authToken) return;
    setTermBusy(true);
    try {
      await fetch(apiUrl(`/api/terms/${t.term_id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ is_active: !t.is_active }),
      });
      await onRefreshDashboard();
    } finally {
      setTermBusy(false);
    }
  };

  const handleDeleteTerm = async (id: number) => {
    if (!authToken) return;
    setTermBusy(true);
    try {
      await fetch(apiUrl(`/api/terms/${id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      await onRefreshDashboard();
    } finally {
      setTermBusy(false);
    }
  };

  const handleReindexNow = async () => {
    if (!authToken) return;
    setTermBusy(true);
    setTermFeedback('');
    try {
      const resp = await fetch(apiUrl('/api/terms/reindex'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await resp.json();
      setTermFeedback(`Re-indexación completa: ${data.terms_indexed} términos activos y ${data.matches_found} hallazgos.`);
      await onRefreshDashboard();
    } finally {
      setTermBusy(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!authToken) return;
    setIngestBusy(true);
    setIngestFeedback('');
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const content_base64 = btoa(binary);
      const resp = await fetch(apiUrl('/api/monitoring/import-preview'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ filename: file.name, content_base64 }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setIngestFeedback(data.error || 'Error validando archivo.');
      } else {
        setCsvPreview(data);
      }
    } catch {
      setIngestFeedback('No se pudo leer el archivo seleccionado.');
    } finally {
      setIngestBusy(false);
    }
  };

  const handlePastedTablePreview = async () => {
    if (!authToken || !pastedText.trim()) return;
    setIngestBusy(true);
    setIngestFeedback('');
    try {
      const resp = await fetch(apiUrl('/api/monitoring/import-preview'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ pasted_text: pastedText }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setIngestFeedback(data.error || 'No se pudo interpretar el texto pegado.');
      } else {
        setCsvPreview(data);
      }
    } catch {
      setIngestFeedback('Error de conexión validando la tabla pegada.');
    } finally {
      setIngestBusy(false);
    }
  };

  const handleCommitCsv = async () => {
    if (!authToken || !csvPreview) return;
    setIngestBusy(true);
    try {
      const resp = await fetch(apiUrl('/api/monitoring/import-commit'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ normalized: csvPreview.normalized }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setIngestFeedback(data.error || 'Error guardando importación.');
      } else {
        setIngestFeedback(
          `Importación confirmada: ${data.posts_processed} publicaciones y ${data.snapshots_processed} cortes indexados.`
        );
        setCsvPreview(null);
        await onRefreshDashboard();
      }
    } finally {
      setIngestBusy(false);
    }
  };

  const handleDownloadCsvTemplate = () => {
    const csv = [
      'handle,name,published_at,format,caption,hashtags,likes,comments,er_percent,sentiment',
      '@miradiols,Mi Radio,2026-11-22,Reel,"Balance de seguridad ciudadana y fiscalizaciones en el casco histórico y #avdelmar junto a equipos municipales.","#LaSerenaSegura #avdelmar",2840,260,0.74,Positivo',
      '@muni_laserena,I. Municipalidad La Serena,2026-11-22,Carrusel,"Plan de alumbrado público LED, recuperación de espacios públicos y atención DIDECO en #lascompañías.","#lascompañías #LaSerenaSegura",1320,115,0.58,Positivo',
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla_fanpage_karma_mira.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleTestWebhook = async () => {
    if (!authToken) return;
    setIngestBusy(true);
    setIngestFeedback('');
    try {
      const resp = await fetch(apiUrl('/api/monitoring/ingest'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          posts: [
            {
              post_id: `wh_${Date.now()}`,
              handle: '@miradiols',
              published_at: new Date().toISOString().slice(0, 10),
              format: 'Reel',
              caption:
                'Corte automático vía webhook: actualización regional sobre crisis hídrica, Embalse La Paloma y seguridad ciudadana en #avdelmar.',
              hashtags: ['#lapaloma', '#avdelmar'],
              likes: 3120,
              comments: 295,
              er_percent: 0.81,
              sentiment: 'Neutral',
            },
          ],
        }),
      });
      const data = await resp.json();
      if (resp.ok) {
        setIngestFeedback(
          `Webhook procesado: ${data.posts_processed} publicación indexada (${data.reindex?.matches_found ?? 0} coincidencias totales).`
        );
        await onRefreshDashboard();
      } else {
        setIngestFeedback(data.error || 'Error en webhook.');
      }
    } finally {
      setIngestBusy(false);
    }
  };

  const handleKarmaSync = async (overrideProfileId?: string, overrideNetwork?: string) => {
    if (!authToken) return;
    setIngestBusy(true);
    setIngestFeedback('');
    try {
      const resp = await fetch(apiUrl('/api/monitoring/sync-karma'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          interval_minutes: karmaInterval,
          profile_id: overrideProfileId?.trim() || undefined,
          network: overrideNetwork?.trim() || undefined,
          period: activePeriod || undefined,
        }),
      });
      const data = await resp.json();
      setIngestFeedback(data.message || 'Sincronización finalizada.');
      await Promise.all([onRefreshDashboard(), fetchErrorLogs(), fetchKarmaStatus()]);
    } finally {
      setIngestBusy(false);
    }
  };

  const handleTestKarmaConnection = async () => {
    if (!authToken) return;
    setKarmaTesting(true);
    setIngestFeedback('');
    try {
      const resp = await fetch(apiUrl('/api/monitoring/test-karma-connection'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          profile_id: karmaTestProfile.trim() || undefined,
          network: karmaTestNetwork,
          period: activePeriod || undefined,
        }),
      });
      const data = (await resp.json()) as KarmaConnectionTestResult & { error?: string };
      if (!resp.ok && data.error) {
        setIngestFeedback(data.error);
      } else {
        setKarmaTestResult(data);
        setIngestFeedback(data.message);
      }
      await Promise.all([fetchKarmaStatus(), fetchErrorLogs()]);
    } catch {
      setIngestFeedback('No se pudo completar el test de conexión con el servidor.');
    } finally {
      setKarmaTesting(false);
    }
  };

  const handleSaveKarmaSettings = async () => {
    if (!authToken) return;
    setKarmaSavingSettings(true);
    setIngestFeedback('');
    try {
      const resp = await fetch(apiUrl('/api/monitoring/karma-settings'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          interval_minutes: Math.max(5, Math.min(1440, Math.round(karmaInterval || 60))),
          default_test_profile: karmaTestProfile.trim(),
          default_test_network: karmaTestNetwork,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setIngestFeedback(data.error || 'No se pudo guardar la configuración.');
      } else {
        if (data.status) setKarmaStatus(data.status as KarmaRuntimeStatus);
        setIngestFeedback('Parámetros operativos y frecuencia de sincronización guardados.');
        await onRefreshDashboard();
      }
    } catch {
      setIngestFeedback('Error de red guardando la configuración.');
    } finally {
      setKarmaSavingSettings(false);
    }
  };

  const handleClearErrorLogs = async () => {
    if (!authToken) return;
    setErrorLoading(true);
    try {
      await fetch(apiUrl('/api/error-logs'), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      await fetchErrorLogs();
    } finally {
      setErrorLoading(false);
    }
  };

  const handleFreeFeedSync = async () => {
    if (!authToken) return;
    setIngestBusy(true);
    setIngestFeedback('');
    try {
      const resp = await fetch(apiUrl('/api/monitoring/sync-free'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          custom_feed_url: customFeedUrl.trim() || undefined,
          auto_google_news: autoGoogleNews,
          enable_schedule: freeScheduleEnabled,
          interval_minutes: 60,
        }),
      });
      const data = await resp.json();
      setIngestFeedback(data.message || data.error || 'Consulta de fuentes gratuitas completada.');
      await Promise.all([onRefreshDashboard(), fetchErrorLogs()]);
    } catch {
      setIngestFeedback('Error conectando con las fuentes abiertas.');
    } finally {
      setIngestBusy(false);
    }
  };

  const handleCreateAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken || !alertAccountId) return;
    const numThreshold = Number(alertThreshold);
    if (!Number.isFinite(numThreshold) || numThreshold < 0) {
      setAlertFeedback('Ingresa un umbral numérico válido.');
      return;
    }
    setAlertBusy(true);
    setAlertFeedback('');
    try {
      const resp = await fetch(apiUrl('/api/alerts'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          account_id: alertAccountId,
          metric: alertMetric,
          condition: alertCondition,
          threshold: numThreshold,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAlertFeedback(data.error || 'No se pudo crear la alerta.');
      } else {
        const triggeredCount = Array.isArray(data.triggered_events) ? data.triggered_events.length : 0;
        setAlertFeedback(
          triggeredCount > 0
            ? `Alerta creada y activada: ${triggeredCount} notificación crítica generada de inmediato.`
            : 'Regla de alerta creada y monitoreando de forma continua.'
        );
        await onRefreshDashboard();
      }
    } catch {
      setAlertFeedback('Error de red al guardar la alerta.');
    } finally {
      setAlertBusy(false);
    }
  };

  const handleToggleAlertRule = async (id: number, currentActive: boolean) => {
    if (!authToken) return;
    setAlertBusy(true);
    try {
      await fetch(apiUrl(`/api/alerts/${id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ is_active: !currentActive }),
      });
      await onRefreshDashboard();
    } finally {
      setAlertBusy(false);
    }
  };

  const handleDeleteAlertRule = async (id: number) => {
    if (!authToken) return;
    setAlertBusy(true);
    try {
      await fetch(apiUrl(`/api/alerts/${id}`), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      await onRefreshDashboard();
    } finally {
      setAlertBusy(false);
    }
  };

  const handleEvaluateAlerts = async () => {
    if (!authToken) return;
    setAlertBusy(true);
    setAlertFeedback('');
    try {
      const resp = await fetch(apiUrl('/api/alerts/evaluate'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await resp.json();
      const count = Array.isArray(data.triggered_events) ? data.triggered_events.length : 0;
      setAlertFeedback(
        count > 0
          ? `Evaluación ejecutada: ${count} nueva(s) alerta(s) crítica(s) detectada(s).`
          : `Evaluación completada sobre ${data.rules_evaluated ?? 0} reglas activas: sin nuevos cruces de umbral.`
      );
      await onRefreshDashboard();
    } finally {
      setAlertBusy(false);
    }
  };

  const handleAckEvent = async (eventId: number) => {
    if (!authToken) return;
    setAlertBusy(true);
    try {
      await fetch(apiUrl(`/api/alerts/events/${eventId}/ack`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      await onRefreshDashboard();
    } finally {
      setAlertBusy(false);
    }
  };

  const handleAckAllEvents = async () => {
    if (!authToken) return;
    setAlertBusy(true);
    try {
      await fetch(apiUrl('/api/alerts/events/ack-all'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      await onRefreshDashboard();
    } finally {
      setAlertBusy(false);
    }
  };

  const copySnippet = (key: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const unackedAlerts = payload.alert_events.filter((ev) => !ev.acknowledged);
  const filteredAccounts = payload.accounts.filter(
    (a) => accNetworkFilter === 'Todas' || a.network === accNetworkFilter
  );
  const availableClusters = Array.from(new Set([...CLUSTERS, ...payload.terms.map((t) => t.cluster)]));

  const cloudflareWorkerSnippet = `export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/mira" || url.pathname.startsWith("/mira/")) {
      const targetOrigin = env.MIRA_ORIGIN || "https://tu-servidor-proyecto4.com";
      const targetUrl = new URL(url.pathname + url.search, targetOrigin);
      const headers = new Headers(request.headers);
      headers.set("X-Forwarded-Host", url.host);
      headers.set("X-Forwarded-Prefix", "/mira");
      return fetch(new Request(targetUrl.toString(), {
        method: request.method,
        headers,
        body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
        redirect: "manual",
      }));
    }
    return fetch(request);
  },
};`;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-6xl max-h-[90vh] flex flex-col rounded-xl bg-[#0D162B] border border-slate-700/90 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-slate-800 bg-[#070D1B]">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-cyan-300 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-white">Consola Operativa, Ingesta y Auditoría</h2>
              <p className="text-xs text-slate-400">
                Motor activo: {payload.storage_engine === 'supabase' ? 'Supabase PostgreSQL' : 'Base Persistente Local (SQLite)'} ·{' '}
                {authToken ? `Sesión verificada (${authRole})` : 'Acceso restringido'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {authToken && (
              <button
                type="button"
                onClick={onLogout}
                className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                Cerrar Sesión
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar consola"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="flex flex-wrap items-center gap-2 px-6 py-2.5 border-b border-slate-800 bg-[#0A1224]">
          <button
            type="button"
            onClick={() => setActiveTab('terms')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'terms' ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40' : 'text-slate-400 hover:text-white'
            }`}
          >
            Consola de Términos ({payload.terms.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('accounts')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'accounts' ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Cuentas y Redes ({payload.accounts.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ingest')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'ingest' ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40' : 'text-slate-400 hover:text-white'
            }`}
          >
            Ingesta
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('alerts')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'alerts'
                ? 'bg-amber-400/15 text-amber-300 border border-amber-400/40'
                : unackedAlerts.length > 0
                  ? 'text-amber-300 hover:text-white'
                  : 'text-slate-400 hover:text-white'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            Alertas ({unackedAlerts.length > 0 ? `${unackedAlerts.length} activas` : payload.alert_rules.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('deploy')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'deploy' ? 'bg-emerald-400/15 text-emerald-300 border border-emerald-400/40' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            farito.cl/mira
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'audit' ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40' : 'text-slate-400 hover:text-white'
            }`}
          >
            Bitácora
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('errors')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'errors'
                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/40'
                : errorLogs.length > 0
                  ? 'text-rose-300 hover:text-white'
                  : 'text-slate-400 hover:text-white'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Log de Errores{errorLogs.length > 0 ? ` (${errorLogs.length})` : ''}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {!authToken ? (
            <div className="max-w-md mx-auto my-8 rounded-xl bg-[#070D1B] border border-slate-800 p-6">
              {authStatus === null ? (
                <div className="py-6 text-center text-xs text-slate-400">Verificando estado de acceso...</div>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 mb-3">
                    <Lock className="w-5 h-5 text-cyan-300" />
                    <h3 className="text-base font-semibold text-white">
                      {authStatus.needs_initial_claim
                        ? 'Primer Uso · Crea tu Clave de Acceso'
                        : 'Acceso Protegido de Analista'}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed mb-4">
                    {authStatus.needs_initial_claim
                      ? 'No hay una clave previa: escribe la contraseña que tú elijas (mínimo 6 caracteres) para activar tu consola e ingresar de inmediato.'
                      : 'Ingresa la clave que creaste anteriormente (o la clave definida en ADMIN_ACCESS_PASSCODE) para administrar términos, fuentes gratuitas y bitácora.'}
                  </p>

                  <form onSubmit={handleAuthSubmit} className="space-y-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        {authStatus.needs_initial_claim ? 'Elige tu nueva clave personal' : 'Clave de acceso'}
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                        <input
                          type={showPasscode ? 'text' : 'password'}
                          value={passcodeInput}
                          onChange={(e) => setPasscodeInput(e.target.value)}
                          placeholder="Escribe al menos 6 caracteres"
                          required
                          minLength={6}
                          className="w-full rounded-lg bg-[#0D162B] border border-slate-700 pl-9 pr-10 py-2 text-sm text-white focus:outline-none focus:border-cyan-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPasscode((v) => !v)}
                          aria-label={showPasscode ? 'Ocultar clave' : 'Mostrar clave'}
                          className="absolute right-2.5 top-2 p-0.5 text-slate-400 hover:text-white cursor-pointer"
                        >
                          {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    {authError && <p className="text-xs text-rose-400">{authError}</p>}
                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full py-2.5 rounded-lg bg-cyan-400 text-[#070D1B] text-xs font-bold hover:bg-cyan-300 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {authLoading
                        ? 'Verificando...'
                        : authStatus.needs_initial_claim
                          ? 'Crear Clave e Ingresar Ahora'
                          : 'Desbloquear Consola'}
                    </button>
                    {authStatus.needs_initial_claim && (
                      <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
                        Tu clave se guarda cifrada en el servidor. Si luego defines <span className="font-mono text-slate-300">ADMIN_ACCESS_PASSCODE</span> en Secrets, esa clave tendrá prioridad.
                      </p>
                    )}
                  </form>
                </>
              )}
            </div>
          ) : activeTab === 'terms' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Form + Terms Table */}
              <div className="lg:col-span-7 space-y-5">
                <form onSubmit={handleSaveTerm} className="rounded-xl bg-[#070D1B] border border-slate-800 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white">
                      {editingTermId ? 'Editar Término Monitoreado' : 'Agregar Palabra, Frase, Hashtag o Sinónimo'}
                    </h3>
                    <button
                      type="button"
                      onClick={handleReindexNow}
                      disabled={termBusy}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-medium hover:bg-emerald-500/25 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${termBusy ? 'animate-spin' : ''}`} />
                      Re-indexar Todo
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={termInput}
                      onChange={(e) => setTermInput(e.target.value)}
                      placeholder="Ej: seguridad hídrica o #AguaSostenible"
                      required
                      className="sm:col-span-2 rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                    <select
                      value={termType}
                      onChange={(e) => setTermType(e.target.value as TermType)}
                      className="rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                    >
                      <option value="keyword">Palabra clave</option>
                      <option value="exact_phrase">Frase exacta</option>
                      <option value="hashtag">#Hashtag</option>
                      <option value="synonym">Alias / Sinónimo</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <input
                        type="text"
                        list="cluster-presets"
                        value={clusterInput}
                        onChange={(e) => setClusterInput(e.target.value)}
                        placeholder="Clúster temático"
                        className="w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                      />
                      <datalist id="cluster-presets">
                        {availableClusters.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </div>
                    <input
                      type="text"
                      value={aliasesInput}
                      onChange={(e) => setAliasesInput(e.target.value)}
                      placeholder="Alias / sinónimos / variantes IG-FB-TikTok-Noticias (por coma)"
                      className="sm:col-span-2 rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs text-emerald-300">{termFeedback}</div>
                    <div className="flex items-center gap-2">
                      {editingTermId && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTermId(null);
                            setTermInput('');
                            setAliasesInput('');
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={termBusy}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-cyan-400 text-[#070D1B] text-xs font-bold hover:bg-cyan-300 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {editingTermId ? 'Guardar Cambios' : 'Agregar e Indexar'}
                      </button>
                    </div>
                  </div>
                </form>

                {/* Terms list */}
                <div className="rounded-xl bg-[#070D1B] border border-slate-800 overflow-hidden">
                  <div className="px-3 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-[#0A1224]">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Áreas y Términos Monitoreados ({payload.terms.filter((t) => termClusterFilter === 'Todas' || t.cluster === termClusterFilter).length})
                    </span>
                    <select
                      value={termClusterFilter}
                      onChange={(e) => setTermClusterFilter(e.target.value)}
                      className="rounded-lg bg-[#0D162B] border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-400"
                    >
                      <option value="Todas">Todas las áreas ({payload.terms.length})</option>
                      {availableClusters.map((c) => (
                        <option key={c} value={c}>
                          {c} ({payload.terms.filter((t) => t.cluster === c).length})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-2.5 px-3">Término y Alias</th>
                          <th className="py-2.5 px-3">Área de Monitoreo</th>
                          <th className="py-2.5 px-3 text-right">Menciones</th>
                          <th className="py-2.5 px-3 text-right">
                            <IndicatorTooltip metric="ER" label="ER%" align="right" />
                          </th>
                          <th className="py-2.5 px-3 text-right">Tendencia</th>
                          <th className="py-2.5 px-3 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payload.terms
                          .filter((t) => termClusterFilter === 'Todas' || t.cluster === termClusterFilter)
                          .map((t) => (
                          <tr
                            key={t.term_id}
                            onClick={() => setSelectedTermDetail(t)}
                            className={`border-b border-slate-800/60 cursor-pointer transition-colors ${
                              selectedTermDetail?.term_id === t.term_id ? 'bg-cyan-400/10' : 'hover:bg-slate-900/60'
                            } ${!t.is_active ? 'opacity-50' : ''}`}
                          >
                            <td className="py-2.5 px-3 font-medium text-white">
                              <div>{t.term}</div>
                              <div className="text-[10px] text-slate-400">
                                {t.term_type}
                                {t.aliases && t.aliases.length > 0 ? ` · ${t.aliases.slice(0, 3).join(', ')}` : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-slate-300">{t.cluster}</td>
                            <td className="py-2.5 px-3 text-right font-mono text-cyan-300 tabular-nums">{t.mention_count}</td>
                            <td className="py-2.5 px-3 text-right font-mono text-emerald-400 tabular-nums">{t.avg_er.toFixed(2)}%</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              <span className={t.trend_delta >= 0 ? 'text-emerald-400' : 'text-amber-400'}>
                                {t.trend_delta >= 0 ? '+' : ''}
                                {t.trend_delta}%
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  title={t.is_active ? 'Pausar término' : 'Activar término'}
                                  onClick={() => handleToggleTerm(t)}
                                  className="p-1.5 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
                                >
                                  {t.is_active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
                                </button>
                                <button
                                  type="button"
                                  title="Editar término y sinónimos"
                                  onClick={() => {
                                    setEditingTermId(t.term_id);
                                    setTermInput(t.term);
                                    setTermType(t.term_type);
                                    setClusterInput(t.cluster);
                                    setAliasesInput((t.aliases || []).join(', '));
                                  }}
                                  className="p-1.5 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Eliminar"
                                  onClick={() => handleDeleteTerm(t.term_id)}
                                  className="p-1.5 rounded hover:bg-slate-800 text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Right: Term Detail */}
              <div className="lg:col-span-5 rounded-xl bg-[#070D1B] border border-slate-800 p-4 space-y-4">
                {selectedTermDetail ? (
                  <>
                    <div>
                      <div className="text-xs text-slate-400">
                        {selectedTermDetail.cluster} · {selectedTermDetail.is_active ? 'Activo en indexación' : 'Pausado'}
                      </div>
                      <h4 className="text-lg font-bold text-white mt-0.5">{selectedTermDetail.term}</h4>
                      {selectedTermDetail.aliases && selectedTermDetail.aliases.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {selectedTermDetail.aliases.map((al) => (
                            <span
                              key={al}
                              className="px-2 py-0.5 rounded bg-[#0D162B] border border-slate-700 text-[11px] font-mono text-slate-300"
                            >
                              {al}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-lg bg-[#0D162B] border border-slate-800 p-2.5">
                        <div className="text-[10px] text-slate-400">Menciones</div>
                        <div className="text-base font-mono font-bold text-cyan-300 tabular-nums">{selectedTermDetail.mention_count}</div>
                      </div>
                      <div className="rounded-lg bg-[#0D162B] border border-slate-800 p-2.5">
                        <div className="text-[10px] text-slate-400">ER% Medio</div>
                        <div className="text-base font-mono font-bold text-emerald-400 tabular-nums">{selectedTermDetail.avg_er.toFixed(2)}%</div>
                      </div>
                      <div className="rounded-lg bg-[#0D162B] border border-slate-800 p-2.5">
                        <div className="text-[10px] text-slate-400">Tendencia</div>
                        <div className="text-base font-mono font-bold text-amber-300 tabular-nums">
                          {selectedTermDetail.trend_delta >= 0 ? '+' : ''}
                          {selectedTermDetail.trend_delta}%
                        </div>
                      </div>
                    </div>

                    <div>
                      <h5 className="text-xs font-semibold text-slate-200 mb-2">Actores que lideran la conversación</h5>
                      {selectedTermDetail.leading_actors.length === 0 ? (
                        <p className="text-xs text-slate-500">Sin menciones detectadas todavía.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {selectedTermDetail.leading_actors.map((la) => (
                            <div key={la.account_id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-800/70">
                              <div>
                                <div className="text-white font-medium">{la.name}</div>
                                <div className="text-[11px] font-mono text-slate-400">{la.handle}</div>
                              </div>
                              <div className="text-right font-mono tabular-nums">
                                <div className="text-cyan-300">{la.mentions} posts</div>
                                <div className="text-[11px] text-emerald-400">ER {la.avg_er.toFixed(2)}%</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h5 className="text-xs font-semibold text-slate-200 mb-2">Publicaciones asociadas</h5>
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {selectedTermDetail.recent_posts.map((rp) => (
                          <div key={rp.post_id} className="rounded-lg bg-[#0D162B] border border-slate-800 p-2.5 text-xs">
                            <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                              <span className="font-mono text-cyan-300">{rp.handle}</span>
                              <span className="font-mono">
                                {rp.format} · {rp.published_at} · ER {rp.er_percent.toFixed(2)}%
                              </span>
                            </div>
                            <p className="text-slate-300 leading-relaxed">{rp.caption}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-400">Selecciona un término de la tabla.</p>
                )}
              </div>
            </div>
          ) : activeTab === 'accounts' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Multi-network Add / Edit Account Form */}
              <div className="lg:col-span-5 space-y-4">
                <form onSubmit={handleSaveAccount} className="rounded-xl bg-[#070D1B] border border-slate-800 p-4 space-y-3.5">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      {editingAccountId ? 'Ajustar Cuenta Monitoreada' : 'Agregar Usuario o Medio Multiplataforma'}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Edita tus cuentas actuales de Instagram o suma perfiles de Facebook, TikTok, X (Twitter), YouTube, Noticias, Radio o TV.
                    </p>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-400 mb-1.5">Red o Canal Mediático</div>
                    <div className="flex flex-wrap gap-1.5">
                      {NETWORK_OPTIONS.map((net) => (
                        <button
                          key={net}
                          type="button"
                          onClick={() => setAccNetwork(net)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                            accNetwork === net
                              ? 'bg-cyan-400 text-[#070D1B] border-cyan-400 font-bold'
                              : 'bg-[#0D162B] text-slate-300 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          {net}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-[11px] text-slate-400">
                      Usuario / @handle o dominio
                      <input
                        type="text"
                        value={accHandle}
                        onChange={(e) => setAccHandle(e.target.value)}
                        placeholder={
                          accNetwork === 'Noticias / Prensa'
                            ? '@elmercurio_cl o elserenense.cl'
                            : accNetwork === 'YouTube'
                              ? '@canal_institucional'
                              : '@usuario_cuenta'
                        }
                        required
                        className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                      />
                    </label>

                    <label className="block text-[11px] text-slate-400">
                      Nombre Visible / Actor
                      <input
                        type="text"
                        value={accName}
                        onChange={(e) => setAccName(e.target.value)}
                        placeholder="Ej: Radio Regional Coquimbo"
                        required
                        className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="block text-[11px] text-slate-400">
                      Seguidores / Audiencia
                      <input
                        type="number"
                        min="0"
                        value={accFollowers}
                        onChange={(e) => setAccFollowers(e.target.value)}
                        className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                      />
                    </label>

                    <label className="block text-[11px] text-slate-400">
                      Categoría / Segmento
                      <input
                        type="text"
                        list="category-presets"
                        value={accCategory}
                        onChange={(e) => setAccCategory(e.target.value)}
                        placeholder="Medio Informativo / Institucional"
                        className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                      />
                      <datalist id="category-presets">
                        {CATEGORY_PRESETS.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </label>

                    {!editingAccountId && (
                      <label className="block text-[11px] text-slate-400">
                        ER% Inicial (opcional)
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="100"
                          value={accInitialEr}
                          onChange={(e) => setAccInitialEr(e.target.value)}
                          placeholder="Ej: 3.4"
                          className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                        />
                      </label>
                    )}
                  </div>

                  <label className="block text-[11px] text-slate-400">
                    URL RSS / Atom / Canal YouTube Público (opcional · ingesta $0 automática)
                    <input
                      type="url"
                      value={accFeedUrl}
                      onChange={(e) => setAccFeedUrl(e.target.value)}
                      placeholder="https://www.youtube.com/feeds/videos.xml?channel_id=... o https://medio.cl/feed/"
                      className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                    />
                  </label>

                  {accFeedback && <div className="text-xs text-cyan-300">{accFeedback}</div>}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    {editingAccountId && (
                      <button
                        type="button"
                        onClick={resetAccountForm}
                        className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={accBusy}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-400 text-[#070D1B] text-xs font-bold hover:bg-cyan-300 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {editingAccountId ? 'Guardar Cambios' : `Agregar Cuenta ${accNetwork}`}
                    </button>
                  </div>
                </form>
              </div>

              {/* Right: Monitored Accounts List across Instagram + Other Networks */}
              <div className="lg:col-span-7 rounded-xl bg-[#070D1B] border border-slate-800 overflow-hidden flex flex-col">
                <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-white">
                    Usuarios y Medios Monitoreados ({filteredAccounts.length})
                  </h4>
                  <select
                    value={accNetworkFilter}
                    onChange={(e) => setAccNetworkFilter(e.target.value)}
                    className="rounded-lg bg-[#0D162B] border border-slate-700 px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="Todas">Todas las redes ({payload.accounts.length})</option>
                    {Array.from(new Set([...NETWORK_OPTIONS, ...payload.accounts.map((a) => a.network)])).map((net) => (
                      <option key={net} value={net}>
                        {net} ({payload.accounts.filter((a) => a.network === net).length})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 bg-[#0A1224]">
                        <th className="py-2.5 px-3">Red</th>
                        <th className="py-2.5 px-3">Usuario / Actor</th>
                        <th className="py-2.5 px-3 text-right">Seguidores</th>
                        <th className="py-2.5 px-3 text-right">ER% / PPI</th>
                        <th className="py-2.5 px-3 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAccounts.map((acc) => (
                        <tr
                          key={acc.id}
                          className={`border-b border-slate-800/60 hover:bg-slate-900/50 ${
                            !acc.active ? 'opacity-50' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[10px] font-mono ${getNetworkBadgeStyle(
                                acc.network
                              )}`}
                            >
                              {acc.network}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-white">{acc.name}</div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {acc.handle} · {acc.category}
                              {acc.feed_url ? ' · RSS vinculado' : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-300 tabular-nums">
                            {acc.followers.toLocaleString('es-419')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="text-cyan-300">{acc.latest_er.toFixed(2)}%</div>
                            <div className="text-[10px] text-amber-300">PPI {acc.latest_ppi.toFixed(1)}</div>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="Editar usuario / red"
                                onClick={() => {
                                  setEditingAccountId(acc.id);
                                  setAccHandle(acc.handle);
                                  setAccName(acc.name);
                                  setAccNetwork(acc.network);
                                  setAccCategory(acc.category);
                                  setAccFollowers(String(acc.followers));
                                  setAccFeedUrl(acc.feed_url || '');
                                  setAccFeedback('');
                                }}
                                className="p-1.5 rounded hover:bg-slate-800 text-cyan-300 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title={acc.active ? 'Pausar monitoreo' : 'Reactivar monitoreo'}
                                onClick={() => handleToggleAccount(acc)}
                                className="p-1.5 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
                              >
                                {acc.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
                              </button>
                              <button
                                type="button"
                                title="Eliminar cuenta"
                                onClick={() => handleDeleteAccount(acc.id)}
                                className="p-1.5 rounded hover:bg-slate-800 text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : activeTab === 'ingest' ? (
            <div className="space-y-6">
              {ingestFeedback && (
                <div className="rounded-lg bg-cyan-400/10 border border-cyan-400/40 px-4 py-3 text-xs text-cyan-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{ingestFeedback}</span>
                </div>
              )}

              {/* Fanpage Karma Credentials, Connection Validator & Real-Time Sync Monitor */}
              <div className="rounded-xl bg-[#070D1B] border border-cyan-500/35 p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-cyan-300 text-sm font-semibold">
                      <KeyRound className="w-4 h-4" />
                      Configuración de Credenciales y Validación · Fanpage Karma API
                    </div>
                    <p className="text-xs text-slate-400 mt-1 max-w-2xl">
                      La clave API se gestiona de forma segura desde los <strong>Secrets del servidor</strong> (<span className="font-mono text-slate-300">FANPAGE_KARMA_API_KEY</span>) y se valida mediante el proxy seguro del backend sin exponerse en el navegador.
                    </p>
                  </div>

                  {/* Live Sync Status Pill */}
                  <div className="flex flex-wrap items-center gap-2">
                    {karmaStatus?.in_progress || ingestBusy ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400/15 border border-amber-400/45 text-amber-200 text-xs font-semibold">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        Sincronizando en curso...
                      </span>
                    ) : (karmaStatus?.key_present ?? payload.sync_status.fanpage_karma_configured) ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold">
                        <Activity className="w-3.5 h-3.5" />
                        Conectado · Programado cada {karmaStatus?.interval_minutes ?? karmaInterval} min
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-xs font-medium">
                        <Clock className="w-3.5 h-3.5" />
                        Modo sin API (Canales $0 activos)
                      </span>
                    )}
                  </div>
                </div>

                {/* Read-Only Secrets Presence Badges */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-lg bg-[#0D162B] border border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-mono text-slate-400">FANPAGE_KARMA_API_KEY</div>
                      <div className="text-xs text-slate-200 mt-0.5">Credencial protegida en Secrets del entorno</div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded border font-mono text-[11px] font-semibold whitespace-nowrap ${
                        (karmaStatus?.key_present ?? payload.sync_status.fanpage_karma_configured)
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                      }`}
                    >
                      {(karmaStatus?.key_present ?? payload.sync_status.fanpage_karma_configured)
                        ? 'CONFIGURADA EN SECRETS'
                        : 'NO DETECTADA'}
                    </span>
                  </div>

                  <div className="rounded-lg bg-[#0D162B] border border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-mono text-slate-400">FANPAGE_KARMA_PROFILE_IDS</div>
                      <div className="text-xs text-slate-200 mt-0.5">Origen de perfiles objetivo para monitoreo</div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded border font-mono text-[11px] font-semibold whitespace-nowrap ${
                        (karmaStatus?.profile_ids_env_present ?? karmaDiag?.fanpage_karma_profiles_present)
                          ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                          : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {(karmaStatus?.profile_ids_env_present ?? karmaDiag?.fanpage_karma_profiles_present)
                        ? 'DEFINIDOS EN SECRETS'
                        : 'AUTO DESDE CUENTAS BD'}
                    </span>
                  </div>
                </div>

                {/* Operational Test & Sync Controls */}
                <div className="rounded-lg bg-[#0D162B] border border-slate-800 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] text-slate-400 mb-1">Red Fanpage Karma</label>
                      <select
                        value={karmaTestNetwork}
                        onChange={(e) => setKarmaTestNetwork(e.target.value)}
                        className="w-full rounded-lg bg-[#070D1B] border border-slate-700 px-2.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                      >
                        <option value="instagram">instagram</option>
                        <option value="facebook">facebook</option>
                        <option value="youtube">youtube</option>
                        <option value="twitter">twitter</option>
                        <option value="tiktok">tiktok</option>
                        <option value="linkedin">linkedin</option>
                      </select>
                    </div>

                    <div className="sm:col-span-5">
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Perfil / ID de página de prueba (ej. miradiols o 5978667527192576)
                      </label>
                      <input
                        type="text"
                        value={karmaTestProfile}
                        onChange={(e) => setKarmaTestProfile(e.target.value)}
                        placeholder="miradiols o ID numérico de página"
                        className="w-full rounded-lg bg-[#070D1B] border border-slate-700 px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Intervalo de sincronización automática (minutos)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={1440}
                        value={karmaInterval}
                        onChange={(e) => setKarmaInterval(Number(e.target.value))}
                        className="w-full rounded-lg bg-[#070D1B] border border-slate-700 px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={karmaTesting || ingestBusy}
                      onClick={handleTestKarmaConnection}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-400 text-[#070D1B] text-xs font-bold hover:bg-cyan-300 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${karmaTesting ? 'animate-spin' : ''}`} />
                      {karmaTesting ? 'Validando conexión...' : 'Validar Clave API (Test de Conexión)'}
                    </button>

                    <button
                      type="button"
                      disabled={karmaSavingSettings || ingestBusy}
                      onClick={handleSaveKarmaSettings}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#070D1B] border border-slate-700 text-xs font-medium text-slate-200 hover:border-cyan-400 disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5 text-cyan-300" />
                      {karmaSavingSettings ? 'Guardando...' : 'Guardar Config'}
                    </button>

                    <button
                      type="button"
                      disabled={ingestBusy || karmaTesting}
                      onClick={() => handleKarmaSync()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-400/15 border border-emerald-400/45 text-emerald-200 text-xs font-semibold hover:bg-emerald-400/25 disabled:opacity-50 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Sincronizar Ahora
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('errors')}
                      className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs hover:bg-rose-500/20 cursor-pointer"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Ver Log de Errores{errorLogs.length > 0 ? ` (${errorLogs.length})` : ''}
                    </button>
                  </div>
                </div>

                {/* Connection Test Diagnostic Result */}
                {karmaTestResult && (
                  <div
                    className={`rounded-lg border p-3.5 space-y-2 text-xs ${
                      karmaTestResult.ok
                        ? 'bg-emerald-500/10 border-emerald-500/40'
                        : karmaTestResult.token_valid
                          ? 'bg-amber-500/10 border-amber-500/40'
                          : 'bg-rose-500/10 border-rose-500/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[11px] font-bold ${
                            karmaTestResult.token_valid
                              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                              : 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                          }`}
                        >
                          {karmaTestResult.token_valid ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <XCircle className="w-3 h-3" />
                          )}
                          Clave API: {karmaTestResult.token_valid ? 'VÁLIDA' : 'INVÁLIDA / AUSENTE'}
                        </span>

                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[11px] font-bold ${
                            karmaTestResult.profile_valid
                              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                              : 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                          }`}
                        >
                          Perfil ({karmaTestResult.network}/{karmaTestResult.profile_id}):{' '}
                          {karmaTestResult.profile_valid ? 'VÁLIDO' : 'NO VÁLIDO'}
                        </span>

                        <span className="px-2 py-0.5 rounded bg-[#070D1B] border border-slate-700 font-mono text-[11px] text-slate-200">
                          {karmaTestResult.http_status > 0 ? `HTTP ${karmaTestResult.http_status}` : 'SIN RESPUESTA'} ·{' '}
                          {karmaTestResult.latency_ms} ms
                        </span>
                      </div>

                      <span className="text-[11px] font-mono text-slate-400">
                        {new Date(karmaTestResult.checked_at).toLocaleString('es-419')}
                      </span>
                    </div>

                    <p className="text-slate-100 leading-relaxed">{karmaTestResult.message}</p>

                    <div className="text-[11px] font-mono text-slate-400 break-all">
                      Endpoint: <span className="text-slate-300">{karmaTestResult.endpoint}</span>
                    </div>

                    {karmaTestResult.raw_excerpt && (
                      <pre className="rounded-lg bg-[#070D1B] border border-slate-800 p-2.5 text-[11px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap break-all">
                        {karmaTestResult.raw_excerpt}
                      </pre>
                    )}
                  </div>
                )}

                {/* Real-Time Synchronization Monitor */}
                <div className="rounded-lg bg-[#0D162B] border border-slate-800 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-white">
                      <Activity className="w-4 h-4 text-cyan-300" />
                      Estado de la Sincronización en Tiempo Real
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      Actualización automática cada {karmaStatus?.in_progress || ingestBusy || karmaTesting ? '2 s' : '5 s'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-lg bg-[#070D1B] border border-slate-800/90 p-2.5">
                      <div className="text-[11px] text-slate-400">Última sincronización</div>
                      <div className="font-mono text-slate-200 mt-0.5">
                        {karmaStatus?.last_karma_sync_at || payload.sync_status.last_karma_sync_at
                          ? new Date(
                              (karmaStatus?.last_karma_sync_at || payload.sync_status.last_karma_sync_at) as string
                            ).toLocaleString('es-419')
                          : 'Sin ejecuciones completadas'}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#070D1B] border border-slate-800/90 p-2.5">
                      <div className="text-[11px] text-slate-400">Último código HTTP / Registros</div>
                      <div className="font-mono text-slate-200 mt-0.5">
                        {karmaStatus?.last_http_status
                          ? `HTTP ${karmaStatus.last_http_status} · ${karmaStatus.last_records_processed} registros`
                          : `${karmaStatus?.last_records_processed ?? 0} registros`}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#070D1B] border border-slate-800/90 p-2.5">
                      <div className="text-[11px] text-slate-400">Filtro Período Activo</div>
                      <div className="font-mono text-cyan-300 mt-0.5">
                        {activePeriod ? activePeriod.replace('_', ' → ') : 'Últimos registros disponibles'}
                      </div>
                    </div>
                  </div>

                  {karmaStatus?.last_message && (
                    <div className="text-xs text-slate-300 bg-[#070D1B] border border-slate-800/90 rounded-lg px-3 py-2">
                      {karmaStatus.last_message}
                    </div>
                  )}

                  {karmaStatus && karmaStatus.recent_runs.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <div className="text-[11px] font-medium text-slate-400">Últimas ejecuciones de Fanpage Karma:</div>
                      {karmaStatus.recent_runs.slice(0, 3).map((run) => (
                        <div
                          key={run.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-800/60 last:border-b-0"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-1.5 py-0.5 rounded font-mono uppercase text-[10px] ${
                                run.status === 'success'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : run.status === 'warning'
                                    ? 'bg-amber-500/15 text-amber-300'
                                    : 'bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {run.status}
                            </span>
                            <span className="text-slate-300 truncate">{run.details}</span>
                          </div>
                          <span className="font-mono text-slate-400 tabular-nums whitespace-nowrap">
                            {run.records_processed} reg · {new Date(run.created_at).toLocaleString('es-419')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Channel 1: Escucha Abierta Gratuita ($0) */}
                <div className="rounded-xl bg-[#070D1B] border border-emerald-500/35 p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold">
                        <Database className="w-4 h-4" />
                        Canal 1 · Escucha Abierta ($0)
                      </div>
                      <span className="text-[10px] font-mono text-emerald-300">SIN API DE PAGO</span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Monitoreo continuo gratuito mediante Google News RSS (según tus términos activos) o cualquier feed RSS / Atom / YouTube público.
                    </p>

                    <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoGoogleNews}
                        onChange={(e) => setAutoGoogleNews(e.target.checked)}
                        className="accent-emerald-400"
                      />
                      Consultar Google News RSS con términos activos
                    </label>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        URL RSS / Atom / YouTube pública (opcional)
                      </label>
                      <input
                        type="url"
                        value={customFeedUrl}
                        onChange={(e) => setCustomFeedUrl(e.target.value)}
                        placeholder="https://www.youtube.com/feeds/videos.xml?channel_id=..."
                        className="w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-400"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={freeScheduleEnabled}
                        onChange={(e) => setFreeScheduleEnabled(e.target.checked)}
                        className="accent-emerald-400"
                      />
                      Activar actualización automática gratuita cada hora
                    </label>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={ingestBusy}
                      onClick={handleFreeFeedSync}
                      className="w-full py-2 rounded-lg bg-emerald-400 text-[#070D1B] text-xs font-bold hover:bg-emerald-300 cursor-pointer"
                    >
                      Sincronizar Fuentes Abiertas ($0)
                    </button>
                  </div>
                </div>

                {/* Channel 2: Webhook */}
                <div className="rounded-xl bg-[#070D1B] border border-slate-800 p-4 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold mb-1.5">
                      <Webhook className="w-4 h-4" />
                      Canal 2 · Webhook Gratuito (n8n / Make)
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed mb-3">
                      Recibe JSON desde automatizaciones gratuitas locales o n8n Community sin licencias pagas mediante{' '}
                      <span className="font-mono">X-Webhook-Secret</span> o tu sesión actual.
                    </p>
                    <div className="rounded-lg bg-[#0D162B] border border-slate-800 p-3 text-[11px] font-mono text-slate-300 space-y-1 overflow-x-auto">
                      <div className="text-cyan-300">POST /api/monitoring/ingest</div>
                      <div>Header: X-Webhook-Secret: &lt;SECRETO&gt;</div>
                      <div>Body: {'{ accounts, snapshots, posts }'}</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={ingestBusy}
                    onClick={handleTestWebhook}
                    className="w-full py-2 rounded-lg bg-amber-400/15 border border-amber-400/50 text-amber-200 text-xs font-semibold hover:bg-amber-400/25 cursor-pointer"
                  >
                    Enviar Corte JSON de Prueba Autenticado
                  </button>
                </div>

                {/* Channel 3: Pegado Directo ($0) o CSV / XLSX */}
                <div className="rounded-xl bg-[#070D1B] border border-slate-800 p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-cyan-300 text-xs font-semibold">
                        <FileSpreadsheet className="w-4 h-4" />
                        Canal 3 · Karma Free ($0) / CSV
                      </div>
                      <div className="flex rounded-md bg-[#0D162B] p-0.5 border border-slate-800 text-[10px]">
                        <button
                          type="button"
                          onClick={() => setPasteMode('paste')}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            pasteMode === 'paste' ? 'bg-cyan-400 text-[#070D1B] font-bold' : 'text-slate-400'
                          }`}
                        >
                          Pegar Tabla
                        </button>
                        <button
                          type="button"
                          onClick={() => setPasteMode('file')}
                          className={`px-2 py-0.5 rounded cursor-pointer ${
                            pasteMode === 'file' ? 'bg-cyan-400 text-[#070D1B] font-bold' : 'text-slate-400'
                          }`}
                        >
                          Archivo
                        </button>
                      </div>
                    </div>

                    {pasteMode === 'paste' ? (
                      <div className="space-y-2">
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          Copia filas desde tu panel gratuito de <strong>Fanpage Karma Free ($0)</strong>, Excel o Google Sheets y pégalas aquí (con encabezados):
                        </p>
                        <textarea
                          rows={4}
                          value={pastedText}
                          onChange={(e) => setPastedText(e.target.value)}
                          placeholder={'handle\tformat\tcaption\tlikes\tcomments\ter_percent\n@miradiols\tReel\tFiscalización y borde costero #avdelmar...\t2480\t195\t0.81'}
                          className="w-full rounded-lg bg-[#0D162B] border border-slate-700 p-2.5 text-[11px] font-mono text-white focus:outline-none focus:border-cyan-400"
                        />
                        <button
                          type="button"
                          disabled={ingestBusy || !pastedText.trim()}
                          onClick={handlePastedTablePreview}
                          className="w-full py-2 rounded-lg bg-cyan-400 text-[#070D1B] text-xs font-bold hover:bg-cyan-300 disabled:opacity-50 cursor-pointer"
                        >
                          Validar y Previsualizar Pegado
                        </button>
                      </div>
                    ) : (
                      <label className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-700 hover:border-cyan-400/60 bg-[#0D162B] p-4 cursor-pointer transition-colors text-center">
                        <Upload className="w-5 h-5 text-cyan-300 mb-1.5" />
                        <span className="text-xs font-medium text-white">Seleccionar archivo .csv o .xlsx</span>
                        <span className="text-[11px] text-slate-400 mt-0.5">Validación automática de esquema</span>
                        <input
                          type="file"
                          accept=".csv,.xlsx"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void handleFileUpload(file);
                          }}
                        />
                      </label>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadCsvTemplate}
                    className="inline-flex items-center justify-center gap-1.5 w-full py-2 rounded-lg border border-slate-700 text-slate-200 text-xs hover:text-white cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar Plantilla CSV compatible
                  </button>
                </div>
              </div>

              {/* CSV Validation Preview */}
              {csvPreview && (
                <div className="rounded-xl bg-[#070D1B] border border-cyan-500/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-semibold text-white">Previsualización y Validación de Esquema</h4>
                      <p className="text-xs text-slate-400">
                        {csvPreview.row_count} filas detectadas · Columnas: {csvPreview.detected_columns.join(', ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCsvPreview(null)}
                        className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 cursor-pointer"
                      >
                        Descartar
                      </button>
                      <button
                        type="button"
                        disabled={ingestBusy}
                        onClick={handleCommitCsv}
                        className="px-4 py-1.5 rounded-lg bg-emerald-400 text-[#070D1B] text-xs font-bold hover:bg-emerald-300 cursor-pointer"
                      >
                        Confirmar Ingesta en Base de Datos
                      </button>
                    </div>
                  </div>

                  {csvPreview.validation_errors.length > 0 && (
                    <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200 space-y-1">
                      {csvPreview.validation_errors.map((err, i) => (
                        <div key={i}>{err}</div>
                      ))}
                    </div>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          {csvPreview.detected_columns.slice(0, 7).map((col) => (
                            <th key={col} className="py-1.5 px-2">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {csvPreview.preview_rows.map((row, idx) => (
                          <tr key={idx} className="border-b border-slate-800/50 text-slate-300">
                            {csvPreview.detected_columns.slice(0, 7).map((col) => (
                              <td key={col} className="py-1.5 px-2 truncate max-w-[180px]">
                                {String(row[col] ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Recent sync runs */}
              <div className="rounded-xl bg-[#070D1B] border border-slate-800 p-4">
                <h4 className="text-xs font-semibold text-slate-200 mb-3">Historial Reciente de Sincronizaciones</h4>
                <div className="space-y-1.5">
                  {payload.sync_status.recent_runs.map((run) => (
                    <div key={run.id} className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 border-b border-slate-800/60">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-cyan-300">{run.channel}</span>
                        <span className="text-slate-300">{run.details}</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {run.records_processed} reg · {new Date(run.created_at).toLocaleString('es-419')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : activeTab === 'alerts' ? (
            <div className="space-y-6">
              {alertFeedback && (
                <div className="rounded-lg bg-amber-400/10 border border-amber-400/40 px-4 py-3 text-xs text-amber-200 flex items-center gap-2">
                  <BellRing className="w-4 h-4 shrink-0" />
                  <span>{alertFeedback}</span>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Alert Rule Builder + Active Rules Table */}
                <div className="lg:col-span-7 space-y-5">
                  <form onSubmit={handleCreateAlert} className="rounded-xl bg-[#070D1B] border border-slate-800 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-white">Configurar Alerta por Umbral Crítico</h3>
                        <p className="text-[11px] text-slate-400">
                          Notifica automáticamente cuando una cuenta cruce el valor definido de ER% o PPI.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleEvaluateAlerts}
                        disabled={alertBusy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400/15 border border-cyan-400/40 text-cyan-300 text-xs font-medium hover:bg-cyan-400/25 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${alertBusy ? 'animate-spin' : ''}`} />
                        Evaluar Ahora
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs text-slate-400">
                        Cuenta Monitoreada
                        <select
                          value={alertAccountId}
                          onChange={(e) => setAlertAccountId(Number(e.target.value))}
                          className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                        >
                          {payload.accounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.name} ({acc.handle}) · ER {acc.latest_er.toFixed(2)}% / PPI {acc.latest_ppi.toFixed(1)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block text-xs text-slate-400">
                        Indicador a Monitorear
                        <select
                          value={alertMetric}
                          onChange={(e) => {
                            const m = e.target.value as AlertMetric;
                            setAlertMetric(m);
                            setAlertThreshold(m === 'ER' ? '4.50' : '82.0');
                          }}
                          className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                        >
                          <option value="ER">ER% (Tasa de Interacción)</option>
                          <option value="PPI">PPI (Índice de Rendimiento)</option>
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <label className="block text-xs text-slate-400">
                        Condición del Umbral
                        <select
                          value={alertCondition}
                          onChange={(e) => setAlertCondition(e.target.value as AlertCondition)}
                          className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                        >
                          <option value="gte">Alcanza o supera (≥)</option>
                          <option value="lte">Cae a o por debajo (≤)</option>
                        </select>
                      </label>

                      <label className="block text-xs text-slate-400">
                        Valor Crítico ({alertMetric === 'ER' ? '%' : 'pts'})
                        <input
                          type="number"
                          step={alertMetric === 'ER' ? '0.05' : '0.5'}
                          min="0"
                          max={alertMetric === 'ER' ? '100' : '500'}
                          value={alertThreshold}
                          onChange={(e) => setAlertThreshold(e.target.value)}
                          required
                          className="mt-1 w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                        />
                      </label>

                      <button
                        type="submit"
                        disabled={alertBusy}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg bg-amber-400 text-[#070D1B] text-xs font-bold hover:bg-amber-300 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Crear Alerta
                      </button>
                    </div>
                  </form>

                  {/* Configured Alert Rules Table */}
                  <div className="rounded-xl bg-[#070D1B] border border-slate-800 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-slate-200">
                        Reglas Configuradas ({payload.alert_rules.length})
                      </h4>
                    </div>
                    {payload.alert_rules.length === 0 ? (
                      <div className="p-5 text-xs text-slate-400">
                        Aún no hay reglas configuradas. Crea una arriba para vigilar cualquier cuenta.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400">
                              <th className="py-2.5 px-3">Cuenta</th>
                              <th className="py-2.5 px-3">Condición</th>
                              <th className="py-2.5 px-3 text-right">Actual</th>
                              <th className="py-2.5 px-3 text-right">Acciones</th>
                            </tr>
                          </thead>
                          <tbody>
                            {payload.alert_rules.map((rule) => {
                              const acc = payload.accounts.find((a) => a.id === rule.account_id);
                              const liveVal = acc ? (rule.metric === 'ER' ? acc.latest_er : acc.latest_ppi) : 0;
                              const unit = rule.metric === 'ER' ? '%' : ' pts';
                              return (
                                <tr
                                  key={rule.id}
                                  className={`border-b border-slate-800/60 ${!rule.is_active ? 'opacity-50' : ''}`}
                                >
                                  <td className="py-2.5 px-3">
                                    <div className="font-medium text-white">{rule.account_name}</div>
                                    <div className="text-[11px] font-mono text-slate-400">{rule.handle}</div>
                                  </td>
                                  <td className="py-2.5 px-3 font-mono text-amber-300">
                                    {rule.metric === 'ER' ? 'ER%' : 'PPI'} {rule.condition === 'gte' ? '≥' : '≤'}{' '}
                                    {rule.threshold.toFixed(rule.metric === 'ER' ? 2 : 1)}
                                    {unit}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono text-cyan-300 tabular-nums">
                                    {liveVal.toFixed(rule.metric === 'ER' ? 2 : 1)}
                                    {unit}
                                  </td>
                                  <td className="py-2.5 px-3 text-right">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        title={rule.is_active ? 'Pausar alerta' : 'Reactivar alerta'}
                                        onClick={() => handleToggleAlertRule(rule.id, rule.is_active)}
                                        className="p-1.5 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
                                      >
                                        {rule.is_active ? (
                                          <Pause className="w-3.5 h-3.5" />
                                        ) : (
                                          <Play className="w-3.5 h-3.5 text-emerald-400" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        title="Eliminar alerta"
                                        onClick={() => handleDeleteAlertRule(rule.id)}
                                        className="p-1.5 rounded hover:bg-slate-800 text-rose-400 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Triggered Alert Notifications Feed */}
                <div className="lg:col-span-5 rounded-xl bg-[#070D1B] border border-slate-800 p-4 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-white">Notificaciones Disparadas</h4>
                      {unackedAlerts.length > 0 && (
                        <button
                          type="button"
                          onClick={handleAckAllEvents}
                          disabled={alertBusy}
                          className="text-xs text-cyan-300 hover:underline cursor-pointer"
                        >
                          Atender todas ({unackedAlerts.length})
                        </button>
                      )}
                    </div>

                    {payload.alert_events.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        Sin notificaciones registradas todavía. Cuando una cuenta cruce un umbral configurado aparecerá aquí y en la barra superior del tablero.
                      </p>
                    ) : (
                      <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                        {payload.alert_events.map((ev) => (
                          <div
                            key={ev.id}
                            className={`rounded-lg p-3 border text-xs space-y-2 ${
                              ev.acknowledged
                                ? 'bg-[#0D162B]/60 border-slate-800 text-slate-400'
                                : 'bg-amber-500/10 border-amber-400/45 text-amber-100'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-amber-300">
                                {ev.metric === 'ER' ? 'ER%' : 'PPI'} · {ev.handle}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                {new Date(ev.created_at).toLocaleString('es-419')}
                              </span>
                            </div>
                            <p className="leading-relaxed">{ev.message}</p>
                            {!ev.acknowledged ? (
                              <button
                                type="button"
                                onClick={() => handleAckEvent(ev.id)}
                                disabled={alertBusy}
                                className="px-2.5 py-1 rounded bg-amber-400 text-[#070D1B] text-[11px] font-bold hover:bg-amber-300 cursor-pointer"
                              >
                                Marcar como atendida
                              </button>
                            ) : (
                              <div className="text-[11px] text-emerald-400">Atendida</div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : activeTab === 'deploy' ? (
            <div className="space-y-5">
              <div className="rounded-xl bg-[#070D1B] border border-emerald-500/35 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Globe className="w-4 h-4 text-emerald-300" />
                      Publicación en Dominio Propio: https://farito.cl/mira
                    </h3>
                    <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                      El servidor Express y la compilación Vite ya aceptan montaje dual automático tanto en raíz{' '}
                      <span className="font-mono text-cyan-300">/</span> como en subruta{' '}
                      <span className="font-mono text-emerald-300">/mira/</span> (incluyendo{' '}
                      <span className="font-mono text-emerald-300">/mira/api/*</span>).
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-[11px] font-mono text-slate-300">
                    Ruta activa actual: <span className="text-cyan-300">{typeof window !== 'undefined' ? window.location.pathname : '/'}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-xl bg-[#070D1B] border border-slate-800 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-white">1. Regla Cloudflare Worker (Ruta: farito.cl/mira*)</h4>
                    <button
                      type="button"
                      onClick={() => copySnippet('cf', cloudflareWorkerSnippet)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0D162B] border border-slate-700 text-[11px] text-cyan-300 hover:border-cyan-400 cursor-pointer"
                    >
                      {copiedKey === 'cf' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedKey === 'cf' ? 'Copiado' : 'Copiar Worker'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    En Cloudflare Dashboard → Workers &amp; Pages → crea un Worker con este código y asígnale la ruta{' '}
                    <span className="font-mono text-slate-200">farito.cl/mira*</span> (sin afectar el resto de{' '}
                    <span className="font-mono text-slate-200">farito.cl</span>). Define la variable{' '}
                    <span className="font-mono text-emerald-300">MIRA_ORIGIN</span> apuntando a tu servidor Node/Cloud Run.
                  </p>
                  <pre className="rounded-lg bg-[#0D162B] border border-slate-800 p-3 text-[11px] font-mono text-cyan-200 overflow-x-auto leading-relaxed">
                    {cloudflareWorkerSnippet}
                  </pre>
                </div>

                <div className="rounded-xl bg-[#070D1B] border border-slate-800 p-4 space-y-4">
                  <div>
                    <h4 className="text-xs font-semibold text-white mb-1.5">2. Despliegue desde GitHub y Variables de Entorno</h4>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      En tu repositorio GitHub conectado a tu servidor (Render, Railway, VPS o Cloud Run), ejecuta la compilación estándar:
                    </p>
                    <pre className="mt-2 rounded-lg bg-[#0D162B] border border-slate-800 p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto">
                      {'npm install\nnpm run build\nNODE_ENV=production npm start'}
                    </pre>
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-white mb-1.5">3. Secrets / Variables Requeridas en Producción</h4>
                    <div className="rounded-lg bg-[#0D162B] border border-slate-800 p-3 text-[11px] font-mono text-slate-300 space-y-1">
                      <div>SUPABASE_URL=https://tu-proyecto.supabase.co</div>
                      <div>SUPABASE_SERVICE_ROLE_KEY=&lt;service-role-key&gt;</div>
                      <div>ADMIN_ACCESS_PASSCODE=&lt;tu-clave-segura&gt;</div>
                      <div>INGEST_WEBHOOK_SECRET=&lt;secreto-n8n-make&gt;</div>
                      <div>GEMINI_API_KEY=&lt;opcional-para-analitica-ai&gt;</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : activeTab === 'audit' ? (
            /* Audit Log Tab */
            <div className="rounded-xl bg-[#070D1B] border border-slate-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Bitácora Auditable de Ingresos y Cambios</h3>
                <span className="text-xs text-slate-400">{auditLogs.length} eventos registrados</span>
              </div>
              {auditLoading ? (
                <div className="p-6 text-xs text-slate-400">Cargando bitácora...</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2.5 px-3">Fecha / Hora</th>
                        <th className="py-2.5 px-3">Rol</th>
                        <th className="py-2.5 px-3">Acción</th>
                        <th className="py-2.5 px-3">Entidad</th>
                        <th className="py-2.5 px-3">Detalle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="border-b border-slate-800/60 text-slate-300">
                          <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                            {new Date(log.created_at).toLocaleString('es-419')}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-cyan-300">{log.actor_role}</td>
                          <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">{log.action}</td>
                          <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                            {log.entity_type}:{log.entity_id}
                          </td>
                          <td className="py-2 px-3">{log.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            /* API Error Log Tab */
            <div className="space-y-4">
              {/* Diagnostic Control Panel */}
              <div className="rounded-xl bg-[#070D1B] border border-slate-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                      Log de Errores y Diagnóstico de APIs (HTTP Status)
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Muestra los códigos de estado HTTP y respuestas crudas devueltas por Fanpage Karma o fuentes externas (con tokens ocultos por seguridad).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                    <span
                      className={`px-2.5 py-1 rounded border ${
                        (karmaDiag?.fanpage_karma_key_present ?? payload.sync_status.fanpage_karma_configured)
                          ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                          : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
                      }`}
                    >
                      FANPAGE_KARMA_API_KEY:{' '}
                      {(karmaDiag?.fanpage_karma_key_present ?? payload.sync_status.fanpage_karma_configured)
                        ? 'ACTIVA EN SECRETS'
                        : 'AUSENTE'}
                    </span>
                    <span className="px-2.5 py-1 rounded border border-slate-700 bg-[#0D162B] text-slate-300">
                      PERFILES ENV: {karmaDiag?.fanpage_karma_profiles_present ? 'DEFINIDOS' : 'AUTO (CUENTAS BD)'}
                    </span>
                  </div>
                </div>

                {/* Live Single-Profile / Account Test Bar */}
                <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-end gap-2.5">
                  <div className="w-36">
                    <label className="block text-[10px] text-slate-400 mb-1">Red Fanpage Karma</label>
                    <select
                      value={karmaTestNetwork}
                      onChange={(e) => setKarmaTestNetwork(e.target.value)}
                      className="w-full rounded-lg bg-[#0D162B] border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="facebook">facebook</option>
                      <option value="instagram">instagram</option>
                      <option value="youtube">youtube</option>
                      <option value="twitter">twitter</option>
                      <option value="tiktok">tiktok</option>
                      <option value="linkedin">linkedin</option>
                    </select>
                  </div>
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-[10px] text-slate-400 mb-1">
                      ID de perfil / página o @usuario a probar (ej. 5978667527192576)
                    </label>
                    <input
                      type="text"
                      value={karmaTestProfile}
                      onChange={(e) => setKarmaTestProfile(e.target.value)}
                      placeholder="5978667527192576 o miradiols"
                      className="w-full rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-1.5 text-xs text-white font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={ingestBusy || !karmaTestProfile.trim()}
                    onClick={() => handleKarmaSync(karmaTestProfile, karmaTestNetwork)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 text-[#070D1B] text-xs font-bold hover:bg-cyan-300 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Probar ID / Perfil
                  </button>
                  <button
                    type="button"
                    disabled={ingestBusy}
                    onClick={() => handleKarmaSync()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D162B] border border-slate-700 text-xs text-slate-200 hover:border-cyan-400 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${ingestBusy ? 'animate-spin' : ''}`} />
                    Probar Todas las Cuentas
                  </button>
                  <button
                    type="button"
                    disabled={errorLoading}
                    onClick={() => fetchErrorLogs()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D162B] border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Recargar Log
                  </button>
                  {errorLogs.length > 0 && (
                    <button
                      type="button"
                      disabled={errorLoading}
                      onClick={handleClearErrorLogs}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Limpiar
                    </button>
                  )}
                </div>

                {ingestFeedback && (
                  <div className="rounded-lg bg-[#0D162B] border border-cyan-500/30 px-3 py-2 text-xs text-cyan-200">
                    {ingestFeedback}
                  </div>
                )}
              </div>

              {/* Error Records List */}
              <div className="rounded-xl bg-[#070D1B] border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-white">Últimas Respuestas de Error Registradas</h4>
                  <span className="text-xs font-mono text-slate-400">{errorLogs.length} registros</span>
                </div>

                {errorLoading ? (
                  <div className="p-6 text-xs text-slate-400">Cargando log de errores...</div>
                ) : errorLogs.length === 0 ? (
                  <div className="p-6 text-xs text-slate-400">
                    No hay errores de API registrados aún. Pulsa <strong>Probar ID / Perfil</strong> o{' '}
                    <strong>Probar Todas las Cuentas</strong> arriba para capturar el código HTTP exacto de Fanpage Karma.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/70">
                    {errorLogs.map((err) => {
                      const statusBadge =
                        err.http_status >= 500
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : err.http_status >= 400
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            : 'bg-slate-700/40 text-slate-300 border-slate-600';
                      return (
                        <div key={err.id} className="p-4 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`px-2 py-0.5 rounded border font-mono text-[11px] font-bold ${statusBadge}`}>
                                {err.http_status > 0 ? `HTTP ${err.http_status}` : err.error_code || 'RED/ENV'}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-[#0D162B] border border-slate-700 font-mono text-[11px] text-cyan-300">
                                {err.channel}
                              </span>
                              {err.context_info && (
                                <span className="text-[11px] text-slate-300 font-medium">{err.context_info}</span>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-slate-400">
                              {new Date(err.created_at).toLocaleString('es-419')}
                            </span>
                          </div>

                          <p className="text-slate-200 leading-relaxed">{err.message}</p>

                          {err.endpoint && (
                            <div className="text-[11px] font-mono text-slate-400 break-all">
                              Endpoint: <span className="text-slate-300">{err.endpoint}</span>
                            </div>
                          )}

                          {err.response_body && (
                            <pre className="rounded-lg bg-[#0D162B] border border-slate-800 p-2.5 text-[11px] font-mono text-rose-200 overflow-x-auto whitespace-pre-wrap break-all">
                              {err.response_body}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
