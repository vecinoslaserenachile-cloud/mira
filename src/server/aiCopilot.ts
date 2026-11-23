import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { DashboardPayload } from '../types/intel.ts';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function askAnalyticsCopilot(
  question: string,
  payload: DashboardPayload
): Promise<{ answer: string; model: string }> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error(
      'GEMINI_API_KEY no está configurada en el servidor. Configura la clave en Settings → Secrets para habilitar las respuestas analíticas en tiempo real.'
    );
  }

  const topAccountsSummary = payload.accounts
    .slice(0, 6)
    .map(
      (a) =>
        `#${a.rank} ${a.name} (${a.handle}): ER%=${a.latest_er}%, PPI=${a.latest_ppi}, Var ER=${a.er_delta_pts} pts, Formato líder=${a.dominant_format}`
    )
    .join('\n');

  const topTermsSummary = payload.terms
    .filter((t) => t.is_active)
    .slice(0, 8)
    .map((t) => `${t.term} [${t.cluster}]: ${t.mention_count} menciones, ER% medio=${t.avg_er}%, tendencia=${t.trend_delta}%`)
    .join('\n');

  const mediaSummary = payload.deep_listening.media_origins
    .map((m) => `${m.channel}: ${m.count} registros (${m.share_pct}%), ER% prom=${m.avg_er}%`)
    .join('\n');

  const systemInstruction = `Eres el Analista Estratégico de "Proyecto 4 · Plataforma Dinámica de Inteligencia Digital y Monitoreo Continuo".
Responde siempre en español neutro/latinoamericano profesional, de manera concisa, ejecutiva y basada estrictamente en los datos verificados de la base de datos proporcionados a continuación.
No menciones personas externas ni marcas ajenas al estudio. Si te preguntan por indicadores, recuerda explicar ER% o PPI con precisión cuantitativa.

DATOS EN VIVO DE LA BASE DE DATOS:
- Cuentas monitoreadas: ${payload.global_kpis.total_accounts}
- Publicaciones analizadas: ${payload.global_kpis.total_posts}
- ER% promedio global: ${payload.global_kpis.avg_er}% (${payload.global_kpis.er_change_pts} pts vs mes anterior)
- PPI medio global: ${payload.global_kpis.avg_ppi} pts (${payload.global_kpis.ppi_change_pts} pts intermensual)
- Volumen Real: ${payload.deep_listening.volumen_real} | Velocidad Viral: ${payload.deep_listening.velocidad_viral_uh} u/h | Polaridad positiva: ${payload.deep_listening.polaridad_positiva_pct}% | Tema crítico: ${payload.deep_listening.tema_critico}

TOP ACTORES:
${topAccountsSummary}

ORIGEN DE MENCIONES POR CANAL:
${mediaSummary}

CONCEPTOS Y TÉRMINOS INDEXADOS:
${topTermsSummary}`;

  const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: unknown = null;

  for (const modelName of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: question.trim(),
        config: {
          systemInstruction,
          ...(modelName === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        },
      });

      const text = response.text?.trim();
      if (text) {
        return { answer: text, model: modelName };
      }
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('503') && !msg.includes('UNAVAILABLE')) {
        throw err;
      }
    }
  }

  const rawMsg = lastError instanceof Error ? lastError.message : '';
  if (rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE')) {
    throw new Error(
      'El servicio de análisis AI presenta alta demanda temporal (503). Intenta nuevamente en unos segundos.'
    );
  }
  throw new Error('El modelo no devolvió contenido legible para esta consulta.');
}

export async function synthesizeExecutiveSpeech(
  text: string
): Promise<{ audioBase64: string; mimeType: string; voice: string }> {
  const ai = getAiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY no configurada en el servidor para síntesis de voz neuronal.');
  }

  const cleanText = text.trim().slice(0, 2400);
  if (!cleanText) {
    throw new Error('Texto vacío para narración.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [{ text: cleanText }],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Kore' },
        },
      },
    },
  });

  const inlinePart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  const base64Audio = inlinePart?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('El motor de voz no devolvió audio sintetizado.');
  }

  return {
    audioBase64: base64Audio,
    mimeType: inlinePart?.inlineData?.mimeType || 'audio/wav',
    voice: 'Kore',
  };
}

