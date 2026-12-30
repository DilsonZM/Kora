import { describe, expect, test } from 'bun:test';
import { createApiApp } from '../server/app';

describe('API /api (Hono, compatible con Vercel Functions)', () => {
  test('GET /api/health informa configuración sin exponer secretos', async () => {
    const app = createApiApp();
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.ok).toBe(true);
    expect(typeof data.tutorConfigured).toBe('boolean');
    expect(JSON.stringify(data)).not.toContain('apiKey');
    expect(Array.isArray(data.missing)).toBe(true);
  });

  test('POST /api/tutor/turn sin TUTOR_API_KEY responde 503 con variables faltantes (práctica local)', async () => {
    const prev = process.env.TUTOR_API_KEY;
    Reflect.deleteProperty(process.env, 'TUTOR_API_KEY');
    try {
      const app = createApiApp();
      const res = await app.request('/api/tutor/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Yesterday I go to work',
          history: [],
          level: 'A2',
          topic: 'daily_life',
          topicLabel: 'Vida diaria',
          phase: 'active',
          turnCount: 1,
          maxTurns: 6,
        }),
      });
      expect(res.status).toBe(503);
      const data = (await res.json()) as any;
      expect(data.configured).toBe(false);
      expect(data.missing.some((m: any) => m.key === 'TUTOR_API_KEY')).toBe(true);
    } finally {
      if (prev) process.env.TUTOR_API_KEY = prev;
    }
  });

  test('POST /api/tutor/turn con tutor configurado llama al LLM y devuelve turno en JSON', async () => {
    const prevKey = process.env.TUTOR_API_KEY;
    const prevBase = process.env.TUTOR_BASE_URL;
    const prevModel = process.env.TUTOR_MODEL;
    process.env.TUTOR_API_KEY = 'test-key';
    process.env.TUTOR_BASE_URL = 'https://example.invalid/v1';
    process.env.TUTOR_MODEL = 'deepseek-v4.1-flash';

    const originalFetch = globalThis.fetch;
    let calledUrl = '';
    let calledAuth = '';
    globalThis.fetch = (async (url: any, init: any) => {
      calledUrl = String(url);
      calledAuth = init?.headers?.Authorization ?? '';
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  replyEn: 'Oh, you went to work yesterday! What did you do there?',
                  translationEs: '¡Ah, fuiste a trabajar ayer! ¿Qué hiciste allí?',
                  correction: {
                    wrong: 'go',
                    right: 'went',
                    ruleEs: 'Pasado simple: go → went.',
                    original: 'Yesterday I go to work',
                    corrected: 'Yesterday I went to work',
                    category: 'past_simple',
                    errorKey: 'go->went',
                  },
                  confusionDetected: false,
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as any;

    try {
      const app = createApiApp();
      const res = await app.request('/api/tutor/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Yesterday I go to work',
          history: [],
          level: 'A2',
          topic: 'daily_life',
          topicLabel: 'Vida diaria',
          phase: 'active',
          turnCount: 1,
          maxTurns: 6,
        }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.replyEn).toContain('went');
      expect(data.correction.errorKey).toBe('go->went');
      expect(calledUrl).toBe('https://example.invalid/v1/chat/completions');
      expect(calledAuth).toBe('Bearer test-key');
    } finally {
      globalThis.fetch = originalFetch;
      if (prevKey) process.env.TUTOR_API_KEY = prevKey;
      else Reflect.deleteProperty(process.env, 'TUTOR_API_KEY');
      if (prevBase) process.env.TUTOR_BASE_URL = prevBase;
      else Reflect.deleteProperty(process.env, 'TUTOR_BASE_URL');
      if (prevModel) process.env.TUTOR_MODEL = prevModel;
      else Reflect.deleteProperty(process.env, 'TUTOR_MODEL');
    }
  });

  test('POST /api/tutor/turn usa corrección local si el LLM falla o responde mal', async () => {
    const prevKey = process.env.TUTOR_API_KEY;
    process.env.TUTOR_API_KEY = 'test-key';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'Plain text reply without json' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as any;
    try {
      const app = createApiApp();
      const res = await app.request('/api/tutor/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'Yesterday I go to work',
          history: [],
          level: 'A2',
          topic: 'daily_life',
          topicLabel: 'Vida diaria',
          phase: 'active',
          turnCount: 1,
          maxTurns: 6,
        }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as any;
      expect(data.replyEn).toContain('Plain text reply');
      expect(data.correction.right).toBe('went');
    } finally {
      globalThis.fetch = originalFetch;
      if (prevKey) process.env.TUTOR_API_KEY = prevKey;
      else Reflect.deleteProperty(process.env, 'TUTOR_API_KEY');
    }
  });

  test('rutas /api desconocidas devuelven 404 JSON', async () => {
    const app = createApiApp();
    const res = await app.request('/api/unknown');
    expect(res.status).toBe(404);
  });
});
