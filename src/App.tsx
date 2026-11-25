import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Bell,
  BellRing,
  Calendar,
  Clock,
  Database,
  Download,
  FileText,
  LayoutGrid,
  Lock,
  RotateCcw,
  Rows3,
  Search,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnalyticsCopilotDrawer } from './components/AnalyticsCopilotDrawer.tsx';
import { DeepListeningPanel } from './components/DeepListeningPanel.tsx';
import { FormatAttributionRadar } from './components/FormatAttributionRadar.tsx';
import { IndicatorTooltip, MethodologyGlossaryPanel } from './components/IndicatorTooltip.tsx';
import { PerformanceHeatmap } from './components/PerformanceHeatmap.tsx';
import { SemanticNetworkView } from './components/SemanticNetworkView.tsx';
import { SpiralStaircase3D } from './components/SpiralStaircase3D.tsx';
import { type ConsoleTabId, TermsAndIngestDrawer } from './components/TermsAndIngestDrawer.tsx';
import { TimeSeriesChart } from './components/TimeSeriesChart.tsx';
import type { DashboardPayload, PostFormat, RankedAccount } from './types/intel.ts';
import { apiUrl, getNetworkBadgeStyle, NETWORK_OPTIONS } from './utils/api.ts';
import { buildNarrationText, exportExecutivePdf, exportExecutivePng } from './utils/exporters.ts';

type SheetId = 1 | 2 | 3 | 4 | 5;

const SHEET_META: Array<{ id: SheetId; navLabel: string; title: string; subtitle: string }> = [
  {
    id: 1,
    navLabel: 'Resumen',
    title: 'Lámina 1 · Resumen Ejecutivo y Estado de Sincronización',
    subtitle: 'Indicadores globales del ciclo, canales de ingesta continua y líderes de desempeño.',
  },
  {
    id: 2,
    navLabel: 'Podio 3D',
    title: 'Lámina 2 · Podio en Escalera Espiral 3D y Serie Temporal',
    subtitle: 'Selecciona cualquier actor para proyectar la señal luminosa hacia su peldaño y consultar su plinto semanal.',
  },
  {
    id: 3,
    navLabel: 'Eficiencia',
    title: 'Lámina 3 · Eficiencia Algorítmica (PPI / ER%) y Rentabilidad por Formato',
    subtitle: 'Comparativa de desempeño entre Reels, Videos, Carruseles e Imágenes estáticas.',
  },
  {
    id: 4,
    navLabel: 'Duelo',
    title: 'Lámina 4 · Comparativa Directa Configurable entre Actores',
    subtitle: 'Evaluación frente a frente de métricas de interacción, velocidad semanal y mezcla de formatos.',
  },
  {
    id: 5,
    navLabel: 'Ranking',
    title: 'Lámina 5 · Ranking Completo, Glosario y Red Semántica',
    subtitle: 'Tabla analítica filtrable, definiciones ER% y PPI, grafo de co-ocurrencias y consola de términos.',
  },
];

