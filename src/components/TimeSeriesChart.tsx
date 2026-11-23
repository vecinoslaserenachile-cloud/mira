import { useState } from 'react';
import type { RankedAccount } from '../types/intel.ts';
import { IndicatorTooltip } from './IndicatorTooltip.tsx';

interface TimeSeriesChartProps {
  account: RankedAccount;
  metric?: 'er' | 'ppi';
  compact?: boolean;
}

export function TimeSeriesChart({ account, metric = 'er', compact = false }: TimeSeriesChartProps) {
  const [hoveredWeek, setHoveredWeek] = useState<number | null>(null);
  const series = account.weekly_series;

  const width = 560;
  const height = compact ? 185 : 225;
  const padL = 44;
  const padR = 22;
  const padT = 20;
  const padB = 34;

  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const values = series.flatMap((s) =>
    metric === 'er' ? [s.actual_er, s.anterior_er] : [s.actual_ppi, s.anterior_ppi]
  );
  const rawMin = Math.min(...values, 0);
  const rawMax = Math.max(...values, metric === 'er' ? 5 : 90);
  const minVal = Math.max(0, Math.floor(rawMin * 0.85));
  const maxVal = Math.ceil(rawMax * 1.12) || (metric === 'er' ? 6 : 100);
  const span = maxVal - minVal || 1;

  const xAt = (idx: number) => padL + (idx / Math.max(1, series.length - 1)) * plotW;
  const yAt = (val: number) => padT + plotH - ((val - minVal) / span) * plotH;

  const actualPts = series.map((s, idx) => {
    const val = metric === 'er' ? s.actual_er : s.actual_ppi;
    return { x: xAt(idx), y: yAt(val), val, s };
  });

  const prevPts = series.map((s, idx) => {
    const val = metric === 'er' ? s.anterior_er : s.anterior_ppi;
    return { x: xAt(idx), y: yAt(val), val, s };
  });

  const actualPath = actualPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const prevPath = prevPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${actualPath} L ${actualPts[actualPts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${actualPts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const latestDiffPts = metric === 'er' ? account.er_delta_pts : account.ppi_delta_pts;
  const latestDiffPct =
    metric === 'er'
      ? account.er_delta_pct
      : account.prev_ppi > 0
        ? Number((((account.latest_ppi - account.prev_ppi) / account.prev_ppi) * 100).toFixed(1))
        : 0;
  const positive = latestDiffPts >= 0;

  const activePoint = hoveredWeek !== null ? series[hoveredWeek] : series[series.length - 1];

  return (
    <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400 mb-0.5">
            <span>Serie Temporal Semanal</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-300">{account.handle}</span>
          </div>
          <h4 className="text-sm font-semibold text-white flex items-center gap-2">
            {metric === 'er' ? (
              <IndicatorTooltip metric="ER" label="Evolución ER% (Actual vs. Mes Anterior)" />
            ) : (
              <IndicatorTooltip metric="PPI" label="Evolución PPI (Actual vs. Mes Anterior)" />
            )}
          </h4>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
          <div className="text-right">
            <div className="text-[11px] text-slate-400">Diferencial</div>
            <div className={positive ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
              {positive ? '+' : ''}
              {latestDiffPts} pts ({positive ? '+' : ''}
              {latestDiffPct}%)
            </div>
          </div>
        </div>
      </div>

      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible" role="img" aria-label={`Serie temporal de ${account.name}`}>
          <defs>
            <linearGradient id={`area-${account.id}-${metric}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00F0FF" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#00F0FF" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + plotH * (1 - t);
            const val = minVal + span * t;
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
                <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                  {metric === 'er' ? `${val.toFixed(1)}%` : val.toFixed(0)}
                </text>
              </g>
            );
          })}

          <path d={areaPath} fill={`url(#area-${account.id}-${metric})`} />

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

          {series.map((s, idx) => {
            const act = actualPts[idx];
            const prev = prevPts[idx];
            const isHovered = hoveredWeek === idx;
            return (
              <g
                key={s.week_label}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredWeek(idx)}
                onMouseLeave={() => setHoveredWeek(null)}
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
                <rect x={act.x - 36} y={padT} width="72" height={plotH + 24} fill="transparent" />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-2 pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-3 h-0.5 bg-[#00F0FF] inline-block" />
            Ciclo Actual
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-[#F59E0B] inline-block" />
            Mes Anterior
          </span>
        </div>
        <div className="font-mono text-slate-300 tabular-nums">
          {activePoint.week_label}:{' '}
          <span className="text-cyan-300 font-semibold">
            {metric === 'er' ? `${activePoint.actual_er.toFixed(2)}%` : `${activePoint.actual_ppi.toFixed(1)} pts`}
          </span>{' '}
          vs{' '}
          <span className="text-amber-300">
            {metric === 'er' ? `${activePoint.anterior_er.toFixed(2)}%` : `${activePoint.anterior_ppi.toFixed(1)} pts`}
          </span>
        </div>
      </div>
    </div>
  );
}
