import { create } from 'zustand';
import {
  cacheAttempt,
  cacheError,
  cachePlan,
  cacheProfile,
  cacheSession,
  cacheTest,
  enqueueSync,
  getCachedAttempts,
  getCachedErrors,
  getCachedSessions,
  getCachedTests,
  getDb,
  getLocalAccount,
  kvGet,
  kvSet,
  listLocalAccounts,
  pendingSyncCount,
  saveLocalAccount,
} from '../db/indexedDb';
import { generateWeeklyPlan, updateStreak } from '../lib/plan';
import { createSrsState, qualityFromAttempt, scheduleReview } from '../lib/srs';
import { checkApiHealth } from '../services/apiClient';
import { requestMicPermission } from '../services/speechService';
import { getMissingSupabaseVars, getSupabaseClient, isSupabaseConfigured } from '../services/supabase';
import { flushSyncQueue, pullRemoteState } from '../services/sync';
import type {
  CefrLevel,
  ConversationSession,
  GameAttempt,
  MissingConfig,
  SyncStatus,
  TestResult,
  UserError,
  UserProfile,
  WeeklyPlan,
} from '../types';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  isLocal: boolean;
}

interface AppState {
  ready: boolean;
  user: AuthUser | null;
  profile: UserProfile | null;
  plan: WeeklyPlan | null;
  errors: UserError[];
  tests: TestResult[];
  attempts: GameAttempt[];
  sessions: ConversationSession[];
  syncStatus: SyncStatus;
  pendingCount: number;
  missingCloudVars: MissingConfig[];
  missingTutorVars: MissingConfig[];
  tutorConfigured: boolean | null;
  lastSyncError: string | null;
  micStatus: 'granted' | 'denied' | 'unavailable' | 'unknown';
  isOnline: boolean;

  init: () => Promise<void>;
  refreshPending: () => Promise<void>;
  signUp: (email: string, password: string, displayName: string) => Promise<{ ok: boolean; error?: string }>;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  loadUserData: (userId: string) => Promise<void>;
  saveProfile: (patch: Partial<UserProfile>, options?: { silent?: boolean }) => Promise<void>;
  regeneratePlan: () => Promise<void>;
  completeTask: (taskId: string) => Promise<void>;
  recordAttempt: (attempt: GameAttempt, errorKey?: string) => Promise<void>;
  recordError: (params: {
    errorKey: string;
    wrong: string;
    right: string;
    originalSentence: string;
    correctedSentence: string;
    ruleEs: string;
    category: string;
    domain: 'recognition' | 'production';
    quality: number;
  }) => Promise<void>;
  recordTest: (result: TestResult) => Promise<void>;
  saveSession: (session: ConversationSession) => Promise<void>;
  syncNow: () => Promise<void>;
  requestMic: () => Promise<'granted' | 'denied' | 'unavailable'>;
  checkConnectivity: () => Promise<void>;
}

const LOCAL_USER_KEY = 'kora-local-user';

async function hashPassword(password: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(password);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback simple (solo entorno sin crypto.subtle).
  let h = 0;
  for (let i = 0; i < password.length; i++) h = (h * 31 + password.charCodeAt(i)) | 0;
  return `fallback-${h}`;
}

function defaultProfile(userId: string): UserProfile {
  return {
    userId,
    displayName: 'Estudiante',
    learningGoal: '',
    interests: [],
    dailyMinutes: 15,
    comprehensionLevel: 'A1',
    speakingLevel: null,
    speakingAssessed: false,
    diagnosticCompleted: false,
    streak: 0,
    lastPracticeDate: null,
    preferences: { speechRate: 0.95, autoSpeak: true, theme: 'dark' },
  };
}

