import { useMemo, useState } from 'react';
import { Radar, Users } from 'lucide-react';
import type { FormatEfficiencySummary, PostFormat, PostRecord, RankedAccount } from '../types/intel.ts';

interface FormatAttributionRadarProps {
  formatEfficiency: FormatEfficiencySummary[];
  accounts: RankedAccount[];
  posts: PostRecord[];
}

interface FormatAttributionStats {
  format: PostFormat;
  color: string;
  fillRgba: string;
  accountsCount: number;
  followersReached: number;
  avgFollowersPerAccount: number;
  totalPosts: number;
  sharePercent: number;
  avgEr: number;
  avgPpi: number;
  avgInteractions: number;
  pearsonR: number;
  correlationLabel: string;
  topReachActor: string;
}

const FORMAT_STYLE: Record<PostFormat, { color: string; fillRgba: string }> = {
  Reel: { color: '#00F0FF', fillRgba: 'rgba(0, 240, 255, 0.20)' },
  Video: { color: '#F59E0B', fillRgba: 'rgba(245, 158, 11, 0.18)' },
  Carrusel: { color: '#10B981', fillRgba: 'rgba(16, 185, 129, 0.18)' },
  Imagen: { color: '#C084FC', fillRgba: 'rgba(192, 132, 252, 0.16)' },
};

const RADAR_AXES = [
  { key: 'followers', label: 'Seguidores Alcanzados' },
  { key: 'avgReach', label: 'Alcance / Cuenta' },
  { key: 'correlation', label: 'Correlación (r)' },
  { key: 'er', label: 'Eficiencia ER%' },
  { key: 'ppi', label: 'Índice PPI' },
  { key: 'volume', label: 'Cuota de Mix' },
] as const;

type AxisKey = (typeof RADAR_AXES)[number]['key'];

function computePearson(xs: number[], ys: number[]): number {
  if (xs.length < 2) return 0;
  const n = xs.length;
  const meanX = xs.reduce((s, v) => s + v, 0) / n;
  const meanY = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 <= 1e-9 || dy2 <= 1e-9) return 0;
  return Math.max(-1, Math.min(1, num / Math.sqrt(dx2 * dy2)));
}

function classifyCorrelation(r: number): string {
  const abs = Math.abs(r);
  const dir = r >= 0 ? 'positiva' : 'inversa';
  if (abs >= 0.7) return `Fuerte ${dir}`;
  if (abs >= 0.4) return `Moderada ${dir}`;
  if (abs >= 0.15) return `Débil ${dir}`;
  return 'Neutra';
}

