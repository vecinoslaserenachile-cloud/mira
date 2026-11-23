import { useMemo, useState } from 'react';
import type { DashboardPayload, MediaOriginType, PostRecord } from '../types/intel.ts';
import { IndicatorTooltip } from './IndicatorTooltip.tsx';

interface DeepListeningPanelProps {
  payload: DashboardPayload;
  density?: 'compacto' | 'ejecutivo';
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArcSegment(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startAngle: number,
  endAngle: number
): string {
  const p1 = polarToCartesian(cx, cy, outerR, endAngle);
  const p2 = polarToCartesian(cx, cy, outerR, startAngle);
  const p3 = polarToCartesian(cx, cy, innerR, startAngle);
  const p4 = polarToCartesian(cx, cy, innerR, endAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 0 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 1 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function DeepListeningPanel({ payload, density = 'ejecutivo' }: DeepListeningPanelProps) {
  const isCompact = density === 'compacto';
  const [selectedMediaFilter, setSelectedMediaFilter] = useState<MediaOriginType | 'Todos'>('Todos');
  const [selectedPostId, setSelectedPostId] = useState<string>(payload.posts[0]?.post_id ?? '');

  const dl = payload.deep_listening;

  const ringPosts = useMemo(() => {
    const base =
      selectedMediaFilter === 'Todos'
        ? payload.posts
        : payload.posts.filter((p) => p.source_media === selectedMediaFilter);
    return base.slice(0, 14);
  }, [payload.posts, selectedMediaFilter]);

  const activeNote: PostRecord | null = useMemo(() => {
    return (
      ringPosts.find((p) => p.post_id === selectedPostId) ??
      ringPosts[0] ??
      payload.posts[0] ??
      null
    );
  }, [ringPosts, selectedPostId, payload.posts]);

  const maxOriginCount = Math.max(...dl.media_origins.map((m) => m.count), 1);

  // Viral curve SVG paths
  const curveW = 540;
  const curveH = 190;
  const cPadL = 36;
  const cPadR = 16;
  const cPadT = 18;
  const cPadB = 30;
  const plotW = curveW - cPadL - cPadR;
  const plotH = curveH - cPadT - cPadB;
  const maxImpact = Math.max(...dl.viral_curve.map((v) => Math.max(v.impact_score, v.velocity_score)), 20);

  const impactPts = dl.viral_curve.map((v, i) => ({
    x: cPadL + (i / Math.max(1, dl.viral_curve.length - 1)) * plotW,
    y: cPadT + plotH - (v.impact_score / maxImpact) * plotH,
    v,
  }));
  const velPts = dl.viral_curve.map((v, i) => ({
    x: cPadL + (i / Math.max(1, dl.viral_curve.length - 1)) * plotW,
    y: cPadT + plotH - (v.velocity_score / maxImpact) * plotH,
  }));

  const impactLine = impactPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const impactArea = `${impactLine} L ${impactPts[impactPts.length - 1]?.x.toFixed(1) ?? cPadL} ${(cPadT + plotH).toFixed(1)} L ${impactPts[0]?.x.toFixed(1) ?? cPadL} ${(cPadT + plotH).toFixed(1)} Z`;
  const velLine = velPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  return (
    <section className={isCompact ? 'space-y-4' : 'space-y-6'}>
      {/* 6-Card Deep Listening KPI Strip */}
      <div className={`rounded-xl bg-[#0D162B] border border-slate-800/90 ${isCompact ? 'p-3.5' : 'p-5 sm:p-6'}`}>
        <div className={`flex flex-wrap items-baseline justify-between gap-2 ${isCompact ? 'mb-2.5' : 'mb-4'}`}>
          <h3 className={`${isCompact ? 'text-sm' : 'text-base'} font-semibold text-white`}>
            Analítica Profunda y Escucha Multicanal
          </h3>
          <span className="text-xs text-slate-400">Calculado en tiempo real sobre menciones y publicaciones indexadas</span>
        </div>

        <div
          className={
            isCompact
              ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5'
              : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4'
          }
        >
          <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-2.5' : 'p-4'}`}>
            <div className="text-[11px] text-slate-400">Volumen Real</div>
            <div className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold font-mono text-white tabular-nums mt-1`}>
              {dl.volumen_real}
            </div>
          </div>
          <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-2.5' : 'p-4'}`}>
            <div className="text-[11px] text-slate-400">Velocidad Viral</div>
            <div className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold font-mono text-cyan-300 tabular-nums mt-1`}>
              {dl.velocidad_viral_uh} <span className="text-xs font-normal text-slate-400">u/h</span>
            </div>
          </div>
          <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-2.5' : 'p-4'}`}>
            <div className="text-[11px] text-slate-400">Impacto Potencial</div>
            <div className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold font-mono text-emerald-400 tabular-nums mt-1`}>
              {dl.impacto_potencial.toLocaleString('es-419')}
            </div>
          </div>
          <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-2.5' : 'p-4'}`}>
            <div className="text-[11px] text-slate-400">Relevancia Est.</div>
            <div className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold font-mono text-sky-300 tabular-nums mt-1`}>
              {dl.relevancia_est}
            </div>
          </div>
          <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-2.5' : 'p-4'}`}>
            <div className="text-[11px] text-slate-400">Polaridad Positiva</div>
            <div className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold font-mono text-amber-300 tabular-nums mt-1`}>
              {dl.polaridad_positiva_pct}%
            </div>
          </div>
          <div className={`rounded-lg bg-[#070D1B] border border-slate-800 ${isCompact ? 'p-2.5' : 'p-4'}`}>
            <div className="text-[11px] text-slate-400">Tema Crítico</div>
            <div className="text-sm font-bold font-mono text-rose-400 truncate mt-2" title={dl.tema_critico}>
              {dl.tema_critico}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Ring + Media Origins Bar Chart */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 items-stretch ${isCompact ? 'gap-4' : 'gap-6'}`}>
        {/* Círculo Interactivo de Menciones (Anillo Radial Sin Solapamientos) */}
        <div
          className={`lg:col-span-6 rounded-xl bg-[#0D162B] border border-slate-800/90 flex flex-col justify-between gap-4 ${
            isCompact ? 'p-4' : 'p-5 sm:p-6'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-white">Círculo Interactivo de Menciones</h4>
              <p className="text-xs text-slate-400">Haz clic en cualquier segmento del anillo exterior para leer la nota</p>
            </div>
            {selectedMediaFilter !== 'Todos' && (
              <button
                type="button"
                onClick={() => setSelectedMediaFilter('Todos')}
                className="text-xs text-cyan-300 hover:underline cursor-pointer"
              >
                Ver todos ({payload.posts.length})
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
            <div className="sm:col-span-6 flex justify-center">
              <svg viewBox="0 0 260 260" className="w-56 h-56" role="img" aria-label="Anillo interactivo de notas">
                {/* Inner sentiment summary ring */}
                <circle cx="130" cy="130" r="46" fill="#070D1B" stroke="#1E293B" strokeWidth="2" />
                <text x="130" y="123" textAnchor="middle" className="fill-cyan-300 text-lg font-mono font-bold">
                  {ringPosts.length}
                </text>
                <text x="130" y="142" textAnchor="middle" className="fill-slate-400 text-[10px]">
                  notas activas
                </text>

                {/* Outer clickable post arcs */}
                {ringPosts.map((post, idx) => {
                  const total = Math.max(1, ringPosts.length);
                  const step = 360 / total;
                  const start = idx * step + 2;
                  const end = (idx + 1) * step - 2;
                  const isSel = activeNote?.post_id === post.post_id;
                  const color =
                    post.sentiment === 'Positivo'
                      ? '#10B981'
                      : post.sentiment === 'Negativo'
                        ? '#FB7185'
                        : '#38BDF8';

                  return (
                    <path
                      key={post.post_id}
                      d={describeArcSegment(130, 130, 56, isSel ? 114 : 104, start, end)}
                      fill={color}
                      fillOpacity={isSel ? 0.92 : 0.45}
                      stroke={isSel ? '#FFFFFF' : '#070D1B'}
                      strokeWidth={isSel ? 2 : 1.5}
                      className="cursor-pointer transition-opacity hover:opacity-95"
                      onClick={() => setSelectedPostId(post.post_id)}
                    />
                  );
                })}
              </svg>
            </div>

            <div className="sm:col-span-6 rounded-lg bg-[#070D1B] border border-slate-800 p-4 space-y-2.5">
              {activeNote ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="text-cyan-300">{activeNote.handle}</span>
                    <span className="text-slate-400">{activeNote.published_at}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-300">
                    <span>{activeNote.source_media}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeNote.format}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        activeNote.sentiment === 'Positivo'
                          ? 'text-emerald-400'
                          : activeNote.sentiment === 'Negativo'
                            ? 'text-rose-400'
                            : 'text-sky-300'
                      }
                    >
                      {activeNote.sentiment}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed line-clamp-4">{activeNote.caption}</p>
                  <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-slate-300">{activeNote.likes.toLocaleString('es-419')} Me gusta</span>
                    <span className="text-cyan-300 font-semibold">ER {activeNote.er_percent.toFixed(2)}%</span>
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-400">Sin notas disponibles para este filtro.</div>
              )}
            </div>
          </div>
        </div>

        {/* Origen Detallado de Menciones (RRSS, Prensa, Radio, TV, Web) */}
        <div
          className={`lg:col-span-6 rounded-xl bg-[#0D162B] border border-slate-800/90 flex flex-col justify-between gap-4 ${
            isCompact ? 'p-4' : 'p-5 sm:p-6'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-white">Origen Detallado de Menciones (RRSS, Prensa, Radio, TV, Web)</h4>
              <p className="text-xs text-slate-400">Haz clic en un canal para filtrar el círculo de notas</p>
            </div>
            <IndicatorTooltip metric="ER" label="ER% Canal" align="right" />
          </div>

          <div className={isCompact ? 'space-y-2' : 'space-y-3.5'}>
            {dl.media_origins.map((origin) => {
              const pctWidth = Math.max(6, (origin.count / maxOriginCount) * 100);
              const isSelected = selectedMediaFilter === origin.channel;
              return (
                <button
                  key={origin.channel}
                  type="button"
                  onClick={() =>
                    setSelectedMediaFilter((prev) => (prev === origin.channel ? 'Todos' : origin.channel))
                  }
                  className={`w-full text-left rounded-lg p-2.5 border transition-colors cursor-pointer ${
                    isSelected ? 'bg-cyan-400/10 border-cyan-400/50' : 'bg-[#070D1B] border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-white">{origin.channel}</span>
                    <span className="font-mono text-slate-300 tabular-nums">
                      {origin.count} menciones ({origin.share_pct}%) ·{' '}
                      <span className="text-cyan-300">ER {origin.avg_er.toFixed(2)}%</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-500"
                      style={{ width: `${pctWidth}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Evolución Viral (Curva de Impacto Temporal) + Nube de Conceptos */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-xl bg-[#0D162B] border border-slate-800/90 p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h4 className="text-sm font-semibold text-white">Evolución Viral (Curva de Impacto Temporal)</h4>
              <p className="text-xs text-slate-400">Impacto acumulado vs. velocidad de respuesta por franja</p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                <span className="w-3 h-0.5 bg-[#00F0FF] inline-block" />
                Impacto
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                <span className="w-3 h-0.5 bg-[#F59E0B] inline-block" />
                Velocidad
              </span>
            </div>
          </div>

          <svg viewBox={`0 0 ${curveW} ${curveH}`} className="w-full h-auto" role="img" aria-label="Curva temporal de impacto viral">
            <defs>
              <linearGradient id="viral-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#00F0FF" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#00F0FF" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = cPadT + plotH * (1 - t);
              return (
                <g key={t}>
                  <line x1={cPadL} y1={y} x2={curveW - cPadR} y2={y} stroke="rgba(148,163,184,0.12)" />
                  <text x={cPadL - 6} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                    {Math.round(maxImpact * t)}
                  </text>
                </g>
              );
            })}

            <path d={impactArea} fill="url(#viral-area)" />
            <path d={impactLine} fill="none" stroke="#00F0FF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d={velLine} fill="none" stroke="#F59E0B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

            {impactPts.map((pt, i) => (
              <g key={pt.v.slot}>
                <circle cx={pt.x} cy={pt.y} r="3.5" fill="#00F0FF" stroke="#070D1B" strokeWidth="1.5" />
                <circle cx={velPts[i].x} cy={velPts[i].y} r="3" fill="#F59E0B" stroke="#070D1B" strokeWidth="1.5" />
                <text x={pt.x} y={curveH - 8} textAnchor="middle" className="fill-slate-300 text-[10px] font-mono">
                  {pt.v.slot}
                </text>
              </g>
            ))}
          </svg>
        </div>

        <div className="lg:col-span-5 rounded-xl bg-[#0D162B] border border-slate-800/90 p-5 flex flex-col justify-between">
          <div className="mb-3">
            <h4 className="text-sm font-semibold text-white">Nube de Conceptos Estratégicos</h4>
            <p className="text-xs text-slate-400">Tamaño proporcional a frecuencia indexada · Color según tracción ER%</p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2.5 py-4 px-2 rounded-lg bg-[#070D1B] border border-slate-800/80">
            {payload.terms
              .filter((t) => t.is_active && t.mention_count > 0)
              .slice(0, 16)
              .map((t) => {
                const fontSize = Math.min(26, Math.max(12, 11 + t.mention_count * 1.4));
                const colorClass =
                  t.avg_er >= 4.2 ? 'text-cyan-300' : t.avg_er >= 3.5 ? 'text-emerald-300' : 'text-slate-300';
                return (
                  <span
                    key={t.term_id}
                    title={`${t.term} (${t.cluster}) · ${t.mention_count} menciones · ER ${t.avg_er.toFixed(2)}%`}
                    style={{ fontSize: `${fontSize}px` }}
                    className={`font-semibold leading-tight tracking-tight ${colorClass}`}
                  >
                    {t.term}
                  </span>
                );
              })}
          </div>
        </div>
      </div>
    </section>
  );
}