export const useAppStore = create<AppState>((set, get) => ({
  ready: false,
  user: null,
  profile: null,
  plan: null,
  errors: [],
  tests: [],
  attempts: [],
  sessions: [],
  syncStatus: isSupabaseConfigured ? 'pending' : 'local',
  pendingCount: 0,
  missingCloudVars: getMissingSupabaseVars(),
  missingTutorVars: [],
  tutorConfigured: null,
  lastSyncError: null,
  micStatus: 'unknown',
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,

  init: async () => {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    set({ isOnline: online });

    // Comprobar backend (tutor LLM configurado).
    const health = await checkApiHealth();
    if (health) {
      set({
        tutorConfigured: health.tutorConfigured,
        missingTutorVars: health.missing ?? [],
      });
    } else {
      set({
        tutorConfigured: false,
        missingTutorVars: [
          { key: 'TUTOR_BASE_URL', purpose: 'URL del proveedor LLM del tutor' },
          { key: 'TUTOR_MODEL', purpose: 'Modelo del tutor' },
          { key: 'TUTOR_API_KEY', purpose: 'Clave del proveedor LLM del tutor' },
        ],
      });
    }

    let user: AuthUser | null = null;

    if (isSupabaseConfigured) {
      const client = getSupabaseClient();
      if (client) {
        try {
          const { data } = await client.auth.getSession();
          const session = data.session;
          if (session?.user) {
            user = {
              id: session.user.id,
              email: session.user.email ?? '',
              displayName: (session.user.user_metadata?.display_name as string) ?? 'Estudiante',
              isLocal: false,
            };
          }
        } catch {
          // Sin red: intentar usuario local.
        }
      }
    }

    if (!user) {
      const localUserId = await kvGet<string>(LOCAL_USER_KEY);
      if (localUserId) {
        const accounts = await listLocalAccounts();
        const account = accounts.find((a) => a.userId === localUserId);
        if (account) {
          user = {
            id: account.userId,
            email: account.email,
            displayName: account.displayName,
            isLocal: true,
          };
        }
      }
    }

    set({ user });
    if (user) {
      await get().loadUserData(user.id);
    }
    await get().refreshPending();
    set({
      ready: true,
      syncStatus: isSupabaseConfigured ? (online ? 'pending' : 'pending') : 'local',
    });

    if (user && isSupabaseConfigured && online) {
      await get().syncNow();
    }
  },

  refreshPending: async () => {
    const count = await pendingSyncCount();
    const { syncStatus } = get();
    let status = syncStatus;
    if (!isSupabaseConfigured) status = 'local';
    else if (count > 0) status = 'pending';
    else status = get().isOnline ? 'online' : 'pending';
    set({ pendingCount: count, syncStatus: status });
  },

  signUp: async (email, password, displayName) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return { ok: false, error: 'Correo inválido.' };
    if (password.length < 6) return { ok: false, error: 'La contraseña debe tener al menos 6 caracteres.' };

    if (isSupabaseConfigured) {
      const client = getSupabaseClient();
      if (client) {
        const { data, error } = await client.auth.signUp({
          email: cleanEmail,
          password,
          options: { data: { display_name: displayName } },
        });
        if (error) {
          return { ok: false, error: error.message };
        }
        if (data.user && data.session) {
          const user: AuthUser = {
            id: data.user.id,
            email: cleanEmail,
            displayName,
            isLocal: false,
          };
          const profile = { ...defaultProfile(user.id), displayName };
          await cacheProfile(profile);
          await enqueueSync({
            clientEventId: `profile-${user.id}-${Date.now()}`,
            entity: 'profile',
            payload: profile,
            createdAt: new Date().toISOString(),
          });
          set({ user, profile });
          await get().syncNow();
          await get().refreshPending();
          return { ok: true };
        }
        // Requiere confirmación de correo: entrar en modo local hasta confirmar.
        return {
          ok: false,
          error: 'Cuenta creada. Revisa tu correo para confirmar y luego inicia sesión.',
        };
      }
    }

    // Modo local funcional.
    const existing = await getLocalAccount(cleanEmail);
    if (existing) return { ok: false, error: 'Ya existe una cuenta local con este correo.' };
    const userId = `local-${crypto.randomUUID()}`;
    const passwordHash = await hashPassword(password);
    await saveLocalAccount({
      userId,
      email: cleanEmail,
      displayName,
      passwordHash,
      createdAt: new Date().toISOString(),
    });
    await kvSet(LOCAL_USER_KEY, userId);
    const user: AuthUser = { id: userId, email: cleanEmail, displayName, isLocal: true };
    const profile = { ...defaultProfile(userId), displayName };
    await cacheProfile(profile);
    set({ user, profile });
    await get().refreshPending();
    return { ok: true };
  },

  signIn: async (email, password) => {
    const cleanEmail = email.trim().toLowerCase();

    if (isSupabaseConfigured) {
      const client = getSupabaseClient();
      if (client) {
        const { data, error } = await client.auth.signInWithPassword({ email: cleanEmail, password });
        if (!error && data.user) {
          const user: AuthUser = {
            id: data.user.id,
            email: data.user.email ?? cleanEmail,
            displayName: (data.user.user_metadata?.display_name as string) ?? 'Estudiante',
            isLocal: false,
          };
          set({ user });
          await get().loadUserData(user.id);
          await get().syncNow();
          return { ok: true };
        }
        // Si falla Supabase, intentar cuenta local antes de devolver error.
        const local = await tryLocalSignIn(cleanEmail, password);
        if (local) return local;
        return { ok: false, error: error?.message ?? 'No se pudo iniciar sesión.' };
      }
    }

    const local = await tryLocalSignIn(cleanEmail, password);
    if (local) return local;
    return { ok: false, error: 'No existe una cuenta con ese correo en este dispositivo.' };
  },

  signOut: async () => {
    if (isSupabaseConfigured) {
      const client = getSupabaseClient();
      if (client) {
        try {
          await client.auth.signOut();
        } catch {
          // noop
        }
      }
    }
    await kvSet(LOCAL_USER_KEY, null);
    set({ user: null, profile: null, plan: null, errors: [], tests: [], attempts: [], sessions: [] });
  },

  loadUserData: async (userId) => {
    // 1) Cargar de caché local primero (funciona offline).
    const cachedProfile = await getCachedProfileSafe(userId);
    const cachedPlan = await getCachedPlanSafe(userId);
    const cachedErrors = await getCachedErrors();
    const cachedAttempts = await getCachedAttempts();
    const cachedTests = await getCachedTests();
    const cachedSessions = await getCachedSessions();

    set({
      profile: cachedProfile ?? get().profile ?? defaultProfile(userId),
      plan: cachedPlan ?? get().plan ?? null,
      errors: cachedErrors,
      attempts: cachedAttempts,
      tests: cachedTests,
      sessions: cachedSessions,
    });

    // 2) Si hay nube y conexión, traer estado remoto.
    if (isSupabaseConfigured && get().isOnline && get().user && !get().user?.isLocal) {
      const remote = await pullRemoteState();
      if (remote) {
        if (remote.profile) {
          const profile: UserProfile = {
            userId,
            displayName: remote.profile.display_name ?? 'Estudiante',
            learningGoal: remote.profile.learning_goal ?? '',
            interests: remote.profile.interests ?? [],
            dailyMinutes: remote.profile.daily_minutes ?? 15,
            comprehensionLevel: remote.profile.comprehension_level ?? 'A1',
            speakingLevel: remote.profile.speaking_level ?? null,
            speakingAssessed: Boolean(remote.profile.speaking_assessed),
            diagnosticCompleted: Boolean(remote.profile.diagnostic_completed),
            streak: remote.profile.streak ?? 0,
            lastPracticeDate: remote.profile.last_practice_date ?? null,
            preferences: remote.profile.preferences ?? {},
          };
          await cacheProfile(profile);
          set({ profile });
        }
        if (remote.plan) {
          const plan: WeeklyPlan = {
            userId,
            weekStart: remote.plan.week_start,
            goal: remote.plan.goal ?? '',
            tasks: remote.plan.tasks ?? [],
            isActive: remote.plan.is_active ?? true,
          };
          await cachePlan(plan);
          set({ plan });
        }
        if (remote.errors.length > 0) {
          const errors: UserError[] = remote.errors.map((e: any) => ({
            errorKey: e.error_key,
            wrong: e.wrong,
            right: e.right,
            originalSentence: e.original_sentence,
            correctedSentence: e.corrected_sentence,
            ruleEs: e.rule_es,
            category: e.category,
            recognition: e.recognition_state ?? createSrsState(),
            production: e.production_state ?? createSrsState(),
            occurrenceCount: e.occurrence_count ?? 1,
            lastSeenAt: e.last_seen_at,
          }));
          for (const err of errors) await cacheError(err);
          set({ errors });
        }
        if (remote.tests.length > 0) {
          const tests: TestResult[] = remote.tests.map((t: any) => ({
            clientEventId: t.client_event_id ?? t.id,
            takenAt: t.taken_at,
            estimatedLevel: t.estimated_level,
            comprehensionLevel: t.comprehension_level,
            speakingLevel: t.speaking_level,
            scores: {
              listening: Number(t.listening_score ?? 0),
              vocabulary: Number(t.vocabulary_score ?? 0),
              grammar: Number(t.grammar_score ?? 0),
              speaking: t.speaking_score !== null ? Number(t.speaking_score) : null,
            },
            recurringErrors: t.recurring_errors ?? [],
            details: t.details ?? { answers: [] },
          }));
          for (const test of tests) await cacheTest(test);
          set({ tests });
        }
        if (remote.attempts.length > 0) {
          const attempts: GameAttempt[] = remote.attempts.map((a: any) => ({
            clientEventId: a.client_event_id,
            gameType: a.game_type,
            exerciseId: a.exercise_id,
            cefrLevel: a.cefr_level,
            topic: a.topic,
            prompt: a.prompt,
            userAnswer: a.user_answer,
            correctAnswer: a.correct_answer,
            isCorrect: a.is_correct,
            timeMs: a.time_ms,
            errorKey: a.error_key,
            occurredAt: a.occurred_at,
          }));
          set({ attempts });
        }
      }
    }
  },

  saveProfile: async (patch, options) => {
    const user = get().user;
    if (!user) return;
    const current = get().profile ?? defaultProfile(user.id);
    const next: UserProfile = { ...current, ...patch, userId: user.id, updatedAt: new Date().toISOString() };
    await cacheProfile(next);
    set({ profile: next });

    // Encolar sincronización.
    if (!user.isLocal && isSupabaseConfigured) {
      await enqueueSync({
        clientEventId: `profile-${user.id}-${Date.now()}`,
        entity: 'profile',
        payload: next,
        createdAt: new Date().toISOString(),
      });
      if (!options?.silent) await get().syncNow();
      await get().refreshPending();
    }
  },

  regeneratePlan: async () => {
    const { profile, errors, user } = get();
    if (!profile || !user) return;
    const plan = generateWeeklyPlan(profile, errors);
    await cachePlan(plan);
    set({ plan });
    if (!user.isLocal && isSupabaseConfigured) {
      await enqueueSync({
        clientEventId: `plan-${user.id}-${plan.weekStart}-${Date.now()}`,
        entity: 'plan',
        payload: plan,
        createdAt: new Date().toISOString(),
      });
      await get().syncNow();
      await get().refreshPending();
    }
  },

  completeTask: async (taskId) => {
    const { plan, profile, user } = get();
    if (!plan) return;
    const tasks = plan.tasks.map((t) => (t.id === taskId ? { ...t, status: 'done' as const } : t));
    const nextPlan: WeeklyPlan = { ...plan, tasks, updatedAt: new Date().toISOString() };
    await cachePlan(nextPlan);
    set({ plan: nextPlan });

    if (profile) {
      const streakInfo = updateStreak(profile);
      await get().saveProfile({ streak: streakInfo.streak, lastPracticeDate: streakInfo.lastPracticeDate });
    }
    if (user && !user.isLocal && isSupabaseConfigured) {
      await enqueueSync({
        clientEventId: `plan-${user.id}-${plan.weekStart}-${Date.now()}`,
        entity: 'plan',
        payload: nextPlan,
        createdAt: new Date().toISOString(),
      });
      await get().refreshPending();
    }
  },

  recordAttempt: async (attempt, errorKey) => {
    await cacheAttempt(attempt);
    set((state) => ({ attempts: [...state.attempts, attempt] }));

    if (errorKey) {
      const existing = get().errors.find((e) => e.errorKey === errorKey);
      const quality = qualityFromAttempt(attempt.isCorrect, attempt.timeMs);
      if (existing) {
        const recognition = scheduleReview(existing.recognition, quality);
        const updated: UserError = { ...existing, recognition, lastSeenAt: attempt.occurredAt };
        await cacheError(updated);
        set((state) => ({ errors: state.errors.map((e) => (e.errorKey === errorKey ? updated : e)) }));
        if (get().user && !get().user?.isLocal && isSupabaseConfigured) {
          await enqueueSync({
            clientEventId: `error-${errorKey}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            entity: 'error',
            payload: updated,
            createdAt: new Date().toISOString(),
          });
        }
      }
    }

    const user = get().user;
    if (user && !user.isLocal && isSupabaseConfigured) {
      await enqueueSync({
        clientEventId: attempt.clientEventId,
        entity: 'attempt',
        payload: attempt,
        createdAt: new Date().toISOString(),
      });
      if (get().isOnline) {
        await get().syncNow();
      } else {
        await get().refreshPending();
      }
    }
  },

  recordError: async (params) => {
    const existing = get().errors.find((e) => e.errorKey === params.errorKey);
    const now = new Date().toISOString();
    const domain = params.domain;
    let updated: UserError;

    if (existing) {
      const state = scheduleReview(existing[domain], params.quality);
      updated = {
        ...existing,
        [domain]: state,
        occurrenceCount: existing.occurrenceCount + 1,
        lastSeenAt: now,
      };
    } else {
      const base = createSrsState();
      const state = scheduleReview(base, params.quality);
      updated = {
        errorKey: params.errorKey,
        wrong: params.wrong,
        right: params.right,
        originalSentence: params.originalSentence,
        correctedSentence: params.correctedSentence,
        ruleEs: params.ruleEs,
        category: params.category,
        recognition: domain === 'recognition' ? state : base,
        production: domain === 'production' ? state : base,
        occurrenceCount: 1,
        lastSeenAt: now,
      };
    }

    await cacheError(updated);
    set((state) => ({
      errors: existing
        ? state.errors.map((e) => (e.errorKey === params.errorKey ? updated : e))
        : [...state.errors, updated],
    }));

    const user = get().user;
    if (user && !user.isLocal && isSupabaseConfigured) {
      await enqueueSync({
        clientEventId: `error-${params.errorKey}-${Date.now()}`,
        entity: 'error',
        payload: updated,
        createdAt: now,
      });
      if (get().isOnline) await get().syncNow();
      else await get().refreshPending();
    }
  },

  recordTest: async (result) => {
    await cacheTest(result);
    set((state) => ({ tests: [...state.tests, result] }));

    const user = get().user;
    if (user && !user.isLocal && isSupabaseConfigured) {
      await enqueueSync({
        clientEventId: result.clientEventId,
        entity: 'test',
        payload: result,
        createdAt: new Date().toISOString(),
      });
      if (get().isOnline) await get().syncNow();
      else await get().refreshPending();
    }
  },

  saveSession: async (session) => {
    await cacheSession(session);
    set((state) => {
      const exists = state.sessions.some((s) => s.clientSessionId === session.clientSessionId);
      return {
        sessions: exists
          ? state.sessions.map((s) => (s.clientSessionId === session.clientSessionId ? session : s))
          : [...state.sessions, session],
      };
    });

    const user = get().user;
    if (user && !user.isLocal && isSupabaseConfigured) {
      await enqueueSync({
        clientEventId: `session-${session.clientSessionId}-${session.turns.length}-${session.status}`,
        entity: 'session',
        payload: session,
        createdAt: new Date().toISOString(),
      });
      if (get().isOnline) await get().syncNow();
      else await get().refreshPending();
    }
  },

  syncNow: async () => {
    if (!isSupabaseConfigured) {
      set({ syncStatus: 'local' });
      return;
    }
    const user = get().user;
    const client = getSupabaseClient();
    if (!user || user.isLocal || !client) {
      set({ syncStatus: 'local' });
      return;
    }
    set({ lastSyncError: null });
    try {
      const result = await flushSyncQueue(client, user.id);
      await get().refreshPending();
      if (result.failed > 0) {
        set({
          lastSyncError: `${result.failed} elemento(s) no se pudieron sincronizar.`,
          syncStatus: 'pending',
        });
      } else {
        set({ syncStatus: 'online' });
      }
    } catch (error) {
      set({
        lastSyncError: error instanceof Error ? error.message : 'Error de sincronización',
        syncStatus: 'pending',
      });
    }
  },

  requestMic: async () => {
    const status = await requestMicPermission();
    set({ micStatus: status });
    return status;
  },

  checkConnectivity: async () => {
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    set({ isOnline: online });
    if (online) await get().syncNow();
    else await get().refreshPending();
  },
}));

async function tryLocalSignIn(
  email: string,
  password: string,
): Promise<{ ok: boolean; error?: string } | null> {
  const account = await getLocalAccount(email);
  if (!account) return null;
  const hash = await hashPassword(password);
  if (hash !== account.passwordHash) return { ok: false, error: 'Contraseña incorrecta.' };
  await kvSet(LOCAL_USER_KEY, account.userId);
  const user: AuthUser = {
    id: account.userId,
    email: account.email,
    displayName: account.displayName,
    isLocal: true,
  };
  useAppStore.setState({ user });
  await useAppStore.getState().loadUserData(user.id);
  await useAppStore.getState().refreshPending();
  return { ok: true };
}

async function getCachedProfileSafe(userId: string): Promise<UserProfile | undefined> {
  try {
    const db = await getDb();
    return await db.get('profile_cache', userId);
  } catch {
    return undefined;
  }
}

async function getCachedPlanSafe(userId: string): Promise<WeeklyPlan | undefined> {
  try {
    const db = await getDb();
    return await db.get('plan_cache', userId);
  } catch {
    return undefined;
  }
}

export function levelSummary(level: CefrLevel | null): string {
  return level ?? 'Sin evaluar';
}
