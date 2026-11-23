import { useMemo, useState } from 'react';
import type { SemanticGraphData, TermMatchSummary } from '../types/intel.ts';
import { IndicatorTooltip } from './IndicatorTooltip.tsx';

interface SemanticNetworkViewProps {
  graph: SemanticGraphData;
  terms: TermMatchSummary[];
}

const CLUSTER_COLORS: Record<string, string> = {
  Seguridad: '#F59E0B',
  Hídrico: '#00F0FF',
  Presupuesto: '#A78BFA',
  Conectividad: '#38BDF8',
  Movilidad: '#10B981',
  Participación: '#FB7185',
  Ambiente: '#34D399',
  Hashtags: '#94A3B8',
};

export function SemanticNetworkView({ graph, terms }: SemanticNetworkViewProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(graph.nodes[0]?.id ?? null);
  const [clusterFilter, setClusterFilter] = useState<string>('Todos');

  const clusters = useMemo(() => {
    const set = new Set<string>(['Todos']);
    graph.nodes.forEach((n) => set.add(n.cluster));
    return Array.from(set);
  }, [graph.nodes]);

  const filteredNodes = useMemo(
    () => (clusterFilter === 'Todos' ? graph.nodes : graph.nodes.filter((n) => n.cluster === clusterFilter)),
    [graph.nodes, clusterFilter]
  );

  // Deterministic force-like concentric radial positioning
  const layoutNodes = useMemo(() => {
    const cx = 420;
    const cy = 235;
    return filteredNodes.map((node, idx) => {
      if (idx === 0) {
        return { ...node, x: cx, y: cy };
      }
      const ring = idx <= 6 ? 1 : idx <= 14 ? 2 : 3;
      const ringCount = ring === 1 ? Math.min(6, filteredNodes.length - 1) : ring === 2 ? Math.min(8, filteredNodes.length - 7) : Math.max(1, filteredNodes.length - 15);
      const indexInRing = ring === 1 ? idx - 1 : ring === 2 ? idx - 7 : idx - 15;
      const angle = (indexInRing / Math.max(1, ringCount)) * Math.PI * 2 + ring * 0.42;
      const rx = ring === 1 ? 155 : ring === 2 ? 275 : 355;
      const ry = ring === 1 ? 95 : ring === 2 ? 162 : 205;
      return {
        ...node,
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
      };
    });
  }, [filteredNodes]);

  const nodePosMap = useMemo(() => new Map(layoutNodes.map((n) => [n.id, n])), [layoutNodes]);

  const visibleEdges = useMemo(
    () => graph.edges.filter((e) => nodePosMap.has(e.source) && nodePosMap.has(e.target)),
    [graph.edges, nodePosMap]
  );

  const selectedNode = layoutNodes.find((n) => n.id === selectedNodeId) ?? layoutNodes[0] ?? null;

  const connectedNeighbors = useMemo(() => {
    if (!selectedNode) return [];
    const list: Array<{ label: string; weight: number; cluster: string }> = [];
    for (const e of visibleEdges) {
      if (e.source === selectedNode.id) {
        const other = nodePosMap.get(e.target);
        if (other) list.push({ label: other.label, weight: e.weight, cluster: other.cluster });
      } else if (e.target === selectedNode.id) {
        const other = nodePosMap.get(e.source);
        if (other) list.push({ label: other.label, weight: e.weight, cluster: other.cluster });
      }
    }
    return list.sort((a, b) => b.weight - a.weight);
  }, [selectedNode, visibleEdges, nodePosMap]);

  const matchingTermDetail = useMemo(() => {
    if (!selectedNode) return null;
    return terms.find((t) => t.term.toLowerCase() === selectedNode.label.toLowerCase()) ?? null;
  }, [selectedNode, terms]);

  return (
    <div className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-5">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div>
          <h3 className="text-base font-semibold text-white">Red Semántica Interconectada (Conceptos y Hashtags)</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Co-ocurrencias reales calculadas sobre publicaciones indexadas · Última indexación:{' '}
            <span className="font-mono text-slate-300">{new Date(graph.last_indexed_at).toLocaleString('es-419')}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {clusters.map((cl) => (
            <button
              key={cl}
              type="button"
              onClick={() => setClusterFilter(cl)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                clusterFilter === cl
                  ? 'bg-cyan-400/15 text-cyan-300 border border-cyan-400/40'
                  : 'bg-[#070D1B] text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {cl}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 rounded-xl bg-[#070D1B] border border-slate-800/90 p-2 overflow-hidden">
          {layoutNodes.length === 0 ? (
            <div className="h-[420px] flex items-center justify-center text-sm text-slate-400">
              No hay términos activos con menciones en este clúster.
            </div>
          ) : (
            <svg viewBox="0 0 840 470" className="w-full h-auto" role="img" aria-label="Grafo semántico de co-ocurrencias">
              {/* Edges */}
              {visibleEdges.map((edge, idx) => {
                const a = nodePosMap.get(edge.source)!;
                const b = nodePosMap.get(edge.target)!;
                const isConnected = selectedNode && (edge.source === selectedNode.id || edge.target === selectedNode.id);
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2 - 18;
                return (
                  <path
                    key={`${edge.source}-${edge.target}-${idx}`}
                    d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
                    fill="none"
                    stroke={isConnected ? '#00F0FF' : 'rgba(148,163,184,0.2)'}
                    strokeWidth={isConnected ? Math.min(4, 1.4 + edge.weight * 0.7) : 1}
                    strokeOpacity={selectedNode ? (isConnected ? 0.9 : 0.22) : 0.45}
                  />
                );
              })}

              {/* Nodes */}
              {layoutNodes.map((node) => {
                const isSel = selectedNode?.id === node.id;
                const color = CLUSTER_COLORS[node.cluster] ?? '#00F0FF';
                const radius = Math.min(34, Math.max(15, 12 + node.frequency * 2.1));
                const isNeighbor = connectedNeighbors.some((cn) => cn.label === node.label);

                return (
                  <g
                    key={node.id}
                    className="cursor-pointer"
                    onClick={() => setSelectedNodeId(node.id)}
                  >
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={radius + (isSel ? 6 : 0)}
                      fill={color}
                      fillOpacity={isSel ? 0.25 : 0.12}
                      stroke={isSel ? '#FFFFFF' : color}
                      strokeWidth={isSel ? 2.5 : isNeighbor ? 2 : 1.2}
                    />
                    <circle cx={node.x} cy={node.y} r={Math.max(5, radius * 0.32)} fill={color} />
                    <text
                      x={node.x}
                      y={node.y + radius + 14}
                      textAnchor="middle"
                      className={`text-[11px] font-medium ${isSel ? 'fill-white font-semibold' : 'fill-slate-300'}`}
                    >
                      {node.label} ({node.frequency})
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        <div className="lg:col-span-4 rounded-xl bg-[#070D1B] border border-slate-800/90 p-4 flex flex-col justify-between gap-4">
          {selectedNode ? (
            <>
              <div>
                <div className="text-xs text-slate-400 mb-1">
                  {selectedNode.cluster} · {selectedNode.kind === 'hashtag' ? 'Hashtag' : 'Concepto Monitoreado'}
                </div>
                <h4 className="text-lg font-bold text-white mb-3">{selectedNode.label}</h4>

                <div className="grid grid-cols-2 gap-3 mb-4">
                  <div className="rounded-lg bg-[#0D162B] border border-slate-800 p-3">
                    <div className="text-[11px] text-slate-400">Frecuencia</div>
                    <div className="text-lg font-mono font-bold text-cyan-300 tabular-nums">{selectedNode.frequency} menciones</div>
                  </div>
                  <div className="rounded-lg bg-[#0D162B] border border-slate-800 p-3">
                    <div className="text-[11px] text-slate-400">
                      <IndicatorTooltip metric="ER" label="ER% Promedio" align="right" />
                    </div>
                    <div className="text-lg font-mono font-bold text-emerald-400 tabular-nums">{selectedNode.avg_er.toFixed(2)}%</div>
                  </div>
                </div>

                <div className="mb-4">
                  <div className="text-xs font-medium text-slate-300 mb-2">Co-ocurrencias detectadas en publicaciones</div>
                  {connectedNeighbors.length === 0 ? (
                    <p className="text-xs text-slate-500">Sin co-ocurrencias cruzadas registradas aún.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {connectedNeighbors.slice(0, 5).map((cn) => (
                        <div key={cn.label} className="flex items-center justify-between text-xs py-1 border-b border-slate-800/70">
                          <span className="text-slate-200">{cn.label}</span>
                          <span className="font-mono text-cyan-300 tabular-nums">{cn.weight} enlaces</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {matchingTermDetail && matchingTermDetail.leading_actors.length > 0 && (
                  <div>
                    <div className="text-xs font-medium text-slate-300 mb-2">Actores líderes en este término</div>
                    <div className="space-y-1.5">
                      {matchingTermDetail.leading_actors.slice(0, 3).map((la) => (
                        <div key={la.account_id} className="flex items-center justify-between text-xs">
                          <span className="text-slate-300 truncate max-w-[160px]">{la.name}</span>
                          <span className="font-mono text-amber-300 tabular-nums">
                            {la.mentions} · {la.avg_er.toFixed(2)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {matchingTermDetail && matchingTermDetail.recent_posts[0] && (
                <div className="pt-3 border-t border-slate-800/80">
                  <div className="text-[11px] text-slate-400 mb-1">
                    Publicación destacada · {matchingTermDetail.recent_posts[0].handle}
                  </div>
                  <p className="text-xs text-slate-300 line-clamp-3 leading-relaxed">
                    {matchingTermDetail.recent_posts[0].caption}
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="text-xs text-slate-400">Selecciona un nodo del grafo para ver sus conexiones.</div>
          )}
        </div>
      </div>
    </div>
  );
}
