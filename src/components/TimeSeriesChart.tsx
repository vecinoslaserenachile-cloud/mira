import { useEffect, useMemo, useState } from 'react';
import { TrendingDown, TrendingUp, Minus } from 'lucide-react';
import type { RankedAccount } from '../types/intel.ts';
import { computeLinearTrendProjection } from '../utils/trendProjection.ts';
import { IndicatorTooltip } from './IndicatorTooltip.tsx';

export type TimeSeriesMetric = 'er' | 'ppi' | 'reach' | 'interactions' | 'likes' | 'followers';

interface TimeSeriesChartProps {
  account: RankedAccount;
  metric?: TimeSeriesMetric;
  compact?: boolean;
  showProjection?: boolean;
  allowMetricToggle?: boolean;
  isFilteredPeriod?: boolean;
}

type HoverTarget =
  | { kind: 'week'; index: number }
  | { kind: 'forecast'; dayIndex: number }
  | null;

const METRIC_META: Record<
  TimeSeriesMetric,
  { shortLabel: string; title: string; unitSuffix: string }
> = {
  er: { shortLabel: 'ER%', title: 'Eficiencia ER%', unitSuffix: '%' },
  ppi: { shortLabel: 'PPI', title: 'Eficiencia PPI', unitSuffix: ' pts' },
  reach: { shortLabel: 'Alcance', title: 'Alcance Estimado', unitSuffix: '' },
  interactions: { shortLabel: 'Interacciones', title: 'Interacciones Totales', unitSuffix: '' },
  likes: { shortLabel: 'Me gusta', title: 'Me gusta', unitSuffix: '' },
  followers: { shortLabel: 'Seguidores', title: 'Seguidores', unitSuffix: '' },
};