export default function App() {
  const [payload, setPayload] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [activeSheet, setActiveSheet] = useState<SheetId>(2);
  const [selectedAccountId, setSelectedAccountId] = useState<number>(1);
  const [hoveredAccountId, setHoveredAccountId] = useState<number | null>(null);
  const [pulseNonce, setPulseNonce] = useState<number>(0);

  // Duel actors (Lámina 4)
  const [duelActorAId, setDuelActorAId] = useState<number>(1);
  const [duelActorBId, setDuelActorBId] = useState<number>(2);

  // Ranking & Actor strip filters
  const [searchQuery, setSearchQuery] = useState('');
  const [networkFilter, setNetworkFilter] = useState<string>('Todas');
  const [segmentFilter, setSegmentFilter] = useState<string>('Todos');
  const [sortBy, setSortBy] = useState<'rank' | 'er' | 'ppi' | 'followers' | 'delta'>('rank');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Protected console drawer (token strictly in React memory)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<ConsoleTabId>('terms');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authRole, setAuthRole] = useState<string | null>(null);
  const [copilotOpen, setCopilotOpen] = useState(false);

  // Data density mode ('compacto' = dense tables, 'ejecutivo' = spacious large cards)
  const [densityMode, setDensityMode] = useState<'compacto' | 'ejecutivo'>(() => {
    if (typeof window === 'undefined') return 'ejecutivo';
    const saved = window.localStorage.getItem('p4_density_mode');
    if (saved === 'compacto' || saved === 'ejecutivo') return saved;
    return window.innerWidth < 768 ? 'ejecutivo' : 'compacto';
  });
  const isCompact = densityMode === 'compacto';

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('p4_density_mode', densityMode);
    }
  }, [densityMode]);

  // Audio narration state
  const [narrating, setNarrating] = useState(false);
  const [narratingLoading, setNarratingLoading] = useState(false);
  const narrateAudioRef = useRef<HTMLAudioElement | null>(null);
  const narrateAbortRef = useRef<AbortController | null>(null);

  // SVG trace beam geometry for Lámina 2
  const lamina2Ref = useRef<HTMLDivElement | null>(null);
  const stage3DWrapRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const [stepScreenPos, setStepScreenPos] = useState<{ x: number; y: number; visible: boolean } | null>(null);
  const [beamCoords, setBeamCoords] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  const handleStepScreenPos = useCallback((next: { x: number; y: number; visible: boolean } | null) => {
    setStepScreenPos((prev) => {
      if (prev === null && next === null) return prev;
      if (
        prev &&
        next &&
        prev.visible === next.visible &&
        Math.abs(prev.x - next.x) < 0.5 &&
        Math.abs(prev.y - next.y) < 0.5
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  // Prominent PERIODO date-range selector state
  type PeriodPreset = 'all' | '24h' | '7d' | '14d' | '28d' | '90d' | '365d' | 'custom';
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('all');
  const [periodFrom, setPeriodFrom] = useState<string>('');
  const [periodTo, setPeriodTo] = useState<string>('');

  const applyPeriodPreset = (preset: PeriodPreset) => {
    setPeriodPreset(preset);
    if (preset === 'all') {
      setPeriodFrom('');
      setPeriodTo('');
      return;
    }
    const endIso = payload?.period?.max_date || new Date().toISOString().slice(0, 10);
    const endDate = new Date(`${endIso}T12:00:00Z`);
    if (preset === '24h') {
      const startDate = new Date(endDate.getTime() - 86400 * 1000);
      setPeriodFrom(startDate.toISOString().slice(0, 10));
      setPeriodTo(endIso);
      return;
    }
    const daysMap: Record<Exclude<PeriodPreset, 'all' | '24h' | 'custom'>, number> = {
      '7d': 7,
      '14d': 14,
      '28d': 28,
      '90d': 90,
      '365d': 365,
    };
    const days = daysMap[preset as Exclude<PeriodPreset, 'all' | '24h' | 'custom'>];
    const startDate = new Date(endDate.getTime() - (days - 1) * 86400 * 1000);
    setPeriodFrom(startDate.toISOString().slice(0, 10));
    setPeriodTo(endIso);
  };

  const fetchDashboard = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (periodFrom) params.set('from', periodFrom);
      if (periodTo) params.set('to', periodTo);
      const qs = params.toString();
      const resp = await fetch(apiUrl(`/api/dashboard${qs ? `?${qs}` : ''}`));
      if (!resp.ok) throw new Error('Error consultando API del tablero.');
      const data = (await resp.json()) as DashboardPayload;
      setPayload(data);
      setLoadError('');
      if (data.accounts.length > 0) {
        setSelectedAccountId((prev) => (data.accounts.some((a) => a.id === prev) ? prev : data.accounts[0].id));
        setDuelActorAId((prev) => (data.accounts.some((a) => a.id === prev) ? prev : data.accounts[0].id));
        setDuelActorBId((prev) =>
          data.accounts.some((a) => a.id === prev) ? prev : (data.accounts[1]?.id ?? data.accounts[0].id)
        );
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Error cargando datos.');
    } finally {
      setLoading(false);
    }
  }, [periodFrom, periodTo]);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  // Compute SVG trace beam coordinates from selected bottom card -> 3D projected step
  const recomputeBeam = useCallback(() => {
    if (activeSheet !== 2 || !stepScreenPos || !stepScreenPos.visible) {
      setBeamCoords((prev) => (prev === null ? prev : null));
      return;
    }
    const wrapper = lamina2Ref.current;
    const stage = stage3DWrapRef.current;
    const cardEl = cardRefs.current.get(selectedAccountId);
    if (!wrapper || !stage || !cardEl) {
      setBeamCoords((prev) => (prev === null ? prev : null));
      return;
    }

    const wRect = wrapper.getBoundingClientRect();
    const sRect = (stage.querySelector('[data-p4-webgl]') || stage).getBoundingClientRect();
    const cRect = cardEl.getBoundingClientRect();

    const x1 = cRect.left - wRect.left + cRect.width / 2;
    const y1 = cRect.top - wRect.top;
    const x2 = sRect.left - wRect.left + stepScreenPos.x;
    const y2 = sRect.top - wRect.top + stepScreenPos.y;

    setBeamCoords((prev) => {
      if (
        prev &&
        Math.abs(prev.x1 - x1) < 0.5 &&
        Math.abs(prev.y1 - y1) < 0.5 &&
        Math.abs(prev.x2 - x2) < 0.5 &&
        Math.abs(prev.y2 - y2) < 0.5
      ) {
        return prev;
      }
      return { x1, y1, x2, y2 };
    });
  }, [activeSheet, stepScreenPos, selectedAccountId]);

  useEffect(() => {
    recomputeBeam();
  }, [recomputeBeam, densityMode]);

  useEffect(() => {
    window.addEventListener('resize', recomputeBeam);
    window.addEventListener('scroll', recomputeBeam, true);
    return () => {
      window.removeEventListener('resize', recomputeBeam);
      window.removeEventListener('scroll', recomputeBeam, true);
    };
  }, [recomputeBeam]);

  const handleSelectActorFromCard = (id: number) => {
    setSelectedAccountId(id);
    setPulseNonce((n) => n + 1);
  };

  const stopAllNarration = useCallback(() => {
    narrateAbortRef.current?.abort();
    narrateAbortRef.current = null;
    if (narrateAudioRef.current) {
      narrateAudioRef.current.pause();
      narrateAudioRef.current.currentTime = 0;
      narrateAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setNarrating(false);
    setNarratingLoading(false);
  }, []);

  const pickBestSpanishVoice = async (): Promise<SpeechSynthesisVoice | null> => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    let voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) {
      voices = await new Promise<SpeechSynthesisVoice[]>((resolve) => {
        const timer = window.setTimeout(() => resolve(window.speechSynthesis.getVoices()), 350);
        window.speechSynthesis.onvoiceschanged = () => {
          window.clearTimeout(timer);
          resolve(window.speechSynthesis.getVoices());
        };
      });
    }
    const spanishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('es'));
    if (spanishVoices.length === 0) return null;

    const scoreVoice = (v: SpeechSynthesisVoice): number => {
      let score = 0;
      const name = v.name.toLowerCase();
      const lang = v.lang.toLowerCase();
      if (/natural|online|neural|wavenet|studio|google|enhanced|premium/.test(name)) score += 60;
      if (/es-(419|cl|mx|co|ar|pe|us)/.test(lang)) score += 25;
      else if (lang === 'es-es') score += 10;
      if (/paulina|mónica|monica|dalia|paloma|salome|camila|catalina|valeria|jorge|alvaro/.test(name)) score += 12;
      if (/helena|sabina|pablo|espeak|festival|android/.test(name)) score -= 30;
      if (!v.localService) score += 18;
      return score;
    };

    return [...spanishVoices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] ?? null;
  };

  const handleToggleNarration = async () => {
    if (!payload || typeof window === 'undefined') return;
    if (narrating || narratingLoading) {
      stopAllNarration();
      return;
    }

    stopAllNarration();
    const text = buildNarrationText(activeSheet, payload);
    const abortCtrl = new AbortController();
    narrateAbortRef.current = abortCtrl;
    setNarratingLoading(true);

    try {
      const resp = await fetch(apiUrl('/api/analytics/narrate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: abortCtrl.signal,
      });

      if (resp.ok) {
        const data = (await resp.json()) as { audioBase64?: string; mimeType?: string };
        if (data.audioBase64 && !abortCtrl.signal.aborted) {
          const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
          narrateAudioRef.current = audio;
          audio.onended = () => {
            narrateAudioRef.current = null;
            setNarrating(false);
          };
          audio.onerror = () => {
            narrateAudioRef.current = null;
            setNarrating(false);
          };
          setNarratingLoading(false);
          setNarrating(true);
          await audio.play();
          return;
        }
      }
    } catch {
      if (abortCtrl.signal.aborted) {
        setNarratingLoading(false);
        return;
      }
      // Fall through cleanly to ranked natural browser voice
    }

    if (abortCtrl.signal.aborted || !('speechSynthesis' in window)) {
      setNarratingLoading(false);
      return;
    }

    const bestVoice = await pickBestSpanishVoice();
    if (abortCtrl.signal.aborted) {
      setNarratingLoading(false);
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    if (bestVoice) utterance.voice = bestVoice;
    utterance.lang = bestVoice?.lang || 'es-CL';
    utterance.rate = 0.96;
    utterance.pitch = 1.0;
    utterance.onend = () => setNarrating(false);
    utterance.onerror = () => setNarrating(false);
    setNarratingLoading(false);
    setNarrating(true);
    window.speechSynthesis.speak(utterance);
  };

  useEffect(() => {
    stopAllNarration();
  }, [activeSheet, stopAllNarration]);

  useEffect(() => {
    return () => {
      stopAllNarration();
    };
  }, [stopAllNarration]);

  const selectedAccount = useMemo(() => {
    if (!payload) return null;
    const targetId = hoveredAccountId ?? selectedAccountId;
    return payload.accounts.find((a) => a.id === targetId) ?? payload.accounts[0] ?? null;
  }, [payload, selectedAccountId, hoveredAccountId]);

  const filteredRanking = useMemo(() => {
    if (!payload) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = payload.accounts.filter((a) => {
      const matchesNetwork = networkFilter === 'Todas' || a.network === networkFilter;
      const matchesQuery =
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.handle.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.network.toLowerCase().includes(q);
      return matchesNetwork && matchesQuery;
    });
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === 'rank') return (a.rank - b.rank) * mult;
      if (sortBy === 'er') return (a.latest_er - b.latest_er) * mult;
      if (sortBy === 'ppi') return (a.latest_ppi - b.latest_ppi) * mult;
      if (sortBy === 'followers') return (a.followers - b.followers) * mult;
      return (a.er_delta_pts - b.er_delta_pts) * mult;
    });
  }, [payload, searchQuery, networkFilter, sortBy, sortDir]);

  const filteredLamina2Actors = useMemo(() => {
    if (!payload) return [];
    if (segmentFilter === 'Todos') return payload.accounts;
    const needle = segmentFilter.toLowerCase();
    return payload.accounts.filter((a) => a.category.toLowerCase().includes(needle) || a.network.toLowerCase().includes(needle));
  }, [payload, segmentFilter]);

  const duelActorA = useMemo(
    () => payload?.accounts.find((a) => a.id === duelActorAId) ?? payload?.accounts[0] ?? null,
    [payload, duelActorAId]
  );
  const duelActorB = useMemo(
    () => payload?.accounts.find((a) => a.id === duelActorBId) ?? payload?.accounts[1] ?? payload?.accounts[0] ?? null,
    [payload, duelActorBId]
  );

  const activeMeta = SHEET_META.find((s) => s.id === activeSheet)!;
  const unackedAlerts = useMemo(
    () => (payload ? payload.alert_events.filter((ev) => !ev.acknowledged) : []),
    [payload]
  );

  const openConsole = (tab: ConsoleTabId) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const handleQuickAckAlert = async (eventId: number) => {
    if (!authToken) {
      openConsole('alerts');
      return;
    }
    await fetch(apiUrl(`/api/alerts/events/${eventId}/ack`), {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    await fetchDashboard();
  };

  return (
    <div className="min-h-screen bg-[#070D1B] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-[#070D1B]/95 border-b border-slate-800/90 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveSheet(1)}
          className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer font-display"
        >
          Proyecto 4
        </button>

        {/* Zone 2: 5 concise single-line navigation tabs */}
        <nav className="flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar" aria-label="Láminas ejecutivas">
          {SHEET_META.map((sheet) => {
            const active = activeSheet === sheet.id;
            return (
              <button
                key={sheet.id}
                type="button"
                onClick={() => setActiveSheet(sheet.id)}
                className={`text-sm font-medium pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-cyan-300 border-cyan-400'
                    : 'text-slate-400 border-transparent hover:text-slate-100'
                }`}
              >
                {sheet.navLabel}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => openConsole('terms')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-400 text-[#070D1B] text-xs font-bold hover:bg-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            {authToken ? 'Consola Operativa' : 'Acceso Analista'}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-6 space-y-6">
        {/* Workspace Toolbar below header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1">
              <span>Inteligencia Digital y Monitoreo Continuo</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">
                {payload?.storage_engine === 'supabase' ? 'Supabase PostgreSQL' : 'SQLite Persistente'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">{activeMeta.title}</h1>
            <p className="text-sm text-slate-400 mt-0.5">{activeMeta.subtitle}</p>
          </div>

          {payload && (
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center gap-1 rounded-lg bg-[#0D162B] border border-slate-700 p-1 shrink-0"
                role="group"
                aria-label="Densidad de datos"
              >
                <span className="hidden sm:inline text-[11px] text-slate-400 px-2 whitespace-nowrap">
                  Densidad:
                </span>
                <button
                  type="button"
                  onClick={() => setDensityMode('compacto')}
                  aria-pressed={isCompact}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isCompact ? 'bg-cyan-400 text-[#070D1B] font-bold' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Rows3 className="w-3.5 h-3.5" />
                  Compacto
                </button>
                <button
                  type="button"
                  onClick={() => setDensityMode('ejecutivo')}
                  aria-pressed={!isCompact}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    !isCompact ? 'bg-cyan-400 text-[#070D1B] font-bold' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Ejecutivo
                </button>
              </div>

              <button
                type="button"
                onClick={() => openConsole('alerts')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  unackedAlerts.length > 0
                    ? 'bg-amber-400/15 border-amber-400/50 text-amber-200 hover:bg-amber-400/25'
                    : 'bg-[#0D162B] border-slate-700 text-slate-200 hover:border-amber-400/50'
                }`}
              >
                <Bell className="w-3.5 h-3.5 text-amber-300" />
                Alertas{unackedAlerts.length > 0 ? ` (${unackedAlerts.length})` : ''}
              </button>

              <button
                type="button"
                onClick={() => setCopilotOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-400/15 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-400/25 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Analítica AI
              </button>

              <button
                type="button"
                onClick={handleToggleNarration}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  narrating || narratingLoading
                    ? 'bg-emerald-400/15 border-emerald-400/50 text-emerald-300'
                    : 'bg-[#0D162B] border-slate-700 text-slate-200 hover:border-slate-500'
                }`}
              >
                {narrating || narratingLoading ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                {narratingLoading ? 'Preparando Voz...' : narrating ? 'Detener Narración' : 'Narrar Lámina'}
              </button>

              <button
                type="button"
                onClick={() => exportExecutivePng(payload, activeMeta.title)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0D162B] border border-slate-700 text-slate-200 hover:border-cyan-400/50 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-cyan-300" />
                Exportar PNG
              </button>

              <button
                type="button"
                onClick={() => exportExecutivePdf(payload)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0D162B] border border-slate-700 text-slate-200 hover:border-amber-400/50 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-amber-300" />
                Exportar PDF
              </button>
            </div>
          )}
        </div>

        {/* Large, High-Visibility PERIODO Date Range Selector Bar */}
        {payload && (
          <section
            aria-label="Selector de fechas PERIODO"
            className="rounded-2xl bg-gradient-to-r from-[#0D162B] via-[#101D38] to-[#0D162B] border-2 border-cyan-400/40 px-4 sm:px-6 py-4 shadow-lg shadow-cyan-950/20"
          >
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              {/* Left: Bold PERIODO Title & Active Window Summary */}
              <div className="flex items-center gap-3.5 shrink-0">
                <div className="w-11 h-11 rounded-xl bg-cyan-400/15 border border-cyan-400/45 flex items-center justify-center text-cyan-300 shrink-0">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm sm:text-base font-extrabold tracking-wider text-cyan-300 uppercase">
                      PERÍODO
                    </span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#070D1B] border border-slate-700 text-slate-300">
                      {payload.period?.is_filtered
                        ? `${payload.global_kpis.total_posts} pub. en rango`
                        : 'Ciclo completo'}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-white mt-0.5">
                    {periodFrom || periodTo ? (
                      <>
                        Del{' '}
                        <span className="font-mono text-cyan-200">
                          {periodFrom || payload.period?.min_date || 'inicio'}
                        </span>{' '}
                        al{' '}
                        <span className="font-mono text-cyan-200">
                          {periodTo || payload.period?.max_date || 'hoy'}
                        </span>
                      </>
                    ) : (
                      <>
                        Todo el historial disponible
                        {payload.period?.min_date && payload.period?.max_date
                          ? ` (${payload.period.min_date} → ${payload.period.max_date})`
                          : ''}
                      </>
                    )}
                  </p>
                </div>
              </div>

              {/* Center: Large Quick-Preset Buttons */}
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Rangos rápidos de período">
                {(
                  [
                    { id: 'all', label: 'Todo' },
                    { id: '24h', label: '24 horas' },
                    { id: '7d', label: '7 días' },
                    { id: '14d', label: '14 días' },
                    { id: '28d', label: '28 días' },
                    { id: '90d', label: '90 días' },
                    { id: '365d', label: '1 año' },
                  ] as const
                ).map((item) => {
                  const active = periodPreset === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => applyPeriodPreset(item.id)}
                      aria-pressed={active}
                      className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-cyan-400 text-[#070D1B] shadow-sm'
                          : 'bg-[#070D1B] border border-slate-700 text-slate-200 hover:border-cyan-400/60 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {/* Right: Large Desde / Hasta Native Date Pickers */}
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="flex items-center gap-2 bg-[#070D1B] border border-slate-600 focus-within:border-cyan-400 rounded-xl px-3 py-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Desde</span>
                  <input
                    type="date"
                    aria-label="Fecha desde"
                    value={periodFrom}
                    max={periodTo || undefined}
                    onChange={(e) => {
                      setPeriodPreset('custom');
                      setPeriodFrom(e.target.value);
                    }}
                    className="bg-transparent text-sm font-mono font-semibold text-white focus:outline-none [color-scheme:dark] cursor-pointer"
                  />
                </label>

                <label className="flex items-center gap-2 bg-[#070D1B] border border-slate-600 focus-within:border-cyan-400 rounded-xl px-3 py-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Hasta</span>
                  <input
                    type="date"
                    aria-label="Fecha hasta"
                    value={periodTo}
                    min={periodFrom || undefined}
                    onChange={(e) => {
                      setPeriodPreset('custom');
                      setPeriodTo(e.target.value);
                    }}
                    className="bg-transparent text-sm font-mono font-semibold text-white focus:outline-none [color-scheme:dark] cursor-pointer"
                  />
                </label>

                {(periodFrom || periodTo || periodPreset !== 'all') && (
                  <button
                    type="button"
                    onClick={() => applyPeriodPreset('all')}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-amber-400/15 border border-amber-400/45 text-amber-200 hover:bg-amber-400/25 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Limpiar
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 py-8">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 rounded-xl bg-[#0D162B] border border-slate-800 animate-pulse" />
            ))}
          </div>
        ) : loadError || !payload ? (
          <div className="rounded-xl bg-[#0D162B] border border-rose-500/40 p-6 text-sm text-rose-200">
            {loadError || 'No fue posible cargar la información.'}
          </div>
        ) : (
          <>
            {/* Executive Critical Threshold Alert Notification Strip */}
            {unackedAlerts.length > 0 && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/45 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start sm:items-center gap-3">
                  <BellRing className="w-4 h-4 text-amber-300 shrink-0 mt-0.5 sm:mt-0" />
                  <div className="text-xs text-amber-100">
                    <span className="font-bold text-amber-300">
                      {unackedAlerts.length === 1
                        ? 'Alerta de Umbral Crítico:'
                        : `${unackedAlerts.length} Alertas Críticas Activas:`}
                    </span>{' '}
                    {unackedAlerts[0].message}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openConsole('alerts')}
                    className="px-3 py-1.5 rounded-lg bg-amber-400 text-[#070D1B] text-xs font-bold hover:bg-amber-300 cursor-pointer"
                  >
                    Ver en Consola
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickAckAlert(unackedAlerts[0].id)}
                    className="px-3 py-1.5 rounded-lg border border-amber-400/40 text-amber-200 text-xs hover:bg-amber-400/15 cursor-pointer"
                  >
                    {authToken ? 'Marcar atendida' : 'Atender'}
                  </button>
                </div>
              </div>
            )}

            {/* ==================== LÁMINA 1: RESUMEN EJECUTIVO ==================== */}
            {activeSheet === 1 && (
              <div className={isCompact ? 'space-y-4' : 'space-y-7'}>
                <div
                  className={
                    isCompact
                      ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3'
                      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5'
                  }
                >
                  <div className={`rounded-xl bg-[#0D162B] border border-slate-800/90 ${isCompact ? 'p-3.5' : 'p-6'}`}>
                    <div className="text-xs text-slate-400 mb-1">Cuentas y Seguidores</div>
                    <div
                      className={`${isCompact ? 'text-2xl' : 'text-3xl sm:text-4xl'} font-bold font-mono text-white tabular-nums`}
                    >
                      {payload.global_kpis.total_followers.toLocaleString('es-419')}
                    </div>
                    <div className="text-xs text-slate-400 mt-1.5 font-mono tabular-nums">
                      {payload.global_kpis.total_accounts} cuentas monitoreadas
                    </div>
                  </div>

                  <div className={`rounded-xl bg-[#0D162B] border border-slate-800/90 ${isCompact ? 'p-3.5' : 'p-6'}`}>
                    <div className="text-xs text-slate-400 mb-1">Interacciones y Me gusta</div>
                    <div
                      className={`${isCompact ? 'text-2xl' : 'text-3xl sm:text-4xl'} font-bold font-mono text-cyan-300 tabular-nums`}
                    >
                      {payload.global_kpis.total_interactions.toLocaleString('es-419')}
                    </div>
                    <div className="text-xs text-slate-400 mt-1.5 font-mono tabular-nums">
                      {payload.global_kpis.total_likes.toLocaleString('es-419')} me gusta · {payload.global_kpis.total_posts} posts
                    </div>
                  </div>

                  <div className={`rounded-xl bg-[#0D162B] border border-slate-800/90 ${isCompact ? 'p-3.5' : 'p-6'}`}>
                    <div className="text-xs text-slate-400 mb-1">
                      <IndicatorTooltip metric="ER" label="ER% Promedio Global" />
                    </div>
                    <div
                      className={`${isCompact ? 'text-2xl' : 'text-3xl sm:text-4xl'} font-bold font-mono text-emerald-400 tabular-nums`}
                    >
                      {payload.global_kpis.avg_er.toFixed(2)}%
                    </div>
                    <div className="text-xs font-mono mt-1.5 text-emerald-300 tabular-nums">
                      {payload.global_kpis.er_change_pts >= 0 ? '+' : ''}
                      {payload.global_kpis.er_change_pts} pts vs período previo
                    </div>
                  </div>

                  <div className={`rounded-xl bg-[#0D162B] border border-slate-800/90 ${isCompact ? 'p-3.5' : 'p-6'}`}>
                    <div className="text-xs text-slate-400 mb-1">
                      <IndicatorTooltip metric="PPI" label="Índice PPI Medio" />
                    </div>
                    <div
                      className={`${isCompact ? 'text-2xl' : 'text-3xl sm:text-4xl'} font-bold font-mono text-amber-300 tabular-nums`}
                    >
                      {payload.global_kpis.avg_ppi.toFixed(1)}
                    </div>
                    <div className="text-xs font-mono mt-1.5 text-amber-200 tabular-nums">
                      {payload.global_kpis.ppi_change_pts >= 0 ? '+' : ''}
                      {payload.global_kpis.ppi_change_pts} pts vs período previo
                    </div>
                  </div>

                  <div className={`rounded-xl bg-[#0D162B] border border-slate-800/90 ${isCompact ? 'p-3.5' : 'p-6'}`}>
                    <div className="text-xs text-slate-400 mb-1">Alcance Est. del Período</div>
                    <div
                      className={`${isCompact ? 'text-2xl' : 'text-3xl sm:text-4xl'} font-bold font-mono text-white tabular-nums`}
                    >
                      {payload.global_kpis.estimated_reach.toLocaleString('es-419')}
                    </div>
                    <div className="text-xs text-slate-400 mt-1.5 font-mono tabular-nums">
                      {payload.global_kpis.total_mentions_indexed} menciones indexadas
                    </div>
                  </div>
                </div>

                {/* Strict 24-Hour Executive Indicators Block (Independent of Global Date Filter) */}
                {payload.last_24h_summary && (() => {
                  const s24 = payload.last_24h_summary;
                  const postsDelta = s24.posts_count - s24.prev_24h_posts_count;
                  const interactionsDeltaPct =
                    s24.prev_24h_interactions > 0
                      ? Number(
                          (
                            ((s24.total_interactions - s24.prev_24h_interactions) /
                              s24.prev_24h_interactions) *
                            100
                          ).toFixed(1)
                        )
                      : 0;
                  const erDeltaPts = Number((s24.avg_er - s24.prev_24h_avg_er).toFixed(2));
                  return (
                    <section
                      aria-label="Indicadores ejecutivos de las últimas 24 horas"
                      className={`rounded-xl bg-[#0D162B] border border-cyan-500/35 ${isCompact ? 'p-4 space-y-3' : 'p-6 space-y-4'}`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-cyan-300 shrink-0" />
                          <h3 className="text-base font-semibold text-white">
                            Pulso Ejecutivo · Últimas 24 Horas
                          </h3>
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums">
                          <span>
                            {s24.window_start} → {s24.window_end}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-cyan-300">Independiente del selector global</span>
                        </div>
                      </div>

                      <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 ${isCompact ? 'gap-3' : 'gap-4'}`}>
                        <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-3' : 'p-4'}`}>
                          <div className="text-xs text-slate-400">Posts (24h)</div>
                          <div
                            className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold font-mono text-white tabular-nums mt-1`}
                          >
                            {s24.posts_count}
                          </div>
                          <div
                            className={`text-xs font-mono tabular-nums mt-1 ${
                              postsDelta >= 0 ? 'text-emerald-400' : 'text-amber-300'
                            }`}
                          >
                            {postsDelta >= 0 ? '+' : ''}
                            {postsDelta} vs 24h previas ({s24.prev_24h_posts_count})
                          </div>
                        </div>

                        <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-3' : 'p-4'}`}>
                          <div className="text-xs text-slate-400">Interacciones (24h)</div>
                          <div
                            className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold font-mono text-cyan-300 tabular-nums mt-1`}
                          >
                            {s24.total_interactions.toLocaleString('es-419')}
                          </div>
                          <div className="text-xs font-mono text-slate-400 tabular-nums mt-1">
                            {s24.likes.toLocaleString('es-419')} me gusta · {s24.comments.toLocaleString('es-419')} com.
                            {s24.prev_24h_interactions > 0 ? ` (${interactionsDeltaPct >= 0 ? '+' : ''}${interactionsDeltaPct}%)` : ''}
                          </div>
                        </div>

                        <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-3' : 'p-4'}`}>
                          <div className="text-xs text-slate-400">
                            <IndicatorTooltip metric="ER" label="ER% Promedio (24h)" />
                          </div>
                          <div
                            className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold font-mono text-emerald-400 tabular-nums mt-1`}
                          >
                            {s24.avg_er.toFixed(2)}%
                          </div>
                          <div
                            className={`text-xs font-mono tabular-nums mt-1 ${
                              erDeltaPts >= 0 ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                          >
                            {erDeltaPts >= 0 ? '+' : ''}
                            {erDeltaPts} pts vs 24h previas
                          </div>
                        </div>

                        <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-3' : 'p-4'}`}>
                          <div className="text-xs text-slate-400">Cuentas Activas y Líder (24h)</div>
                          <div
                            className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold font-mono text-amber-300 tabular-nums mt-1`}
                          >
                            {s24.active_accounts_count}{' '}
                            <span className="text-xs font-normal text-slate-400">actores</span>
                          </div>
                          <div className="text-xs font-mono text-slate-300 truncate mt-1">
                            {s24.top_post
                              ? `Top: ${s24.top_post.handle} (${s24.top_post.format} · ${s24.top_post.er_percent.toFixed(2)}%)`
                              : 'Sin publicaciones recientes en 24h'}
                          </div>
                        </div>
                      </div>
                    </section>
                  );
                })()}

                {/* Sync Channels & Top Leaders */}
                <div className={`grid grid-cols-1 lg:grid-cols-12 items-stretch ${isCompact ? 'gap-4' : 'gap-6'}`}>
                  <div
                    className={`lg:col-span-5 rounded-xl bg-[#0D162B] border border-slate-800/90 flex flex-col justify-between gap-4 ${
                      isCompact ? 'p-4' : 'p-6'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-4">
                        <h3 className="text-base font-semibold text-white">Estado de Canales de Ingesta</h3>
                        <button
                          type="button"
                          onClick={() => openConsole('ingest')}
                          className="text-xs font-medium text-cyan-300 hover:underline cursor-pointer"
                        >
                          Administrar Ingesta
                        </button>
                      </div>

                      <div className={isCompact ? 'space-y-2' : 'space-y-3.5'}>
                        <div className={`rounded-lg bg-[#070D1B] border border-slate-800 flex items-center justify-between ${isCompact ? 'p-2.5' : 'p-4'}`}>
                          <div>
                            <div className="text-xs font-semibold text-white">Escucha Abierta Gratuita ($0 · RSS / Noticias)</div>
                            <div className="text-[11px] text-slate-400">
                              Google News RSS y feeds públicos sin API de pago
                            </div>
                          </div>
                          <span className="text-xs font-mono text-emerald-400">
                            {payload.sync_status.free_sync_enabled ? 'Auto ($0)' : 'Listo ($0)'}
                          </span>
                        </div>

                        <div className={`rounded-lg bg-[#070D1B] border border-slate-800 flex items-center justify-between ${isCompact ? 'p-2.5' : 'p-4'}`}>
                          <div>
                            <div className="text-xs font-semibold text-white">Pegado Directo (Karma Free) · CSV / XLSX</div>
                            <div className="text-[11px] text-slate-400">Copia tu tabla gratuita o sube archivo</div>
                          </div>
                          <span className="text-xs font-mono text-emerald-400">Disponible</span>
                        </div>

                        <div className={`rounded-lg bg-[#070D1B] border border-slate-800 flex items-center justify-between ${isCompact ? 'p-2.5' : 'p-4'}`}>
                          <div>
                            <div className="text-xs font-semibold text-white">Webhook JSON / API Externa (Opcional)</div>
                            <div className="text-[11px] font-mono text-slate-400">POST /api/monitoring/ingest</div>
                          </div>
                          <span className="text-xs font-mono text-cyan-300">Activo</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-800 text-xs text-slate-400 flex items-center justify-between">
                      <span>Base de datos:</span>
                      <span className="font-mono text-slate-200">
                        {payload.storage_engine === 'supabase' ? 'Supabase PostgreSQL' : 'SQLite Local Persistente'}
                      </span>
                    </div>
                  </div>

                  <div className={`lg:col-span-7 rounded-xl bg-[#0D162B] border border-slate-800/90 ${isCompact ? 'p-4' : 'p-6'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                      <h3 className="text-base font-semibold text-white">Top 5 Actores de Mayor Tracción</h3>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => openConsole('accounts')}
                          className="text-xs font-medium text-emerald-300 hover:underline cursor-pointer"
                        >
                          Gestionar Cuentas y Redes
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSheet(2)}
                          className="text-xs font-medium text-cyan-300 hover:underline cursor-pointer"
                        >
                          Abrir Podio 3D
                        </button>
                      </div>
                    </div>

                    {isCompact ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400">
                              <th className="py-2 px-2">#</th>
                              <th className="py-2 px-2">Cuenta / Red</th>
                              <th className="py-2 px-2 text-right">Seguidores</th>
                              <th className="py-2 px-2 text-right">
                                <IndicatorTooltip metric="ER" label="ER%" align="right" />
                              </th>
                              <th className="py-2 px-2 text-right">
                                <IndicatorTooltip metric="PPI" label="PPI" align="right" />
                              </th>
                              <th className="py-2 px-2 text-right">Var. ER</th>
                            </tr>
                          </thead>
                          <tbody>
                            {payload.accounts.slice(0, 5).map((acc) => (
                              <tr key={acc.id} className="border-b border-slate-800/60 hover:bg-slate-900/50">
                                <td className="py-2 px-2 font-mono font-bold text-cyan-300">#{acc.rank}</td>
                                <td className="py-2 px-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-white">{acc.name}</span>
                                    <span className="text-[11px] font-mono text-slate-400">· {acc.network}</span>
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-400">{acc.handle}</div>
                                </td>
                                <td className="py-2 px-2 text-right font-mono text-slate-300 tabular-nums">
                                  {acc.followers.toLocaleString('es-419')}
                                </td>
                                <td className="py-2 px-2 text-right font-mono font-semibold text-cyan-300 tabular-nums">
                                  {acc.latest_er.toFixed(2)}%
                                </td>
                                <td className="py-2 px-2 text-right font-mono font-semibold text-amber-300 tabular-nums">
                                  {acc.latest_ppi.toFixed(1)}
                                </td>
                                <td className="py-2 px-2 text-right font-mono tabular-nums">
                                  <span className={acc.er_delta_pts >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                    {acc.er_delta_pts >= 0 ? '+' : ''}
                                    {acc.er_delta_pts.toFixed(2)} pts
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3.5">
                        {payload.accounts.slice(0, 5).map((acc) => (
                          <div
                            key={acc.id}
                            className="rounded-xl bg-[#070D1B] border border-slate-800/90 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1">
                                <span className="font-mono font-bold text-cyan-300">#{acc.rank}</span>
                                <span aria-hidden="true">·</span>
                                <span className={`font-mono ${getNetworkBadgeStyle(acc.network)} px-1.5 py-0.5 rounded border text-[10px]`}>
                                  {acc.network}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-slate-400">{acc.handle}</span>
                              </div>
                              <div className="text-sm sm:text-base font-bold text-white truncate">{acc.name}</div>
                            </div>

                            <div className="grid grid-cols-3 sm:flex sm:items-center gap-4 text-right font-mono tabular-nums shrink-0">
                              <div>
                                <div className="text-[10px] text-slate-400">Seguidores</div>
                                <div className="text-sm font-semibold text-slate-200">{acc.followers.toLocaleString('es-419')}</div>
                              </div>
                              <div>
                                <div className="text-[10px] text-slate-400">ER%</div>
                                <div className="text-sm font-bold text-cyan-300">{acc.latest_er.toFixed(2)}%</div>
                              </div>
                              <div>
                                <div className="text-[10px] text-slate-400">PPI</div>
                                <div className="text-sm font-bold text-amber-300">{acc.latest_ppi.toFixed(1)}</div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <DeepListeningPanel payload={payload} density={densityMode} />
              </div>
            )}

            {/* ==================== LÁMINA 2: PODIO 3D + TRAZADO SVG + SERIE TEMPORAL ==================== */}
            {activeSheet === 2 && (
              <div ref={lamina2Ref} className="relative space-y-5">
                {/* Animated SVG trace line connecting selected bottom card -> 3D step */}
                {beamCoords && (
                  <svg
                    className="pointer-events-none absolute inset-0 w-full h-full z-30 overflow-visible"
                    aria-hidden="true"
                  >
                    <defs>
                      <filter id="beam-glow">
                        <feGaussianBlur stdDeviation="2.5" result="blur" />
                        <feMerge>
                          <feMergeNode in="blur" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                    </defs>
                    <path
                      d={`M ${beamCoords.x1.toFixed(1)} ${beamCoords.y1.toFixed(1)} C ${beamCoords.x1.toFixed(1)} ${(
                        beamCoords.y1 - 90
                      ).toFixed(1)}, ${beamCoords.x2.toFixed(1)} ${(beamCoords.y2 + 90).toFixed(
                        1
                      )}, ${beamCoords.x2.toFixed(1)} ${beamCoords.y2.toFixed(1)}`}
                      fill="none"
                      stroke="#00F0FF"
                      strokeWidth="2.5"
                      strokeDasharray="8 6"
                      filter="url(#beam-glow)"
                      className="animate-beam-dash"
                    />
                    <circle cx={beamCoords.x1} cy={beamCoords.y1} r="5" fill="#00F0FF" />
                    <circle cx={beamCoords.x2} cy={beamCoords.y2} r="6.5" fill="none" stroke="#00F0FF" strokeWidth="2.5" />
                    <circle cx={beamCoords.x2} cy={beamCoords.y2} r="3" fill="#FFFFFF" />
                  </svg>
                )}

                {/* Top split: 3D Staircase + Plinth on Left, Detail + Synchronized SVG Time-Series on Right */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                  <div ref={stage3DWrapRef} className="xl:col-span-8">
                    <SpiralStaircase3D
                      accounts={payload.accounts}
                      selectedAccountId={selectedAccountId}
                      hoveredAccountId={hoveredAccountId}
                      onSelectAccount={handleSelectActorFromCard}
                      onHoverAccount={setHoveredAccountId}
                      onStepScreenPos={handleStepScreenPos}
                      pulseNonce={pulseNonce}
                    />
                  </div>

                  {/* Right Side Analytical Panel (Does NOT overlay the 3D canvas) */}
                  <div className="xl:col-span-4 flex flex-col justify-between gap-4">
                    {selectedAccount && (
                      <>
                        <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-5 space-y-4">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1">
                                <span className="font-mono text-cyan-300 font-semibold">Posición #{selectedAccount.rank}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${getNetworkBadgeStyle(
                                    selectedAccount.network
                                  )}`}
                                >
                                  {selectedAccount.network}
                                </span>
                                <span>{selectedAccount.category}</span>
                              </div>
                              <h2 className="text-lg font-bold text-white leading-snug">{selectedAccount.name}</h2>
                              <div className="text-xs font-mono text-slate-400 mt-0.5">
                                {selectedAccount.handle} · {selectedAccount.followers.toLocaleString('es-419')} seguidores
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div className="rounded-lg bg-[#070D1B] border border-slate-800 p-3">
                              <div className="text-[11px] text-slate-400">
                                <IndicatorTooltip metric="ER" label="ER% Ciclo" />
                              </div>
                              <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-0.5">
                                {selectedAccount.latest_er.toFixed(2)}%
                              </div>
                              <div
                                className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                                  selectedAccount.er_delta_pts >= 0 ? 'text-emerald-400' : 'text-amber-400'
                                }`}
                              >
                                {selectedAccount.er_delta_pts >= 0 ? '+' : ''}
                                {selectedAccount.er_delta_pts.toFixed(2)} pts ({selectedAccount.er_delta_pct >= 0 ? '+' : ''}
                                {selectedAccount.er_delta_pct}%)
                              </div>
                            </div>

                            <div className="rounded-lg bg-[#070D1B] border border-slate-800 p-3">
                              <div className="text-[11px] text-slate-400">
                                <IndicatorTooltip metric="PPI" label="PPI Actual" align="right" />
                              </div>
                              <div className="text-xl font-bold font-mono text-amber-300 tabular-nums mt-0.5">
                                {selectedAccount.latest_ppi.toFixed(1)}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                                Mes ant: {selectedAccount.prev_ppi.toFixed(1)} pts
                              </div>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                            <div>
                              <div className="text-slate-400 text-[11px]">Alcance Est.</div>
                              <div className="font-mono font-semibold text-cyan-300 tabular-nums">
                                {selectedAccount.estimated_reach.toLocaleString('es-419')}
                              </div>
                            </div>
                            <div>
                              <div className="text-slate-400 text-[11px]">Interacciones</div>
                              <div className="font-mono font-semibold text-white tabular-nums">
                                {(selectedAccount.total_likes + selectedAccount.total_comments).toLocaleString('es-419')}
                              </div>
                            </div>
                            <div>
                              <div className="text-slate-400 text-[11px]">Me gusta</div>
                              <div className="font-mono font-semibold text-white tabular-nums">
                                {selectedAccount.total_likes.toLocaleString('es-419')}
                              </div>
                            </div>
                            <div>
                              <div className="text-slate-400 text-[11px]">Posts · Líder</div>
                              <div className="font-mono font-semibold text-emerald-400 tabular-nums">
                                {selectedAccount.total_posts} · {selectedAccount.dominant_format}
                              </div>
                            </div>
                          </div>
                        </div>

                        <TimeSeriesChart
                          account={selectedAccount}
                          metric="er"
                          compact={isCompact}
                          showProjection
                          allowMetricToggle
                          isFilteredPeriod={payload.period?.is_filtered}
                        />
                      </>
                    )}
                  </div>
                </div>

                {/* Bottom Interactive Actor Cards Strip (Click launches SVG luminous beam to 3D step) */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Actores Medidos ({filteredLamina2Actors.length} · haz clic para proyectar haz luminoso al peldaño 3D)
                      </h3>
                      <span className="text-xs text-slate-400">
                        Ordenados de la cima (#1) a la base (#{payload.accounts.length}) · Todos editables en Consola
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['Todos', 'Medio Informativo', 'Comunidad', 'Institucional'] as const).map((seg) => (
                        <button
                          key={seg}
                          type="button"
                          onClick={() => setSegmentFilter(seg)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                            segmentFilter === seg
                              ? 'bg-cyan-400/20 border-cyan-400/50 text-cyan-200'
                              : 'bg-[#0D162B] border-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {seg}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => openConsole('accounts')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-400/15 border border-emerald-400/40 text-emerald-300 text-[11px] font-semibold hover:bg-emerald-400/25 cursor-pointer"
                      >
                        <Users className="w-3 h-3" />
                        Editar / Agregar
                      </button>
                    </div>
                  </div>

                  <div
                    className={
                      isCompact
                        ? 'grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7 gap-2'
                        : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4'
                    }
                  >
                    {filteredLamina2Actors.map((acc) => {
                      const isSel = acc.id === selectedAccountId;
                      return (
                        <button
                          key={acc.id}
                          ref={(el) => {
                            if (el) cardRefs.current.set(acc.id, el);
                            else cardRefs.current.delete(acc.id);
                          }}
                          type="button"
                          onClick={() => handleSelectActorFromCard(acc.id)}
                          onMouseEnter={() => setHoveredAccountId(acc.id)}
                          onMouseLeave={() => setHoveredAccountId(null)}
                          className={`text-left rounded-xl border transition-colors cursor-pointer ${
                            isCompact ? 'p-2.5' : 'p-4 sm:p-5'
                          } ${
                            isSel
                              ? 'bg-[#122647] border-cyan-400 shadow-lg'
                              : 'bg-[#0D162B] border-slate-800/90 hover:border-slate-600'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5 mb-1">
                            <span
                              className={`${isCompact ? 'text-xs' : 'text-sm'} font-mono font-bold ${
                                acc.rank === 1
                                  ? 'text-cyan-300'
                                  : acc.rank === 2
                                    ? 'text-emerald-400'
                                    : acc.rank === 3
                                      ? 'text-amber-300'
                                      : 'text-slate-400'
                              }`}
                            >
                              #{acc.rank}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[9px] font-mono ${getNetworkBadgeStyle(
                                acc.network
                              )}`}
                            >
                              {acc.network}
                            </span>
                          </div>
                          <div className={`${isCompact ? 'text-xs' : 'text-sm sm:text-base'} font-semibold text-white truncate`}>
                            {acc.name}
                          </div>
                          <div className={`${isCompact ? 'text-[10px]' : 'text-xs'} font-mono text-slate-400 truncate mt-0.5`}>
                            {acc.handle}
                          </div>
                          {!isCompact && (
                            <div className="text-xs text-slate-400 truncate mt-1">
                              {acc.followers.toLocaleString('es-419')} seg · {acc.dominant_format}
                            </div>
                          )}
                          <div
                            className={`${
                              isCompact ? 'mt-1.5 pt-1.5 text-[11px]' : 'mt-3 pt-2.5 text-xs sm:text-sm'
                            } border-t border-slate-800/80 flex items-center justify-between font-mono tabular-nums`}
                          >
                            <span className="text-cyan-300 font-semibold">ER {acc.latest_er.toFixed(2)}%</span>
                            <span className="text-amber-300 font-semibold">PPI {acc.latest_ppi.toFixed(1)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== LÁMINA 3: EFICIENCIA ALGORÍTMICA Y FORMATOS ==================== */}
            {activeSheet === 3 && (
              <div className={isCompact ? 'space-y-4' : 'space-y-7'}>
                <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 ${isCompact ? 'gap-3' : 'gap-6'}`}>
                  {payload.format_efficiency.map((fmt) => (
                    <div
                      key={fmt.format}
                      className={`rounded-xl bg-[#0D162B] border border-slate-800/90 space-y-3 ${isCompact ? 'p-3.5' : 'p-6'}`}
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-white">{fmt.format}</h3>
                        <span className="text-xs font-mono text-slate-400 tabular-nums">{fmt.share_percent}% del mix</span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-2.5' : 'p-3.5'}`}>
                          <div className="text-[11px] text-slate-400">
                            <IndicatorTooltip metric="ER" label="ER% Medio" />
                          </div>
                          <div className={`${isCompact ? 'text-lg' : 'text-2xl'} font-mono font-bold text-cyan-300 tabular-nums mt-0.5`}>
                            {fmt.avg_er.toFixed(2)}%
                          </div>
                        </div>
                        <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-2.5' : 'p-3.5'}`}>
                          <div className="text-[11px] text-slate-400">
                            <IndicatorTooltip metric="PPI" label="PPI Est." align="right" />
                          </div>
                          <div className={`${isCompact ? 'text-lg' : 'text-2xl'} font-mono font-bold text-amber-300 tabular-nums mt-0.5`}>
                            {fmt.avg_ppi.toFixed(1)}
                          </div>
                        </div>
                      </div>

                      <div className="text-xs text-slate-400 space-y-1 pt-2 border-t border-slate-800/80 font-mono tabular-nums">
                        <div className="flex justify-between">
                          <span>Publicaciones:</span>
                          <span className="text-slate-200">{fmt.total_posts}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Me gusta prom.:</span>
                          <span className="text-slate-200">{fmt.avg_likes.toLocaleString('es-419')}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Comentarios prom.:</span>
                          <span className="text-slate-200">{fmt.avg_comments.toLocaleString('es-419')}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Algorithmic Efficiency Matrix (ER% vs PPI SVG Scatter + Format Leaderboard) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                  <div className="lg:col-span-7 rounded-xl bg-[#0D162B] border border-slate-800/90 p-5">
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <h3 className="text-base font-semibold text-white flex items-center gap-2">
                        Matriz de Eficiencia Algorítmica:
                        <IndicatorTooltip metric="ER" label="ER%" /> vs <IndicatorTooltip metric="PPI" label="PPI" />
                      </h3>
                      <span className="text-xs text-slate-400">Cada punto representa un actor monitoreado</span>
                    </div>

                    <svg viewBox="0 0 640 310" className="w-full h-auto" role="img" aria-label="Dispersión ER% vs PPI">
                      {[0, 1, 2, 3, 4].map((i) => {
                        const y = 30 + i * 60;
                        const ppiTick = 100 - i * 25;
                        return (
                          <g key={i}>
                            <line x1="56" y1={y} x2="610" y2={y} stroke="rgba(148,163,184,0.12)" />
                            <text x="46" y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                              {ppiTick}
                            </text>
                          </g>
                        );
                      })}
                      {[0, 1, 2, 3, 4, 5].map((erTick) => {
                        const maxScatterEr = Math.max(4.5, ...payload.accounts.map((a) => a.latest_er));
                        const x = 56 + (erTick / maxScatterEr) * 554;
                        if (x > 615) return null;
                        return (
                          <g key={erTick}>
                            <line x1={x} y1="30" x2={x} y2="270" stroke="rgba(148,163,184,0.12)" />
                            <text x={x} y="292" textAnchor="middle" className="fill-slate-400 text-[10px] font-mono">
                              {erTick.toFixed(1)}%
                            </text>
                          </g>
                        );
                      })}

                      {payload.accounts.map((acc) => {
                        const maxScatterEr = Math.max(4.5, ...payload.accounts.map((a) => a.latest_er));
                        const x = Math.max(66, Math.min(595, 56 + (acc.latest_er / maxScatterEr) * 554));
                        const y = Math.max(35, Math.min(265, 30 + ((100 - acc.latest_ppi) / 100) * 240));
                        const color = acc.rank === 1 ? '#00F0FF' : acc.rank <= 3 ? '#10B981' : '#F59E0B';
                        return (
                          <g key={acc.id}>
                            <circle cx={x} cy={y} r="6.5" fill={color} fillOpacity="0.25" stroke={color} strokeWidth="2" />
                            {acc.rank <= 12 && (
                              <text x={x + 10} y={y + 3} className="fill-slate-200 text-[10px] font-medium">
                                #{acc.rank} {acc.handle}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  <div className="lg:col-span-5 rounded-xl bg-[#0D162B] border border-slate-800/90 p-5">
                    <h3 className="text-base font-semibold text-white mb-4">Piezas Líderes por Formato</h3>
                    <div className="space-y-3">
                      {payload.format_efficiency.map((fmt) =>
                        fmt.top_post ? (
                          <div key={fmt.format} className="rounded-lg bg-[#070D1B] border border-slate-800 p-3.5">
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="font-semibold text-cyan-300">
                                {fmt.format} · {fmt.top_post.handle}
                              </span>
                              <span className="font-mono text-emerald-400 tabular-nums">
                                ER {fmt.top_post.er_percent.toFixed(2)}%
                              </span>
                            </div>
                            <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">{fmt.top_post.caption}</p>
                          </div>
                        ) : null
                      )}
                    </div>
                  </div>
                </div>

                {/* Format Attribution Analysis & Comparative Radar Chart */}
                <FormatAttributionRadar
                  formatEfficiency={payload.format_efficiency}
                  accounts={payload.accounts}
                  posts={payload.posts}
                />
              </div>
            )}

            {/* ==================== LÁMINA 4: DUELO COMPARATIVO CONFIGURABLE ==================== */}
            {activeSheet === 4 && duelActorA && duelActorB && (
              <div className="space-y-6">
                {/* Selector bar */}
                <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-cyan-300 font-semibold mb-1.5">Actor A (Referencia)</label>
                    <select
                      value={duelActorA.id}
                      onChange={(e) => setDuelActorAId(Number(e.target.value))}
                      className="w-full rounded-lg bg-[#070D1B] border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-400"
                    >
                      {payload.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          [{a.network}] #{a.rank} · {a.name} ({a.handle})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-amber-300 font-semibold mb-1.5">Actor B (Contraparte)</label>
                    <select
                      value={duelActorB.id}
                      onChange={(e) => setDuelActorBId(Number(e.target.value))}
                      className="w-full rounded-lg bg-[#070D1B] border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-400"
                    >
                      {payload.accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          [{a.network}] #{a.rank} · {a.name} ({a.handle})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Head-to-head comparison metrics */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-5">
                    <div className="text-xs text-slate-400 mb-3">
                      <IndicatorTooltip metric="ER" label="Diferencial en Tasa de Interacción (ER%)" />
                    </div>
                    <div className="flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-2xl font-bold text-cyan-300">{duelActorA.latest_er.toFixed(2)}%</span>
                      <span className="text-xs text-slate-400">vs</span>
                      <span className="text-2xl font-bold text-amber-300">{duelActorB.latest_er.toFixed(2)}%</span>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-800 text-xs font-mono text-slate-300 tabular-nums">
                      Brecha: {(duelActorA.latest_er - duelActorB.latest_er) >= 0 ? '+' : ''}
                      {(duelActorA.latest_er - duelActorB.latest_er).toFixed(2)} pts a favor de{' '}
                      {duelActorA.latest_er >= duelActorB.latest_er ? duelActorA.handle : duelActorB.handle}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-5">
                    <div className="text-xs text-slate-400 mb-3">
                      <IndicatorTooltip metric="PPI" label="Diferencial en Índice PPI" />
                    </div>
                    <div className="flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-2xl font-bold text-cyan-300">{duelActorA.latest_ppi.toFixed(1)}</span>
                      <span className="text-xs text-slate-400">vs</span>
                      <span className="text-2xl font-bold text-amber-300">{duelActorB.latest_ppi.toFixed(1)}</span>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-800 text-xs font-mono text-slate-300 tabular-nums">
                      Brecha: {(duelActorA.latest_ppi - duelActorB.latest_ppi) >= 0 ? '+' : ''}
                      {(duelActorA.latest_ppi - duelActorB.latest_ppi).toFixed(1)} pts PPI
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-5">
                    <div className="text-xs text-slate-400 mb-3">Comunidad y Volumen</div>
                    <div className="flex items-baseline justify-between font-mono tabular-nums">
                      <span className="text-xl font-bold text-cyan-300">
                        {duelActorA.followers.toLocaleString('es-419')}
                      </span>
                      <span className="text-xs text-slate-400">vs</span>
                      <span className="text-xl font-bold text-amber-300">
                        {duelActorB.followers.toLocaleString('es-419')}
                      </span>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-800 text-xs text-slate-300 flex justify-between">
                      <span>Formato líder A: {duelActorA.dominant_format}</span>
                      <span>B: {duelActorB.dominant_format}</span>
                    </div>
                  </div>
                </div>

                {/* Synchronized Dual Time-Series */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <TimeSeriesChart
                    account={duelActorA}
                    metric="er"
                    allowMetricToggle
                    isFilteredPeriod={payload.period?.is_filtered}
                  />
                  <TimeSeriesChart
                    account={duelActorB}
                    metric="er"
                    allowMetricToggle
                    isFilteredPeriod={payload.period?.is_filtered}
                  />
                </div>

                {/* Performance Heatmap: Hourly Interaction Intensity (Actor A vs B) */}
                <PerformanceHeatmap
                  actorA={duelActorA}
                  actorB={duelActorB}
                  posts={payload.posts}
                  accounts={payload.accounts}
                />

                {/* Format Mix Duel */}
                <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-5">
                  <h3 className="text-base font-semibold text-white mb-4">Desempeño por Formato en Duelo</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {(['Reel', 'Video', 'Carrusel', 'Imagen'] as PostFormat[]).map((fmt) => {
                      const aFmt = duelActorA.format_breakdown.find((f) => f.format === fmt);
                      const bFmt = duelActorB.format_breakdown.find((f) => f.format === fmt);
                      return (
                        <div key={fmt} className="rounded-lg bg-[#070D1B] border border-slate-800 p-3.5 space-y-2">
                          <div className="text-xs font-semibold text-white">{fmt}</div>
                          <div className="flex justify-between text-xs font-mono tabular-nums">
                            <span className="text-cyan-300">{duelActorA.handle}</span>
                            <span className="text-white">{aFmt?.avg_er.toFixed(2)}% ({aFmt?.count ?? 0})</span>
                          </div>
                          <div className="flex justify-between text-xs font-mono tabular-nums">
                            <span className="text-amber-300">{duelActorB.handle}</span>
                            <span className="text-white">{bFmt?.avg_er.toFixed(2)}% ({bFmt?.count ?? 0})</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== LÁMINA 5: RANKING COMPLETO + GLOSARIO + RED SEMÁNTICA ==================== */}
            {activeSheet === 5 && (
              <div className="space-y-6">
                {/* Filter & Quick Access Bar */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#0D162B] border border-slate-800/90 p-4">
                  <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
                    <div className="relative flex-1 min-w-[220px] max-w-md">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filtrar por cuenta, @handle, red o área..."
                        className="w-full rounded-lg bg-[#070D1B] border border-slate-700 pl-9 pr-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                      />
                    </div>

                    <select
                      value={networkFilter}
                      onChange={(e) => setNetworkFilter(e.target.value)}
                      className="rounded-lg bg-[#070D1B] border border-slate-700 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
                    >
                      <option value="Todas">Todas las redes ({payload.accounts.length})</option>
                      {Array.from(new Set([...NETWORK_OPTIONS, ...payload.accounts.map((a) => a.network)])).map((net) => (
                        <option key={net} value={net}>
                          {net} ({payload.accounts.filter((a) => a.network === net).length})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openConsole('accounts')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-400/15 border border-emerald-400/40 text-emerald-300 text-xs font-semibold hover:bg-emerald-400/25 cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Cuentas y Redes
                    </button>
                    <button
                      type="button"
                      onClick={() => openConsole('terms')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-400/15 border border-cyan-400/40 text-cyan-300 text-xs font-semibold hover:bg-cyan-400/25 cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Áreas y Términos
                    </button>
                    <button
                      type="button"
                      onClick={() => openConsole('ingest')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#070D1B] border border-slate-700 text-slate-200 text-xs font-medium hover:border-slate-500 cursor-pointer"
                    >
                      <Database className="w-3.5 h-3.5 text-emerald-400" />
                      Ingesta CSV / Webhook
                    </button>
                  </div>
                </div>

                {/* Complete Sortable Ranking: Dense Table (Compacto) vs Large Executive Cards (Ejecutivo) */}
                {isCompact ? (
                  <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 bg-[#070D1B] text-slate-400">
                            <th className="py-2.5 px-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setSortBy('rank');
                                  setSortDir((d) => (sortBy === 'rank' && d === 'asc' ? 'desc' : 'asc'));
                                }}
                                className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                              >
                                Posición <ArrowDownUp className="w-3 h-3" />
                              </button>
                            </th>
                            <th className="py-2.5 px-3">Actor / Categoría</th>
                            <th className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setSortBy('followers');
                                  setSortDir((d) => (sortBy === 'followers' && d === 'desc' ? 'asc' : 'desc'));
                                }}
                                className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                              >
                                Seguidores <ArrowDownUp className="w-3 h-3" />
                              </button>
                            </th>
                            <th className="py-2.5 px-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSortBy('er');
                                    setSortDir((d) => (sortBy === 'er' && d === 'desc' ? 'asc' : 'desc'));
                                  }}
                                  className="hover:text-white cursor-pointer"
                                >
                                  ER%
                                </button>
                                <IndicatorTooltip metric="ER" align="right" />
                              </div>
                            </th>
                            <th className="py-2.5 px-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSortBy('ppi');
                                    setSortDir((d) => (sortBy === 'ppi' && d === 'desc' ? 'asc' : 'desc'));
                                  }}
                                  className="hover:text-white cursor-pointer"
                                >
                                  PPI
                                </button>
                                <IndicatorTooltip metric="PPI" align="right" />
                              </div>
                            </th>
                            <th className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setSortBy('delta');
                                  setSortDir((d) => (sortBy === 'delta' && d === 'desc' ? 'asc' : 'desc'));
                                }}
                                className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
                              >
                                Variación ER% <ArrowDownUp className="w-3 h-3" />
                              </button>
                            </th>
                            <th className="py-2.5 px-3">Formato Líder</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredRanking.map((acc: RankedAccount) => (
                            <tr
                              key={acc.id}
                              onClick={() => {
                                setSelectedAccountId(acc.id);
                                setActiveSheet(2);
                                setPulseNonce((n) => n + 1);
                              }}
                              className="border-b border-slate-800/60 hover:bg-slate-900/60 cursor-pointer transition-colors"
                            >
                              <td className="py-2 px-3 font-mono font-bold text-cyan-300">#{acc.rank}</td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-white">{acc.name}</span>
                                  <span className="font-mono text-[11px] text-slate-400">· {acc.network}</span>
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  <span className="font-mono">{acc.handle}</span> · {acc.category}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-300 tabular-nums">
                                {acc.followers.toLocaleString('es-419')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-semibold text-cyan-300 tabular-nums">
                                {acc.latest_er.toFixed(2)}%
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-semibold text-amber-300 tabular-nums">
                                {acc.latest_ppi.toFixed(1)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                <span
                                  className={`inline-flex items-center gap-1 ${
                                    acc.er_delta_pts >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  {acc.er_delta_pts >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                                  {acc.er_delta_pts >= 0 ? '+' : ''}
                                  {acc.er_delta_pts.toFixed(2)} pts ({acc.er_delta_pct >= 0 ? '+' : ''}
                                  {acc.er_delta_pct}%)
                                </span>
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-300">{acc.dominant_format}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span>Ordenar tarjetas por:</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            ['rank', 'Posición'],
                            ['ppi', 'PPI'],
                            ['er', 'ER%'],
                            ['followers', 'Seguidores'],
                            ['delta', 'Variación'],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              setSortBy(key);
                              setSortDir((d) =>
                                sortBy === key ? (d === 'asc' ? 'desc' : 'asc') : key === 'rank' ? 'asc' : 'desc'
                              );
                            }}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                              sortBy === key
                                ? 'bg-cyan-400/20 border-cyan-400/50 text-cyan-200 font-semibold'
                                : 'bg-[#0D162B] border-slate-800 text-slate-300 hover:text-white'
                            }`}
                          >
                            {label}
                            <ArrowDownUp className="w-3 h-3" />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                      {filteredRanking.map((acc: RankedAccount) => (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => {
                            setSelectedAccountId(acc.id);
                            setActiveSheet(2);
                            setPulseNonce((n) => n + 1);
                          }}
                          className="text-left rounded-xl bg-[#0D162B] border border-slate-800/90 hover:border-cyan-400/60 p-5 sm:p-6 space-y-4 transition-colors cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-1">
                                <span className="font-mono font-bold text-cyan-300">#{acc.rank}</span>
                                <span aria-hidden="true">·</span>
                                <span className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${getNetworkBadgeStyle(acc.network)}`}>
                                  {acc.network}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{acc.category}</span>
                              </div>
                              <h3 className="text-base sm:text-lg font-bold text-white leading-snug truncate">{acc.name}</h3>
                              <div className="text-xs font-mono text-slate-400 mt-0.5">{acc.handle}</div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div className="rounded-lg bg-[#070D1B] border border-slate-800 p-3.5">
                              <div className="text-[11px] text-slate-400">Tasa ER%</div>
                              <div className="text-xl font-bold font-mono text-cyan-300 tabular-nums mt-0.5">
                                {acc.latest_er.toFixed(2)}%
                              </div>
                            </div>
                            <div className="rounded-lg bg-[#070D1B] border border-slate-800 p-3.5">
                              <div className="text-[11px] text-slate-400">Índice PPI</div>
                              <div className="text-xl font-bold font-mono text-amber-300 tabular-nums mt-0.5">
                                {acc.latest_ppi.toFixed(1)}
                              </div>
                            </div>
                          </div>

                          <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                            <span className="text-slate-300">
                              {acc.followers.toLocaleString('es-419')} seg · {acc.dominant_format}
                            </span>
                            <span className={acc.er_delta_pts >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                              {acc.er_delta_pts >= 0 ? '+' : ''}
                              {acc.er_delta_pts.toFixed(2)} pts
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Methodological Glossary + Time-Series */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                  <div className="lg:col-span-7">
                    <MethodologyGlossaryPanel />
                  </div>
                  <div className="lg:col-span-5">
                    {selectedAccount && (
                      <TimeSeriesChart
                        account={selectedAccount}
                        metric="ppi"
                        allowMetricToggle
                        isFilteredPeriod={payload.period?.is_filtered}
                      />
                    )}
                  </div>
                </div>

                {/* Semantic Network Cloud */}
                <SemanticNetworkView graph={payload.semantic_graph} terms={payload.terms} />
              </div>
            )}
          </>
        )}
      </main>

      {/* Protected Terms Console, Multi-Channel Ingestion & Audit Log Modal */}
      {payload && (
        <>
          <TermsAndIngestDrawer
            open={drawerOpen}
            initialTab={drawerTab}
            onClose={() => setDrawerOpen(false)}
            payload={payload}
            authToken={authToken}
            authRole={authRole}
            onAuthSuccess={(tok, role) => {
              setAuthToken(tok);
              setAuthRole(role);
            }}
            onLogout={() => {
              setAuthToken(null);
              setAuthRole(null);
            }}
            onRefreshDashboard={fetchDashboard}
            activePeriod={periodFrom && periodTo ? `${periodFrom}_${periodTo}` : undefined}
          />
          <AnalyticsCopilotDrawer
            open={copilotOpen}
            onClose={() => setCopilotOpen(false)}
            geminiConfigured={payload.sync_status.gemini_configured}
          />
        </>
      )}
    </div>
  );
}
