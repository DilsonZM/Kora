import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test } from 'bun:test';
import {
  cacheExerciseBank,
  cachePlan,
  cacheProfile,
  clearSyncQueue,
  enqueueSync,
  getCachedExercises,
  getCachedPlan,
  getCachedProfile,
  getSyncQueue,
  pendingSyncCount,
  resetDbConnection,
} from '../src/db/indexedDb';
import { generateWeeklyPlan, todayTasks, updateStreak } from '../src/lib/plan';
import { flushSyncQueue } from '../src/services/sync';
import type {
  ConversationSession,
  GameAttempt,
  TestResult,
  UserError,
  UserProfile,
  WeeklyPlan,
} from '../src/types';

function makeProfile(): UserProfile {
  return {
    userId: 'user-1',
    displayName: 'Ana',
    learningGoal: 'Viajar',
    interests: ['daily_life', 'travel'],
    dailyMinutes: 15,
    comprehensionLevel: 'A2',
    speakingLevel: null,
    speakingAssessed: false,
    diagnosticCompleted: true,
    streak: 0,
    lastPracticeDate: null,
    preferences: { speechRate: 0.95 },
  };
}

/** Cliente Supabase falso que registra las inserciones y simula claves únicas. */
class FakeSupabase {
  attempts = new Map<string, any>();
  errors = new Map<string, any>();
  tests = new Map<string, any>();
  profiles = new Map<string, any>();
  plans = new Map<string, any>();
  sessions = new Map<string, any>();
  turns = new Map<string, any>();
  failNext = false;

  from(table: string) {
    const self = this;
    const builder: any = {
      _row: null as any,
      _conflict: '' as string,
      upsert(row: any, opts?: { onConflict?: string }) {
        this._row = row;
        this._conflict = opts?.onConflict ?? '';
        return this;
      },
      select() {
        return this;
      },
      single() {
        let id = 'row-id';
        if (this._row?.client_session_id) id = `session-${this._row.client_session_id}`;
        // Registrar también en inserciones que terminan con .single().
        if (table === 'conversation_sessions' && this._row) {
          self.sessions.set(`${this._row.user_id}:${this._row.client_session_id}`, this._row);
        }
        return Promise.resolve({ data: { id }, error: null });
      },
      then(resolve: (v: any) => void, reject?: (e: any) => void) {
        try {
          if (self.failNext) {
            self.failNext = false;
            throw new Error('network down');
          }
          const row = this._row;
          if (table === 'game_attempts') {
            const key = `${row.user_id}:${row.client_event_id}`;
            if (self.attempts.has(key)) {
              // Upsert idempotente: no duplica.
              resolve({ data: null, error: null });
              return;
            }
            self.attempts.set(key, row);
          } else if (table === 'user_errors') {
            self.errors.set(`${row.user_id}:${row.error_key}`, row);
          } else if (table === 'test_results') {
            self.tests.set(`${row.user_id}:${row.client_event_id}`, row);
          } else if (table === 'profiles') {
            self.profiles.set(row.user_id, row);
          } else if (table === 'weekly_plans') {
            self.plans.set(`${row.user_id}:${row.week_start}`, row);
          } else if (table === 'conversation_sessions') {
            self.sessions.set(`${row.user_id}:${row.client_session_id}`, row);
          } else if (table === 'conversation_turns') {
            for (const t of Array.isArray(row) ? row : [row]) {
              self.turns.set(`${t.session_id}:${t.client_turn_id}`, t);
            }
          }
          resolve({ data: null, error: null });
        } catch (e) {
          reject?.(e);
        }
      },
    };
    return builder;
  }
}

