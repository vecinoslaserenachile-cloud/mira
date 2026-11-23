import { useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface IndicatorTooltipProps {
  metric: 'ER' | 'PPI';
  label?: string;
  align?: 'left' | 'right';
}

const DEFINITIONS = {
  ER: {
    title: 'ER% · Tasa de Interacción (Engagement Rate)',
    formula: 'ER% = ((Me gusta + Comentarios) / Seguidores) × 100',
    relevance:
      'Mide la intensidad real de respuesta de la audiencia respecto al tamaño de la comunidad, permitiendo comparar cuentas grandes y medianas en igualdad de condiciones.',
    accent: 'text-cyan-300',
  },
  PPI: {
    title: 'PPI · Índice de Rendimiento Inteligente (Page Performance Index)',
    formula: 'PPI = Ponderación normalizada (0–100) de ER%, velocidad semanal de interacción y crecimiento relativo',
    relevance:
      'Sintetiza el desempeño algorítmico integral de una cuenta en escala 0–100; valores sobre 80 pts indican tracción orgánica sobresaliente frente al ciclo previo.',
    accent: 'text-amber-300',
  },
};

export function IndicatorTooltip({ metric, label, align = 'left' }: IndicatorTooltipProps) {
  const [open, setOpen] = useState(false);
  const info = DEFINITIONS[metric];

  return (
    <span className="relative inline-flex items-center gap-1.5">
      {label && <span>{label}</span>}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        aria-label={`Definición metodológica de ${metric}`}
        className="inline-flex items-center justify-center text-slate-400 hover:text-cyan-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-sm"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open && (
        <div
          role="tooltip"
          className={`absolute top-full mt-2 z-50 w-72 rounded-lg bg-[#0D162B] border border-slate-700/80 p-3.5 shadow-2xl text-left pointer-events-none ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <p className={`text-xs font-semibold mb-1.5 ${info.accent}`}>{info.title}</p>
          <p className="text-[11px] font-mono text-slate-200 bg-[#070D1B] border border-slate-800 rounded px-2 py-1.5 mb-2">
            {info.formula}
          </p>
          <p className="text-xs text-slate-300 leading-relaxed">{info.relevance}</p>
        </div>
      )}
    </span>
  );
}

export function MethodologyGlossaryPanel() {
  return (
    <section className="rounded-xl bg-[#0D162B] border border-slate-800/90 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h3 className="text-base font-semibold text-white">Glosario Metodológico de Indicadores</h3>
        <span className="text-xs text-slate-400">Estandarización analítica · Proyecto 4</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-lg bg-[#070D1B] border border-slate-800/80 p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h4 className="text-sm font-semibold text-cyan-300">ER% · Tasa de Interacción</h4>
            <span className="text-xs font-mono text-slate-400">Engagement Rate</span>
          </div>
          <p className="text-xs font-mono text-slate-200 bg-[#0D162B] border border-slate-800 rounded px-3 py-2 mb-2.5">
            ER% = ((Me gusta + Comentarios) / Seguidores totales) × 100
          </p>
          <p className="text-xs text-slate-300 leading-relaxed">
            Normaliza las interacciones brutas según la base de seguidores de cada cuenta. Permite detectar comunidades altamente comprometidas independientemente de su escala de alcance nominal.
          </p>
        </div>

        <div className="rounded-lg bg-[#070D1B] border border-slate-800/80 p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h4 className="text-sm font-semibold text-amber-300">PPI · Índice de Rendimiento Inteligente</h4>
            <span className="text-xs font-mono text-slate-400">Page Performance Index</span>
          </div>
          <p className="text-xs font-mono text-slate-200 bg-[#0D162B] border border-slate-800 rounded px-3 py-2 mb-2.5">
            PPI = f(ER% ponderado, Consistencia Semanal, Crecimiento de Audiencia) ∈ [0, 100]
          </p>
          <p className="text-xs text-slate-300 leading-relaxed">
            Indicador compuesto utilizado para jerarquizar el podio 3D. Combina eficiencia de interacción y ritmo de crecimiento intermensual para identificar liderazgo algorítmico sostenido.
          </p>
        </div>
      </div>
    </section>
  );
}