function formatCompactCount(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 10_000) return `${(val / 1_000).toFixed(1)}k`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}k`;
  return Math.round(val).toLocaleString('es-419');
}

function formatAxisTick(val: number, metric: TimeSeriesMetric): string {
  if (metric === 'er') return `${val.toFixed(1)}%`;
  if (metric === 'ppi') return val.toFixed(0);
  return formatCompactCount(val);
}

function formatMetricValue(val: number, metric: TimeSeriesMetric): string {
  if (metric === 'er') return `${val.toFixed(2)}%`;
  if (metric === 'ppi') return `${val.toFixed(1)} pts`;
  return Math.round(val).toLocaleString('es-419');
}

function getPointValues(
  item: RankedAccount['weekly_series'][number],
  metric: TimeSeriesMetric
): { actual: number; anterior: number } {
  switch (metric) {
    case 'er':
      return { actual: item.actual_er, anterior: item.anterior_er };
    case 'ppi':
      return { actual: item.actual_ppi, anterior: item.anterior_ppi };
    case 'reach':
      return { actual: item.actual_reach ?? 0, anterior: item.anterior_reach ?? 0 };
    case 'interactions':
      return { actual: item.actual_interactions, anterior: item.anterior_interactions };
    case 'likes':
      return { actual: item.actual_likes ?? 0, anterior: item.anterior_likes ?? 0 };
    case 'followers':
      return { actual: item.actual_followers ?? 0, anterior: item.anterior_followers ?? 0 };
  }
}

export function TimeSeriesChart({
  account,
  metric = 'er',
  compact = false,
  showProjection = false,
  allowMetricToggle = false,
  isFilteredPeriod = false,
}: TimeSeriesChartProps) {
  const [activeMetric, setActiveMetric] = useState<TimeSeriesMetric>(metric);
  const [projectionEnabled, setProjectionEnabled] = useState<boolean>(showProjection);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget>(null);

  useEffect(() => {
    setActiveMetric(metric);
  }, [metric]);

  useEffect(() => {
    setProjectionEnabled(showProjection);
  }, [showProjection]);

  const series = account.weekly_series;
  const meta = METRIC_META[activeMetric];

  const projection = useMemo(() => {
    if (!showProjection) return null;
    const pts = series.map((s, idx) => ({
      index: idx,
      label: s.week_label,
      value: getPointValues(s, activeMetric).actual,
    }));
    const fallback =
      activeMetric === 'er'
        ? account.latest_er
        : activeMetric === 'ppi'
          ? account.latest_ppi
          : activeMetric === 'reach'
            ? account.estimated_reach
            : activeMetric === 'interactions'
              ? account.total_likes + account.total_comments
              : activeMetric === 'likes'
                ? account.total_likes
                : account.followers;

    return computeLinearTrendProjection(pts, {
      fallbackValue: fallback,
      maxValue: activeMetric === 'ppi' ? 100 : undefined,
    });
  }, [showProjection, series, activeMetric, account]);

  const width = 560;
  const height = compact ? 190 : 230;
  const padL = activeMetric === 'er' || activeMetric === 'ppi' ? 44 : 52;
  const padR = projectionEnabled && projection ? 34 : 22;
  const padT = 22;
  const padB = 34;

  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allSeriesPairs = series.map((s) => getPointValues(s, activeMetric));
  const values = [
    ...allSeriesPairs.flatMap((p) => [p.actual, p.anterior]),
    ...(projectionEnabled && projection
      ? [
          ...projection.trendPoints.map((p) => p.fittedValue),
          ...projection.forecastDays.map((d) => d.projectedValue),
        ]
      : []),
  ];

  const nonZeroValues = values.filter((v) => v > 0);
  const rawMin =
    activeMetric === 'followers' && nonZeroValues.length > 0
      ? Math.min(...nonZeroValues) * 0.94
      : Math.min(...values, 0);
  const rawMax = Math.max(
    ...values,
    activeMetric === 'er' ? 3 : activeMetric === 'ppi' ? 80 : 10
  );
  const minVal =
    activeMetric === 'er' || activeMetric === 'ppi'
      ? Math.max(0, Math.floor(rawMin * 0.85))
      : Math.max(0, Math.floor(rawMin));
  const maxVal =
    activeMetric === 'er'
      ? Math.ceil(rawMax * 1.12) || 6
      : activeMetric === 'ppi'
        ? Math.min(100, Math.ceil(rawMax * 1.12) || 100)
        : Math.ceil(rawMax * 1.12) || 100;
  const span = maxVal - minVal || 1;

  const maxAxisSteps =
    projectionEnabled && projection ? Math.max(1, series.length) : Math.max(1, series.length - 1);
  const xAt = (xIdx: number) => padL + (xIdx / maxAxisSteps) * plotW;
  const yAt = (val: number) => padT + plotH - ((val - minVal) / span) * plotH;

  const actualPts = series.map((s, idx) => {
    const val = getPointValues(s, activeMetric).actual;
    return { x: xAt(idx), y: yAt(val), val, s };
  });

  const prevPts = series.map((s, idx) => {
    const val = getPointValues(s, activeMetric).anterior;
    return { x: xAt(idx), y: yAt(val), val, s };
  });

  const actualPath = actualPts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const prevPath = prevPts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    actualPts.length > 0
      ? `${actualPath} L ${actualPts[actualPts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${actualPts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  // Compute differential vs prior period for the currently active metric
  const latestActSum =
    activeMetric === 'er'
      ? account.latest_er
      : activeMetric === 'ppi'
        ? account.latest_ppi
        : activeMetric === 'followers'
          ? account.followers
          : allSeriesPairs.reduce((s, p) => s + p.actual, 0);

  const latestPrevSum =
    activeMetric === 'er'
      ? account.prev_er
      : activeMetric === 'ppi'
        ? account.prev_ppi
        : activeMetric === 'followers'
          ? (allSeriesPairs[allSeriesPairs.length - 1]?.anterior || account.followers)
          : allSeriesPairs.reduce((s, p) => s + p.anterior, 0);

  const diffAbs = Number((latestActSum - latestPrevSum).toFixed(2));
  const diffPct =
    latestPrevSum > 0
      ? Number((((latestActSum - latestPrevSum) / latestPrevSum) * 100).toFixed(1))
      : 0;
  const positive = diffAbs >= 0;

  const activePoint =
    hoverTarget?.kind === 'week' ? series[hoverTarget.index] : series[series.length - 1];
  const activePointVals = activePoint ? getPointValues(activePoint, activeMetric) : null;
  const activeForecastDay =
    hoverTarget?.kind === 'forecast' && projection
      ? projection.forecastDays[hoverTarget.dayIndex]
      : null;

  return (
    <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-4 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-0.5">
            <span>{isFilteredPeriod ? 'Serie del Período' : 'Serie Temporal'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-300 truncate">{account.handle}</span>
          </div>
          <h4 className="text-sm font-semibold text-white flex items-center gap-2">
            {activeMetric === 'er' ? (
              <IndicatorTooltip metric="ER" label="Evolución ER% y Tendencia" />
            ) : activeMetric === 'ppi' ? (
              <IndicatorTooltip metric="PPI" label="Evolución PPI y Tendencia" />
            ) : (
              <span>{meta.title}</span>
            )}
          </h4>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
          {showProjection && (
            <button
              type="button"
              onClick={() => setProjectionEnabled((v) => !v)}
              aria-pressed={projectionEnabled}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                projectionEnabled
                  ? 'bg-purple-500/20 border-purple-400/50 text-purple-200'
                  : 'bg-[#070D1B] border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <TrendingUp className="w-3 h-3" />
              Proyección 7d
            </button>
          )}

          <div className="text-right pl-1">
            <div className="text-[10px] text-slate-400">Var. Período</div>
            <div className={positive ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
              {activeMetric === 'er' || activeMetric === 'ppi'
                ? `${positive ? '+' : ''}${diffAbs.toFixed(activeMetric === 'er' ? 2 : 1)} pts`
                : `${positive ? '+' : ''}${formatCompactCount(diffAbs)}`}
              {latestPrevSum > 0 ? ` (${positive ? '+' : ''}${diffPct}%)` : ''}
            </div>
          </div>
        </div>
      </div>

      {/* Multi-Metric Switcher (Eficiencia, Alcance, Interacciones, Me gusta, Seguidores) */}
      {allowMetricToggle && (
        <div
          className="flex flex-wrap items-center gap-1 rounded-lg bg-[#070D1B] border border-slate-800 p-1"
          role="group"
          aria-label="Indicador del gráfico temporal"
        >
          {(
            ['er', 'ppi', 'reach', 'interactions', 'likes', 'followers'] as TimeSeriesMetric[]
          ).map((mKey) => {
            const active = activeMetric === mKey;
            return (
              <button
                key={mKey}
                type="button"
                onClick={() => setActiveMetric(mKey)}
                aria-pressed={active}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-cyan-400 text-[#070D1B] font-bold'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                }`}
              >
                {METRIC_META[mKey].shortLabel}
              </button>
            );
          })}
        </div>
      )}

      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-visible"
          role="img"
          aria-label={`Serie temporal de ${meta.title} para ${account.name}`}
        >
          <defs>
            <linearGradient id={`area-${account.id}-${activeMetric}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00F0FF" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#00F0FF" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id={`forecast-zone-${account.id}-${activeMetric}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#A855F7" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#A855F7" stopOpacity="0.04" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + plotH * (1 - t);
            const val = minVal + span * t;
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
                <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                  {formatAxisTick(val, activeMetric)}
                </text>
              </g>
            );
          })}

          {/* 7-day Forecast Zone */}
          {projectionEnabled && projection && series.length > 0 && (
            <g>
              <rect
                x={xAt(Math.max(0, series.length - 1))}
                y={padT}
                width={Math.max(0, xAt(series.length) - xAt(series.length - 1))}
                height={plotH}
                fill={`url(#forecast-zone-${account.id}-${activeMetric})`}
                rx="3"
              />
              <line
                x1={xAt(Math.max(0, series.length - 1))}
                y1={padT}
                x2={xAt(Math.max(0, series.length - 1))}
                y2={padT + plotH}
                stroke="rgba(192, 132, 252, 0.45)"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />
              <text
                x={(xAt(Math.max(0, series.length - 1)) + xAt(series.length)) / 2}
                y={padT + 11}
                textAnchor="middle"
                className="fill-purple-300 text-[9px] font-mono uppercase tracking-wider"
              >
                Próx. 7 días
              </text>
            </g>
          )}

          {areaPath && <path d={areaPath} fill={`url(#area-${account.id}-${activeMetric})`} />}

          <path
            d={prevPath}
            fill="none"
            stroke="#F59E0B"
            strokeWidth="2"
            strokeDasharray="6 5"
            strokeLinecap="round"
          />

          <path
            d={actualPath}
            fill="none"
            stroke="#00F0FF"
            strokeWidth="2.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Linear Regression Trend Line (fitted across history + 7-day projection) */}
          {projectionEnabled && projection && projection.trendPoints.length > 0 && (
            <g>
              <line
                x1={xAt(projection.trendPoints[0].xIndex)}
                y1={yAt(projection.trendPoints[0].fittedValue)}
                x2={xAt(projection.trendPoints[projection.trendPoints.length - 1].xIndex)}
                y2={yAt(projection.trendPoints[projection.trendPoints.length - 1].fittedValue)}
                stroke="rgba(192, 132, 252, 0.55)"
                strokeWidth="1.75"
                strokeDasharray="3 4"
                strokeLinecap="round"
              />

              <line
                x1={xAt(projection.trendPoints[projection.trendPoints.length - 1].xIndex)}
                y1={yAt(projection.trendPoints[projection.trendPoints.length - 1].fittedValue)}
                x2={xAt(projection.forecastDays[6].xIndex)}
                y2={yAt(projection.forecastDays[6].projectedValue)}
                stroke="#C084FC"
                strokeWidth="2.6"
                strokeDasharray="6 4"
                strokeLinecap="round"
              />

              {projection.forecastDays.map((day, dIdx) => {
                const cx = xAt(day.xIndex);
                const cy = yAt(day.projectedValue);
                const isDay7 = day.dayOffset === 7;
                const isHovered = hoverTarget?.kind === 'forecast' && hoverTarget.dayIndex === dIdx;
                return (
                  <g
                    key={day.dayOffset}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoverTarget({ kind: 'forecast', dayIndex: dIdx })}
                    onMouseLeave={() => setHoverTarget(null)}
                  >
                    {isHovered && (
                      <line
                        x1={cx}
                        y1={padT}
                        x2={cx}
                        y2={padT + plotH}
                        stroke="rgba(192, 132, 252, 0.45)"
                        strokeWidth="1.5"
                      />
                    )}
                    {isDay7 && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={8}
                        fill="rgba(192, 132, 252, 0.18)"
                        stroke="rgba(192, 132, 252, 0.5)"
                        strokeWidth="1"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 5.2 : isDay7 ? 4.4 : 2.5}
                      fill={isDay7 || isHovered ? '#C084FC' : '#070D1B'}
                      stroke="#C084FC"
                      strokeWidth={isDay7 || isHovered ? 2 : 1.5}
                    />
                    {isDay7 && (
                      <>
                        <text
                          x={cx}
                          y={Math.max(padT + 22, cy - 10)}
                          textAnchor="end"
                          className="fill-purple-200 text-[10px] font-mono font-bold"
                        >
                          {formatAxisTick(day.projectedValue, activeMetric)}
                        </text>
                        <text
                          x={cx}
                          y={height - 10}
                          textAnchor="middle"
                          className="fill-purple-300 text-[11px] font-mono font-semibold"
                        >
                          +7d (Est.)
                        </text>
                      </>
                    )}
                    <rect x={cx - 7} y={padT} width="14" height={plotH + 24} fill="transparent" />
                  </g>
                );
              })}
            </g>
          )}

          {series.map((s, idx) => {
            const act = actualPts[idx];
            const prev = prevPts[idx];
            const isHovered = hoverTarget?.kind === 'week' && hoverTarget.index === idx;
            return (
              <g
                key={`${s.week_label}-${idx}`}
                className="cursor-pointer"
                onMouseEnter={() => setHoverTarget({ kind: 'week', index: idx })}
                onMouseLeave={() => setHoverTarget(null)}
              >
                <line
                  x1={act.x}
                  y1={padT}
                  x2={act.x}
                  y2={padT + plotH}
                  stroke={isHovered ? 'rgba(0, 240, 255, 0.35)' : 'transparent'}
                  strokeWidth="1.5"
                />
                <circle
                  cx={prev.x}
                  cy={prev.y}
                  r={isHovered ? 4.5 : 3.2}
                  fill="#070D1B"
                  stroke="#F59E0B"
                  strokeWidth="2"
                />
                <circle
                  cx={act.x}
                  cy={act.y}
                  r={isHovered ? 6 : 4.2}
                  fill="#00F0FF"
                  stroke="#070D1B"
                  strokeWidth="2"
                />
                <text x={act.x} y={height - 10} textAnchor="middle" className="fill-slate-300 text-[11px] font-mono">
                  {s.week_label}
                </text>
                <rect x={act.x - 32} y={padT} width="64" height={plotH + 24} fill="transparent" />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Legend + Hover Readout */}
      <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-3 h-0.5 bg-[#00F0FF] inline-block" />
            {isFilteredPeriod ? 'Período Sel.' : 'Actual'}
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-[#F59E0B] inline-block" />
            {isFilteredPeriod ? 'Período Ant.' : 'Mes Ant.'}
          </span>
          {projectionEnabled && projection && (
            <span className="inline-flex items-center gap-1.5 text-purple-200">
              <span className="w-3 h-0.5 border-t-2 border-dashed border-[#C084FC] inline-block" />
              Tendencia 7d
            </span>
          )}
        </div>

        <div className="font-mono text-slate-300 tabular-nums">
          {activeForecastDay ? (
            <>
              <span className="text-purple-300">Proy. {activeForecastDay.label}:</span>{' '}
              <span className="text-purple-200 font-semibold">
                {formatMetricValue(activeForecastDay.projectedValue, activeMetric)}
              </span>
            </>
          ) : activePoint && activePointVals ? (
            <>
              {activePoint.week_label}:{' '}
              <span className="text-cyan-300 font-semibold">
                {formatMetricValue(activePointVals.actual, activeMetric)}
              </span>{' '}
              vs{' '}
              <span className="text-amber-300">
                {formatMetricValue(activePointVals.anterior, activeMetric)}
              </span>
            </>
          ) : null}
        </div>
      </div>

      {/* Linear Regression 7-Day Trend Projection Summary */}
      {projectionEnabled && projection && (
        <div className="rounded-lg bg-[#070D1B] border border-purple-500/30 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-semibold text-purple-200 flex items-center gap-1.5">
              <span>Proyección de Tendencias · Próx. 7 días</span>
              <span className="text-[10px] font-mono text-slate-400">({meta.shortLabel})</span>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-semibold uppercase ${
                projection.direction === 'alcista'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : projection.direction === 'bajista'
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              {projection.direction === 'alcista' ? (
                <TrendingUp className="w-3 h-3" />
              ) : projection.direction === 'bajista' ? (
                <TrendingDown className="w-3 h-3" />
              ) : (
                <Minus className="w-3 h-3" />
              )}
              {projection.direction}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
            <div className="rounded bg-[#0D162B] border border-slate-800 px-2.5 py-1.5">
              <div className="text-[10px] text-slate-400">Est. +7 días</div>
              <div className="text-purple-200 font-bold text-sm">
                {formatMetricValue(projection.projectedDay7Value, activeMetric)}
              </div>
              <div
                className={`text-[10px] ${
                  projection.deltaFromLast >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {projection.deltaFromLast >= 0 ? '+' : ''}
                {activeMetric === 'er' || activeMetric === 'ppi'
                  ? `${projection.deltaFromLast.toFixed(2)} pts`
                  : formatCompactCount(projection.deltaFromLast)}
              </div>
            </div>

            <div className="rounded bg-[#0D162B] border border-slate-800 px-2.5 py-1.5">
              <div className="text-[10px] text-slate-400">Pendiente / paso</div>
              <div className="text-slate-100 font-semibold text-sm">
                {projection.slopePerWeek >= 0 ? '+' : ''}
                {activeMetric === 'er' || activeMetric === 'ppi'
                  ? projection.slopePerWeek.toFixed(2)
                  : formatCompactCount(projection.slopePerWeek)}
              </div>
              <div className="text-[10px] text-slate-400">
                {projection.slopePerDay >= 0 ? '+' : ''}
                {activeMetric === 'er' || activeMetric === 'ppi'
                  ? projection.slopePerDay.toFixed(3)
                  : formatCompactCount(projection.slopePerDay)}{' '}
                / día
              </div>
            </div>

            <div className="rounded bg-[#0D162B] border border-slate-800 px-2.5 py-1.5">
              <div className="text-[10px] text-slate-400">Ajuste R²</div>
              <div className="text-cyan-300 font-semibold text-sm">{projection.rSquared.toFixed(2)}</div>
              <div className="text-[10px] text-slate-400">{projection.sampleSize} tramos base</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
