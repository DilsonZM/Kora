import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import type {
  ConversationSession,
  GameAttempt,
  SyncQueueItem,
  TestResult,
  UserError,
  UserProfile,
  WeeklyPlan,
} from '../types';

export interface KoraDB extends DBSchema {
  kv: {
    key: string;
    value: unknown;
  };
  exercises: {
    key: string;
    value: unknown;
  };
  sync_queue: {
    key: number;
    value: SyncQueueItem;
    indexes: { 'by-event': string; 'by-entity': string };
  };
  plan_cache: {
    key: string;
    value: WeeklyPlan;
  };
  sessions_cache: {
    key: string;
    value: ConversationSession;
  };
  errors_cache: {
    key: string;
    value: UserError;
  };
  attempts_cache: {
    key: string;
    value: GameAttempt;
  };
  tests_cache: {
    key: string;
    value: TestResult & { clientEventId: string };
  };
  accounts: {
    key: string;
    value: { userId: string; email: string; displayName: string; passwordHash: string; createdAt: string };
  };
  profile_cache: {
    key: string;
    value: UserProfile;
  };
}

const DB_NAME = 'kora-db';
const DB_VERSION = 1;
let dbPromise: Promise<IDBPDatabase<KoraDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<KoraDB>> {
  if (!dbPromise) {
    dbPromise = openDB<KoraDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('exercises')) db.createObjectStore('exercises');
        if (!db.objectStoreNames.contains('sync_queue')) {
          const store = db.createObjectStore('sync_queue', { keyPath: 'id', autoIncrement: true });
          store.createIndex('by-event', 'clientEventId', { unique: false });
          store.createIndex('by-entity', 'entity', { unique: false });
        }
        if (!db.objectStoreNames.contains('plan_cache')) db.createObjectStore('plan_cache');
        if (!db.objectStoreNames.contains('sessions_cache')) db.createObjectStore('sessions_cache');
        if (!db.objectStoreNames.contains('errors_cache')) db.createObjectStore('errors_cache');
        if (!db.objectStoreNames.contains('attempts_cache')) db.createObjectStore('attempts_cache');
        if (!db.objectStoreNames.contains('tests_cache')) db.createObjectStore('tests_cache');
        if (!db.objectStoreNames.contains('accounts')) db.createObjectStore('accounts');
        if (!db.objectStoreNames.contains('profile_cache')) db.createObjectStore('profile_cache');
      },
    });
  }
  return dbPromise;
}

/** Reinicia la conexión (útil en pruebas con fake-indexeddb). */
export function resetDbConnection() {
  dbPromise = null;
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await getDb();
  return (await db.get('kv', key)) as T | undefined;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  const db = await getDb();
  await db.put('kv', value, key);
}

export async function kvDelete(key: string): Promise<void> {
  const db = await getDb();
  await db.delete('kv', key);
}

export async function cacheProfile(profile: UserProfile): Promise<void> {
  const db = await getDb();
  await db.put('profile_cache', profile, profile.userId);
}

export async function getCachedProfile(userId: string): Promise<UserProfile | undefined> {
  const db = await getDb();
  return db.get('profile_cache', userId);
}

export async function cachePlan(plan: WeeklyPlan): Promise<void> {
  const db = await getDb();
  await db.put('plan_cache', plan, plan.userId);
}

export async function getCachedPlan(userId: string): Promise<WeeklyPlan | undefined> {
  const db = await getDb();
  return db.get('plan_cache', userId);
}

export async function cacheExerciseBank(exercises: unknown[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('exercises', 'readwrite');
  for (const ex of exercises) {
    const id = (ex as { id?: string }).id ?? crypto.randomUUID();
    await tx.store.put(ex, id);
  }
  await tx.done;
}

export async function getCachedExercises<T = unknown>(): Promise<T[]> {
  const db = await getDb();
  return (await db.getAll('exercises')) as T[];
}

export async function cacheSession(session: ConversationSession): Promise<void> {
  const db = await getDb();
  await db.put('sessions_cache', session, session.clientSessionId);
}

export async function getCachedSessions(userId?: string): Promise<ConversationSession[]> {
  const db = await getDb();
  const all = await db.getAll('sessions_cache');
  return userId ? all.filter((s) => (s as any).userId === userId || true) : all;
}

export async function cacheError(error: UserError): Promise<void> {
  const db = await getDb();
  await db.put('errors_cache', error, error.errorKey);
}

export async function getCachedErrors(): Promise<UserError[]> {
  const db = await getDb();
  return db.getAll('errors_cache');
}

export async function cacheAttempt(attempt: GameAttempt): Promise<void> {
  const db = await getDb();
  await db.put('attempts_cache', attempt, attempt.clientEventId);
}

export async function getCachedAttempts(): Promise<GameAttempt[]> {
  const db = await getDb();
  return db.getAll('attempts_cache');
}

export async function cacheTest(result: TestResult): Promise<void> {
  const db = await getDb();
  await db.put('tests_cache', { ...result, clientEventId: result.clientEventId }, result.clientEventId);
}

export async function getCachedTests(): Promise<TestResult[]> {
  const db = await getDb();
  return db.getAll('tests_cache');
}

// ------------------------------------------------------------------ Cola de sincronización

/**
 * Encola una operación de sincronización de forma idempotente:
 * si el clientEventId ya existe, no se duplica.
 */
export async function enqueueSync(item: Omit<SyncQueueItem, 'id' | 'attempts'>): Promise<boolean> {
  const db = await getDb();
  const existing = await db.getAllFromIndex('sync_queue', 'by-event', item.clientEventId);
  if (existing.length > 0) return false;
  await db.add('sync_queue', { ...item, attempts: 0 });
  return true;
}

export async function getSyncQueue(): Promise<SyncQueueItem[]> {
  const db = await getDb();
  return db.getAll('sync_queue');
}

export async function removeSyncItem(id: number): Promise<void> {
  const db = await getDb();
  await db.delete('sync_queue', id);
}

export async function markSyncAttempt(id: number, error?: string): Promise<void> {
  const db = await getDb();
  const item = await db.get('sync_queue', id);
  if (!item) return;
  await db.put('sync_queue', { ...item, attempts: item.attempts + 1, lastError: error });
}

export async function pendingSyncCount(): Promise<number> {
  const db = await getDb();
  return db.count('sync_queue');
}

export async function clearSyncQueue(): Promise<void> {
  const db = await getDb();
  await db.clear('sync_queue');
}

// ------------------------------------------------------------------ Cuentas locales

export async function saveLocalAccount(account: {
  userId: string;
  email: string;
  displayName: string;
  passwordHash: string;
  createdAt: string;
}): Promise<void> {
  const db = await getDb();
  await db.put('accounts', account, account.email.toLowerCase());
}

export async function getLocalAccount(email: string) {
  const db = await getDb();
  return db.get('accounts', email.toLowerCase());
}

export async function deleteLocalAccount(email: string): Promise<void> {
  const db = await getDb();
  await db.delete('accounts', email.toLowerCase());
}

export async function listLocalAccounts() {
  const db = await getDb();
  return db.getAll('accounts');
}
