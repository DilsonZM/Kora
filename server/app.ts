import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { findCorrection } from '../src/lib/corrections';
import type { CefrLevel, Correction, TutorPhase, TutorTurnResult } from '../src/types';

/**
 * Backend API (compatible con Vercel Functions y Bun local).
 * Las variables TUTOR_BASE_URL, TUTOR_MODEL y TUTOR_API_KEY SOLO viven aquí.
 */

interface Env {
  TUTOR_BASE_URL?: string;
  TUTOR_MODEL?: string;
  TUTOR_API_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

function readEnv(key: keyof Env): string {
  const fromProcess = typeof process !== 'undefined' ? process.env[key] : undefined;
  if (fromProcess) return fromProcess.trim();
  // En Vercel/Workers puede estar en el binding/env global
  const g = globalThis as Record<string, any>;
  const fromGlobal = g.__ENV__?.[key] ?? g.process?.env?.[key];
  return typeof fromGlobal === 'string' ? fromGlobal.trim() : '';
}

function tutorConfig() {
  const baseUrl = readEnv('TUTOR_BASE_URL') || 'https://opencode.ai/inference/openai/v1';
  const model = readEnv('TUTOR_MODEL') || 'deepseek-v4.1-flash';
  const apiKey = readEnv('TUTOR_API_KEY');
  const configured = Boolean(apiKey && baseUrl && model);
  return { baseUrl, model, apiKey, configured };
}

function missingTutorVars() {
  const missing: { key: string; purpose: string }[] = [];
  if (!readEnv('TUTOR_BASE_URL'))
    missing.push({
      key: 'TUTOR_BASE_URL',
      purpose: 'URL del proveedor LLM del tutor (ej. https://opencode.ai/inference/openai/v1)',
    });
  if (!readEnv('TUTOR_MODEL'))
    missing.push({ key: 'TUTOR_MODEL', purpose: 'Modelo del tutor (ej. deepseek-v4.1-flash)' });
  if (!readEnv('TUTOR_API_KEY'))
    missing.push({ key: 'TUTOR_API_KEY', purpose: 'Clave del proveedor LLM del tutor (solo backend)' });
  // TUTOR_BASE_URL y TUTOR_MODEL tienen defaults; solo API_KEY es obligatoria para activar la nube.
  return missing.filter((m) => m.key === 'TUTOR_API_KEY');
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface TutorRequest {
  message: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
  level: CefrLevel;
  topic: string;
  topicLabel: string;
  phase: TutorPhase;
  turnCount: number;
  maxTurns: number;
  action?: 'turn' | 'opening' | 'closing';
}

function buildSystemPrompt(req: TutorRequest): string {
  return [
    'You are Kora, a friendly English tutor for Spanish-speaking learners.',
    `Session topic: ${req.topicLabel} (${req.topic}). Learner CEFR level: ${req.level}.`,
    `Phase: ${req.phase}. Turn ${req.turnCount} of ${req.maxTurns}.`,
    'Rules:',
    '- Speak in simple English appropriate to the level.',
    '- Let the learner finish their idea, then correct at most ONE important error per turn.',
    '- Use the format for corrections only when there is an error: "Oh, you **went** to work yesterday! What did you do there?"',
    '- If the learner is confused, rephrase simply and offer a short hint in Spanish.',
    '- When turnCount >= maxTurns, give a short guided closing and praise.',
    '- Never mention being an AI model. Keep replies under 60 words.',
    'Respond as strict JSON with keys: replyEn (string), translationEs (string), correction (null or {wrong,right,ruleEs,original,corrected,category,errorKey}), confusionDetected (boolean).',
  ].join('\n');
}

function parseJsonReply(text: string): Partial<TutorTurnResult> | null {
  try {
    // Extraer el primer bloque JSON.
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return null;
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed;
  } catch {
    return null;
  }
}

export function createApiApp() {
  const app = new Hono();

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );
  app.use(
    '/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  // Health: informa qué está configurado sin exponer secretos.
  app.get('/api/health', (c) => {
    const cfg = tutorConfig();
    return c.json({
      ok: true,
      tutorConfigured: cfg.configured,
      tutorModel: cfg.configured ? cfg.model : null,
      tutorBaseUrl: cfg.configured ? cfg.baseUrl : null,
      missing: missingTutorVars(),
    });
  });

  // Tutor: turno de conversación. Si no hay TUTOR_API_KEY, responde 503 con detalle
  // para que el cliente use el motor local.
  app.post('/api/tutor/turn', async (c) => {
    const cfg = tutorConfig();
    if (!cfg.configured) {
      return c.json(
        {
          configured: false,
          missing: missingTutorVars(),
          error: 'Tutor LLM no configurado. Se usará práctica guiada local.',
        },
        503,
      );
    }

    let body: TutorRequest;
    try {
      body = (await c.req.json()) as TutorRequest;
    } catch {
      return c.json({ error: 'JSON inválido' }, 400);
    }

    const messages: ChatMessage[] = [{ role: 'system', content: buildSystemPrompt(body) }];
    for (const turn of body.history ?? []) {
      messages.push({ role: turn.role, content: turn.content });
    }
    messages.push({ role: 'user', content: body.message || '(opening)' });

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20000);
      const response = await fetch(`${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model,
          messages,
          temperature: 0.7,
          max_tokens: 350,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        return c.json(
          { configured: true, error: `LLM ${response.status}`, detail: detail.slice(0, 300) },
          502,
        );
      }

      const data = (await response.json()) as any;
      const content: string = data?.choices?.[0]?.message?.content ?? '';
      const parsed = parseJsonReply(content);

      if (!parsed || !parsed.replyEn) {
        // Fallback: usar el texto plano como respuesta.
        return c.json({
          configured: true,
          replyEn: content.slice(0, 400) || 'Sorry, could you repeat that?',
          translationEs: '',
          correction: findCorrection(body.message),
          phase: body.turnCount + 1 >= body.maxTurns ? 'closing' : 'active',
          finished: body.turnCount + 1 >= body.maxTurns,
          confusionDetected: false,
          source: 'cloud',
        });
      }

      const correction: Correction | null = parsed.correction ?? findCorrection(body.message);
      const phase = parsed.phase ?? (body.turnCount + 1 >= body.maxTurns ? 'closing' : 'active');

      const result: TutorTurnResult = {
        replyEn: String(parsed.replyEn),
        translationEs: String(parsed.translationEs ?? ''),
        correction,
        phase,
        finished: phase === 'closing',
        confusionDetected: Boolean(parsed.confusionDetected),
        source: 'cloud',
      };
      return c.json({ configured: true, ...result });
    } catch (error) {
      return c.json(
        {
          configured: true,
          error: error instanceof Error ? error.message : 'Error llamando al tutor',
        },
        502,
      );
    }
  });

  // Fallback API.
  app.all('/api/*', (c) => c.json({ error: 'Ruta no encontrada' }, 404));

  return app;
}
