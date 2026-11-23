import { useState } from 'react';
import { Send, Sparkles, X } from 'lucide-react';
import { apiUrl } from '../utils/api.ts';

interface AnalyticsCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  geminiConfigured: boolean;
}

interface ChatMessage {
  role: 'user' | 'assistant' | 'error';
  text: string;
}

const SUGGESTED_PROMPTS = [
  '¿Qué actor lidera el índice PPI y cuál es su evolución frente al mes anterior?',
  '¿Qué formato y canal mediático genera el mayor ER% en la base actual?',
  'Resume los hallazgos principales de los términos semánticos más activos.',
];

export function AnalyticsCopilotDrawer({ open, onClose, geminiConfigured }: AnalyticsCopilotDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text: 'Soy el módulo de Analítica Profunda de Proyecto 4. Consulta sobre el ranking PPI, tasas ER%, desempeño por formato o tendencias de conceptos indexados.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const sendQuestion = async (question: string) => {
    const q = question.trim();
    if (!q || loading) return;
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setInput('');
    setLoading(true);
    try {
      const resp = await fetch(apiUrl('/api/analytics/ask'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setMessages((prev) => [
          ...prev,
          { role: 'error', text: data.error || 'No se pudo obtener respuesta del motor analítico.' },
        ]);
      } else {
        setMessages((prev) => [...prev, { role: 'assistant', text: data.answer }]);
      }
    } catch {
      setMessages((prev) => [...prev, { role: 'error', text: 'Error de conexión con el servidor.' }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-[#0D162B] border-l border-slate-800 shadow-2xl flex flex-col">
      <div className="px-5 py-4 border-b border-slate-800 bg-[#070D1B] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-4 h-4 text-cyan-300" />
          <div>
            <h3 className="text-sm font-bold text-white">Analítica Profunda AI</h3>
            <p className="text-[11px] text-slate-400">
              {geminiConfigured ? 'Motor Gemini conectado en servidor' : 'Requiere GEMINI_API_KEY en Secrets'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar asistente analítico"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`rounded-xl p-3.5 text-xs leading-relaxed whitespace-pre-wrap ${
              msg.role === 'user'
                ? 'bg-cyan-400/15 border border-cyan-400/35 text-cyan-50 ml-8'
                : msg.role === 'error'
                  ? 'bg-rose-500/15 border border-rose-500/40 text-rose-200'
                  : 'bg-[#070D1B] border border-slate-800 text-slate-200 mr-4'
            }`}
          >
            {msg.text}
          </div>
        ))}
        {loading && (
          <div className="rounded-xl bg-[#070D1B] border border-slate-800 p-3 text-xs text-slate-400 mr-4">
            Analizando métricas de base de datos...
          </div>
        )}
      </div>

      <div className="p-4 border-t border-slate-800 bg-[#070D1B] space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => void sendQuestion(p)}
              disabled={loading}
              className="text-left text-[11px] px-2.5 py-1.5 rounded-lg bg-[#0D162B] border border-slate-800 text-slate-300 hover:border-cyan-400/50 hover:text-white transition-colors cursor-pointer"
            >
              {p}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(input);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Consulta sobre indicadores o tendencias..."
            className="flex-1 rounded-lg bg-[#0D162B] border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Enviar consulta"
            className="p-2 rounded-lg bg-cyan-400 text-[#070D1B] hover:bg-cyan-300 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