describe('Persistencia local y cola de sincronización idempotente', () => {
  beforeEach(async () => {
    resetDbConnection();
    await clearSyncQueue();
    // Limpiar stores usados.
    const idb = await import('../src/db/indexedDb');
    const db = await idb.getDb();
    await db.clear('attempts_cache');
    await db.clear('errors_cache');
    await db.clear('tests_cache');
    await db.clear('exercises');
    await db.clear('profile_cache');
    await db.clear('plan_cache');
  });

  test('enqueueSync no duplica el mismo clientEventId', async () => {
    const item = {
      clientEventId: 'evt-1',
      entity: 'attempt' as const,
      payload: { hello: 'world' },
      createdAt: new Date().toISOString(),
    };
    expect(await enqueueSync(item)).toBe(true);
    expect(await enqueueSync(item)).toBe(false);
    expect(await pendingSyncCount()).toBe(1);
  });

  test('los intentos offline se sincronizan una sola vez de forma idempotente', async () => {
    const client = new FakeSupabase() as any;
    const userId = 'user-1';

    const attempt: GameAttempt = {
      clientEventId: 'evt-game-1',
      gameType: 'trivia',
      exerciseId: 'trivia-a2-daily-1',
      cefrLevel: 'A2',
      topic: 'daily_life',
      prompt: 'Elige la oración correcta',
      userAnswer: 'Yesterday I go',
      correctAnswer: 'Yesterday I went',
      isCorrect: false,
      timeMs: 3400,
      errorKey: 'go->went',
      occurredAt: new Date().toISOString(),
    };

    await enqueueSync({
      clientEventId: attempt.clientEventId,
      entity: 'attempt',
      payload: attempt,
      createdAt: attempt.occurredAt,
    });
    // Intentar encolar de nuevo el mismo evento: no debe duplicarse.
    await enqueueSync({
      clientEventId: attempt.clientEventId,
      entity: 'attempt',
      payload: attempt,
      createdAt: attempt.occurredAt,
    });
    expect(await pendingSyncCount()).toBe(1);

    // Primer flush: sincroniza 1 vez y vacía la cola.
    const result1 = await flushSyncQueue(client, userId);
    expect(result1.synced).toBe(1);
    expect(result1.failed).toBe(0);
    expect(client.attempts.size).toBe(1);
    expect(await pendingSyncCount()).toBe(0);

    // Reenviar el mismo evento (p. ej. re-sincronización): el servidor no duplica.
    await enqueueSync({
      clientEventId: attempt.clientEventId,
      entity: 'attempt',
      payload: attempt,
      createdAt: attempt.occurredAt,
    });
    const result2 = await flushSyncQueue(client, userId);
    expect(result2.synced).toBe(1);
    expect(client.attempts.size).toBe(1);
    expect(await pendingSyncCount()).toBe(0);
  });

  test('un fallo de red conserva el elemento en cola y lo reintenta después', async () => {
    const client = new FakeSupabase() as any;
    const attempt: GameAttempt = {
      clientEventId: 'evt-retry-1',
      gameType: 'trivia',
      exerciseId: 'x',
      cefrLevel: 'A1',
      topic: 'daily_life',
      prompt: 'p',
      userAnswer: 'a',
      correctAnswer: 'b',
      isCorrect: true,
      timeMs: 1000,
      occurredAt: new Date().toISOString(),
    };
    await enqueueSync({
      clientEventId: attempt.clientEventId,
      entity: 'attempt',
      payload: attempt,
      createdAt: attempt.occurredAt,
    });

    client.failNext = true;
    const failed = await flushSyncQueue(client, 'user-1');
    expect(failed.failed).toBe(1);
    expect(await pendingSyncCount()).toBe(1);
    const queue = await getSyncQueue();
    expect(queue[0].attempts).toBe(1);
    expect(queue[0].lastError).toContain('network down');

    const retried = await flushSyncQueue(client, 'user-1');
    expect(retried.synced).toBe(1);
    expect(await pendingSyncCount()).toBe(0);
    expect(client.attempts.size).toBe(1);
  });

  test('sincroniza perfil, plan, errores, tests y sesiones con sus turnos', async () => {
    const client = new FakeSupabase() as any;
    const userId = 'user-2';

    const profile = makeProfile();
    profile.userId = userId;
    await enqueueSync({
      clientEventId: 'profile-1',
      entity: 'profile',
      payload: profile,
      createdAt: new Date().toISOString(),
    });

    const plan: WeeklyPlan = generateWeeklyPlan(profile, [], new Date('2026-01-05T10:00:00Z'));
    await enqueueSync({
      clientEventId: 'plan-1',
      entity: 'plan',
      payload: plan,
      createdAt: new Date().toISOString(),
    });

    const error: UserError = {
      errorKey: 'go->went',
      wrong: 'go',
      right: 'went',
      originalSentence: 'Yesterday I go to work.',
      correctedSentence: 'Yesterday I went to work.',
      ruleEs: 'Pasado simple.',
      category: 'past_simple',
      recognition: {
        next_review_at: null,
        interval_days: 0,
        ease: 2.5,
        reps: 0,
        lapses: 0,
        successes: 0,
        failures: 0,
        mastered: false,
      },
      production: {
        next_review_at: null,
        interval_days: 0,
        ease: 2.5,
        reps: 0,
        lapses: 0,
        successes: 0,
        failures: 0,
        mastered: false,
      },
      occurrenceCount: 1,
      lastSeenAt: new Date().toISOString(),
    };
    await enqueueSync({
      clientEventId: 'error-1',
      entity: 'error',
      payload: error,
      createdAt: new Date().toISOString(),
    });

    const testResult: TestResult = {
      clientEventId: 'test-1',
      takenAt: new Date().toISOString(),
      estimatedLevel: 'A2',
      comprehensionLevel: 'A2',
      speakingLevel: null,
      scores: { listening: 50, vocabulary: 60, grammar: 40, speaking: null },
      recurringErrors: ['go->went'],
      details: { answers: [] },
    };
    await enqueueSync({
      clientEventId: 'test-1',
      entity: 'test',
      payload: testResult,
      createdAt: new Date().toISOString(),
    });

    const session: ConversationSession = {
      clientSessionId: 'sess-1',
      topic: 'daily_life',
      topicLabel: 'Vida diaria',
      level: 'A2',
      levelMode: 'auto',
      phase: 'finished',
      status: 'completed',
      summary: 'Sesión de prueba',
      turns: [
        {
          id: 't1',
          turnIndex: 0,
          role: 'tutor',
          phase: 'greeting',
          textEn: 'Hi!',
          createdAt: new Date().toISOString(),
        },
        {
          id: 't2',
          turnIndex: 1,
          role: 'user',
          phase: 'active',
          textEn: 'Yesterday I go to work',
          createdAt: new Date().toISOString(),
        },
      ],
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
    };
    await enqueueSync({
      clientEventId: 'session-1',
      entity: 'session',
      payload: session,
      createdAt: new Date().toISOString(),
    });

    const result = await flushSyncQueue(client, userId);
    expect(result.synced).toBe(5);
    expect(result.failed).toBe(0);
    expect(client.profiles.size).toBe(1);
    expect(client.plans.size).toBe(1);
    expect(client.errors.size).toBe(1);
    expect(client.tests.size).toBe(1);
    expect(client.sessions.size).toBe(1);
    expect(client.turns.size).toBe(2);
    expect(await pendingSyncCount()).toBe(0);
  });

  test('caché local guarda perfil, banco de ejercicios y plan para uso offline', async () => {
    const profile = makeProfile();
    await cacheProfile(profile);
    expect((await getCachedProfile('user-1'))?.displayName).toBe('Ana');

    const plan = generateWeeklyPlan(profile, [], new Date('2026-01-05T10:00:00Z'));
    await cachePlan(plan);
    const cachedPlan = await getCachedPlan('user-1');
    expect(cachedPlan?.tasks.length).toBeGreaterThan(0);

    await cacheExerciseBank([
      { id: 'e1', question: 'q' },
      { id: 'e2', question: 'q2' },
    ]);
    const exercises = await getCachedExercises<{ id: string }>();
    expect(exercises.length).toBe(2);
  });

  test('plan semanal: 7 días, tareas con duración y repaso de errores; racha correcta', () => {
    const profile = makeProfile();
    const errors: UserError[] = [
      {
        errorKey: 'go->went',
        wrong: 'go',
        right: 'went',
        originalSentence: 'Yesterday I go to work.',
        correctedSentence: 'Yesterday I went to work.',
        ruleEs: 'Pasado simple: go → went.',
        category: 'past_simple',
        recognition: {
          next_review_at: null,
          interval_days: 0,
          ease: 2.5,
          reps: 0,
          lapses: 0,
          successes: 0,
          failures: 0,
          mastered: false,
        },
        production: {
          next_review_at: null,
          interval_days: 0,
          ease: 2.5,
          reps: 0,
          lapses: 0,
          successes: 0,
          failures: 0,
          mastered: false,
        },
        occurrenceCount: 1,
        lastSeenAt: new Date().toISOString(),
      },
    ];
    const now = new Date('2026-01-07T10:00:00Z'); // miércoles
    const plan = generateWeeklyPlan(profile, errors, now);
    expect(plan.weekStart).toBe('2026-01-05'); // lunes
    const days = new Set(plan.tasks.map((t) => t.date));
    expect(days.size).toBe(7);
    expect(plan.tasks.every((t) => t.durationMin > 0)).toBe(true);
    expect(plan.tasks.some((t) => t.type === 'review' && t.meta.errorKeys?.includes('go->went'))).toBe(true);
    expect(plan.tasks.some((t) => t.type === 'tutor')).toBe(true);
    expect(plan.tasks.some((t) => t.type === 'game')).toBe(true);

    const today = todayTasks(plan, now);
    expect(today.length).toBeGreaterThan(0);
    expect(today.every((t) => t.date === '2026-01-07')).toBe(true);

    // Racha
    const day1 = updateStreak(
      { ...profile, streak: 0, lastPracticeDate: null },
      new Date('2026-01-07T10:00:00Z'),
    );
    expect(day1).toEqual({ streak: 1, lastPracticeDate: '2026-01-07' });
    const sameDay = updateStreak(
      { ...profile, streak: 1, lastPracticeDate: '2026-01-07' },
      new Date('2026-01-07T20:00:00Z'),
    );
    expect(sameDay.streak).toBe(1);
    const nextDay = updateStreak(
      { ...profile, streak: 1, lastPracticeDate: '2026-01-07' },
      new Date('2026-01-08T09:00:00Z'),
    );
    expect(nextDay.streak).toBe(2);
    const broken = updateStreak(
      { ...profile, streak: 5, lastPracticeDate: '2026-01-01' },
      new Date('2026-01-08T09:00:00Z'),
    );
    expect(broken.streak).toBe(1);
  });
});