export function FormatAttributionRadar({
  formatEfficiency,
  accounts,
  posts,
}: FormatAttributionRadarProps) {
  const [activeFormats, setActiveFormats] = useState<PostFormat[]>(['Reel', 'Video', 'Carrusel']);
  const [hoveredFormat, setHoveredFormat] = useState<PostFormat | null>(null);
  const [hoveredAxis, setHoveredAxis] = useState<AxisKey | null>(null);

  const statsList = useMemo<FormatAttributionStats[]>(() => {
    const orderedFormats: PostFormat[] = ['Reel', 'Video', 'Carrusel', 'Imagen'];

    return orderedFormats.map((fmt) => {
      const eff = formatEfficiency.find((f) => f.format === fmt);
      const matchingPairs = accounts
        .map((acc) => {
          const breakdown = acc.format_breakdown.find((b) => b.format === fmt);
          const fmtPosts = posts.filter((p) => p.account_id === acc.id && p.format === fmt);
          const count = breakdown?.count ?? fmtPosts.length;
          const avgInt =
            breakdown && breakdown.count > 0
              ? breakdown.avg_likes + breakdown.avg_comments
              : fmtPosts.length > 0
                ? fmtPosts.reduce((s, p) => s + p.likes + p.comments, 0) / fmtPosts.length
                : 0;
          return { acc, count, avgInt };
        })
        .filter((item) => (posts.length > 0 ? item.count > 0 : item.acc.dominant_format === fmt));

      const followersReached = matchingPairs.reduce((s, item) => s + item.acc.followers, 0);
      const avgFollowersPerAccount =
        matchingPairs.length > 0 ? Math.round(followersReached / matchingPairs.length) : 0;

      const pearsonRaw = computePearson(
        matchingPairs.map((m) => m.acc.followers),
        matchingPairs.map((m) => m.avgInt)
      );
      const pearsonR = Number(pearsonRaw.toFixed(2));
      const topReachActor =
        [...matchingPairs].sort((a, b) => b.acc.followers - a.acc.followers)[0]?.acc.handle ?? '—';

      const style = FORMAT_STYLE[fmt];
      return {
        format: fmt,
        color: style.color,
        fillRgba: style.fillRgba,
        accountsCount: matchingPairs.length,
        followersReached,
        avgFollowersPerAccount,
        totalPosts: eff?.total_posts ?? 0,
        sharePercent: eff?.share_percent ?? 0,
        avgEr: eff?.avg_er ?? 0,
        avgPpi: eff?.avg_ppi ?? 0,
        avgInteractions: (eff?.avg_likes ?? 0) + (eff?.avg_comments ?? 0),
        pearsonR,
        correlationLabel: classifyCorrelation(pearsonR),
        topReachActor,
      };
    });
  }, [formatEfficiency, accounts, posts]);

  const toggleFormat = (fmt: PostFormat) => {
    setActiveFormats((prev) => {
      if (prev.includes(fmt)) {
        return prev.length > 1 ? prev.filter((f) => f !== fmt) : prev;
      }
      return [...prev, fmt];
    });
  };

  // Normalization ceilings across all formats for fair radar comparison
  const maxFollowers = Math.max(1, ...statsList.map((s) => s.followersReached));
  const maxAvgReach = Math.max(1, ...statsList.map((s) => s.avgFollowersPerAccount));
  const maxEr = Math.max(0.5, ...statsList.map((s) => s.avgEr));
  const maxPpi = Math.max(10, ...statsList.map((s) => s.avgPpi));
  const maxShare = Math.max(1, ...statsList.map((s) => s.sharePercent));

  const getNormalizedAxisValue = (stat: FormatAttributionStats, axis: AxisKey): number => {
    switch (axis) {
      case 'followers':
        return Math.round((stat.followersReached / maxFollowers) * 100);
      case 'avgReach':
        return Math.round((stat.avgFollowersPerAccount / maxAvgReach) * 100);
      case 'correlation':
        return Math.max(8, Math.min(100, Math.round(((stat.pearsonR + 1) / 2) * 100)));
      case 'er':
        return Math.round((stat.avgEr / maxEr) * 100);
      case 'ppi':
        return Math.round((stat.avgPpi / maxPpi) * 100);
      case 'volume':
        return Math.round((stat.sharePercent / maxShare) * 100);
    }
  };

  // Radar geometry
  const svgW = 460;
  const svgH = 360;
  const cx = 230;
  const cy = 180;
  const radius = 114;
  const axisCount = RADAR_AXES.length;

  const angleForAxis = (idx: number) => (-Math.PI / 2) + (idx * 2 * Math.PI) / axisCount;
  const pointAt = (idx: number, pct: number) => {
    const angle = angleForAxis(idx);
    const r = (pct / 100) * radius;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  const visibleStats = statsList.filter((s) => activeFormats.includes(s.format));
  const topFollowersFormat = [...statsList].sort((a, b) => b.followersReached - a.followersReached)[0];
  const topCorrFormat = [...statsList].sort((a, b) => b.pearsonR - a.pearsonR)[0];

  const activeAxisMeta = hoveredAxis ? RADAR_AXES.find((a) => a.key === hoveredAxis) : null;

  return (
    <section className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-5 space-y-5">
      {/* Header + Format Toggles */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <Radar className="w-4 h-4 text-cyan-300 shrink-0" />
            Análisis de Atribución de Formato · Correlación con Seguidores Alcanzados
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Gráfico de radar comparativo que evalúa el alcance de seguidores, la eficiencia algorítmica y el coeficiente de correlación (r) entre tamaño de audiencia e interacciones por formato.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Formatos en radar">
          {statsList.map((st) => {
            const active = activeFormats.includes(st.format);
            return (
              <button
                key={st.format}
                type="button"
                onClick={() => toggleFormat(st.format)}
                onMouseEnter={() => setHoveredFormat(st.format)}
                onMouseLeave={() => setHoveredFormat(null)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#070D1B] border-slate-600 text-white'
                    : 'bg-[#070D1B]/50 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block shrink-0"
                  style={{ backgroundColor: active ? st.color : 'rgba(148,163,184,0.35)' }}
                />
                {st.format}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left: Comparative SVG Radar Chart */}
        <div className="lg:col-span-6 rounded-lg bg-[#070D1B] border border-slate-800 p-4 flex flex-col items-center">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="w-full max-w-[460px] h-auto overflow-visible"
            role="img"
            aria-label="Gráfico de radar comparativo de atribución por formato"
          >
            {/* Concentric polygon rings (25%, 50%, 75%, 100%) */}
            {[25, 50, 75, 100].map((level) => {
              const pts = RADAR_AXES.map((_, idx) => {
                const p = pointAt(idx, level);
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              }).join(' ');
              return (
                <g key={level}>
                  <polygon
                    points={pts}
                    fill="none"
                    stroke="rgba(148,163,184,0.16)"
                    strokeWidth={level === 100 ? '1.3' : '1'}
                    strokeDasharray={level < 100 ? '3 3' : undefined}
                  />
                  <text
                    x={cx + 4}
                    y={cy - (level / 100) * radius + 10}
                    className="fill-slate-500 text-[9px] font-mono"
                  >
                    {level}
                  </text>
                </g>
              );
            })}

            {/* Radial spokes + clickable/hoverable axis labels */}
            {RADAR_AXES.map((axis, idx) => {
              const outer = pointAt(idx, 100);
              const labelPos = pointAt(idx, 121);
              const cosA = Math.cos(angleForAxis(idx));
              const textAnchor =
                Math.abs(cosA) < 0.2 ? 'middle' : cosA > 0 ? 'start' : 'end';
              const isAxisHovered = hoveredAxis === axis.key;
              return (
                <g
                  key={axis.key}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredAxis(axis.key)}
                  onMouseLeave={() => setHoveredAxis(null)}
                >
                  <line
                    x1={cx}
                    y1={cy}
                    x2={outer.x}
                    y2={outer.y}
                    stroke={isAxisHovered ? 'rgba(0, 240, 255, 0.55)' : 'rgba(148,163,184,0.18)'}
                    strokeWidth={isAxisHovered ? '1.6' : '1'}
                  />
                  <text
                    x={labelPos.x}
                    y={labelPos.y + 3}
                    textAnchor={textAnchor}
                    className={`text-[11px] font-medium transition-colors ${
                      isAxisHovered ? 'fill-cyan-300 font-semibold' : 'fill-slate-300'
                    }`}
                  >
                    {axis.label}
                  </text>
                </g>
              );
            })}

            {/* Overlaid Format Polygons */}
            {visibleStats.map((st) => {
              const isHighlighted = hoveredFormat === null || hoveredFormat === st.format;
              const vertices = RADAR_AXES.map((axis, idx) => {
                const score = getNormalizedAxisValue(st, axis.key);
                return { ...pointAt(idx, score), score, axis: axis.key };
              });
              const polyPoints = vertices.map((v) => `${v.x.toFixed(1)},${v.y.toFixed(1)}`).join(' ');

              return (
                <g
                  key={st.format}
                  onMouseEnter={() => setHoveredFormat(st.format)}
                  onMouseLeave={() => setHoveredFormat(null)}
                  className="cursor-pointer"
                >
                  <polygon
                    points={polyPoints}
                    fill={st.fillRgba}
                    fillOpacity={isHighlighted ? 1 : 0.22}
                    stroke={st.color}
                    strokeOpacity={isHighlighted ? 1 : 0.3}
                    strokeWidth={hoveredFormat === st.format ? '2.8' : '2'}
                    strokeLinejoin="round"
                  />
                  {vertices.map((v) => (
                    <circle
                      key={`${st.format}-${v.axis}`}
                      cx={v.x}
                      cy={v.y}
                      r={hoveredFormat === st.format || hoveredAxis === v.axis ? 4.4 : 3.2}
                      fill="#070D1B"
                      stroke={st.color}
                      strokeOpacity={isHighlighted ? 1 : 0.35}
                      strokeWidth="2"
                    />
                  ))}
                </g>
              );
            })}
          </svg>

          {/* Interactive Axis Readout Strip */}
          <div className="w-full pt-2.5 mt-1 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
            <span className="text-slate-400">
              {activeAxisMeta ? `${activeAxisMeta.label}:` : 'Índice normalizado (0–100):'}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {visibleStats.map((st) => {
                const val = activeAxisMeta
                  ? getNormalizedAxisValue(st, activeAxisMeta.key)
                  : Math.round(
                      RADAR_AXES.reduce((s, a) => s + getNormalizedAxisValue(st, a.key), 0) /
                        RADAR_AXES.length
                    );
                return (
                  <span key={st.format} style={{ color: st.color }} className="font-semibold">
                    {st.format} {val}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Format Attribution & Follower Volume Breakdown */}
        <div className="lg:col-span-6 space-y-3">
          {statsList.map((st) => {
            const isActive = activeFormats.includes(st.format);
            const reachPct = Math.round((st.followersReached / maxFollowers) * 100);
            return (
              <div
                key={st.format}
                onMouseEnter={() => setHoveredFormat(st.format)}
                onMouseLeave={() => setHoveredFormat(null)}
                className={`rounded-lg border p-3.5 transition-colors ${
                  hoveredFormat === st.format
                    ? 'bg-[#070D1B] border-slate-600'
                    : isActive
                      ? 'bg-[#070D1B] border-slate-800'
                      : 'bg-[#070D1B]/50 border-slate-800/60 opacity-65'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className="w-2.5 h-2.5 rounded-sm inline-block shrink-0"
                      style={{ backgroundColor: st.color }}
                    />
                    <span className="text-sm font-bold text-white">{st.format}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-400 font-mono tabular-nums">
                      {st.accountsCount} cuentas · {st.totalPosts} posts ({st.sharePercent}%)
                    </span>
                  </div>

                  <div className="text-xs font-mono tabular-nums text-slate-300">
                    Correlación:{' '}
                    <span className="font-bold" style={{ color: st.color }}>
                      r = {st.pearsonR >= 0 ? `+${st.pearsonR.toFixed(2)}` : st.pearsonR.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Reached Followers Progress Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-slate-400 inline-flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      Seguidores alcanzados:
                    </span>
                    <span className="text-white font-semibold">
                      {st.followersReached.toLocaleString('es-419')}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(4, reachPct)}%`,
                        backgroundColor: st.color,
                      }}
                    />
                  </div>
                </div>

                <div className="mt-2.5 pt-2 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
                  <span>
                    Prom./cuenta:{' '}
                    <span className="text-slate-200">{st.avgFollowersPerAccount.toLocaleString('es-419')}</span>
                  </span>
                  <span>
                    ER {st.avgEr.toFixed(2)}% · PPI {st.avgPpi.toFixed(1)}
                  </span>
                  <span>
                    Atribución: <span className="text-slate-200">{st.correlationLabel}</span>
                  </span>
                </div>
              </div>
            );
          })}

          {/* Correlation Analytical Takeaway */}
          {topFollowersFormat && topCorrFormat && (
            <div className="rounded-lg bg-[#070D1B] border border-slate-800 px-3.5 py-2.5 text-xs text-slate-300 leading-relaxed">
              <span className="font-semibold text-cyan-300">{topFollowersFormat.format}</span> concentra el mayor volumen de audiencia alcanzada (
              <span className="font-mono text-white">
                {topFollowersFormat.followersReached.toLocaleString('es-419')}
              </span>{' '}
              seguidores), mientras que{' '}
              <span className="font-semibold text-amber-300">{topCorrFormat.format}</span> presenta la correlación lineal más estrecha entre volumen de seguidores e interacciones (
              <span className="font-mono text-white">
                r = {topCorrFormat.pearsonR >= 0 ? `+${topCorrFormat.pearsonR.toFixed(2)}` : topCorrFormat.pearsonR.toFixed(2)}
              </span>
              ).
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
