import type { SupabaseClient } from '@supabase/supabase-js';
import { getSyncQueue, markSyncAttempt, removeSyncItem } from '../db/indexedDb';
import { getCachedProfile } from '../db/indexedDb';
import type { ConversationSession, SyncQueueItem, UserError, UserProfile, WeeklyPlan } from '../types';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';

export interface SyncResult {
  synced: number;
  failed: number;
  skipped: number;
}

/**
 * Sincroniza la cola local con Supabase de forma idempotente.
 * - Los intentos de juego usan `client_event_id` con `upsert(..., { onConflict })`
 *   y también una clave única en la base de datos, evitando duplicados.
 * - Cada elemento procesado con éxito se elimina de la cola.
 */
export async function flushSyncQueue(
  client: SupabaseClient | null = getSupabaseClient(),
  userId: string | null = null,
): Promise<SyncResult> {
  if (!client || !userId) return { synced: 0, failed: 0, skipped: 0 };
  const queue = await getSyncQueue();
  let synced = 0;
  let failed = 0;
  let skipped = 0;

  for (const item of queue) {
    try {
      const ok = await processQueueItem(client, userId, item);
      if (ok) {
        if (item.id !== undefined) await removeSyncItem(item.id);
        synced += 1;
      } else {
        skipped += 1;
      }
    } catch (error) {
      failed += 1;
      if (item.id !== undefined)
        await markSyncAttempt(item.id, error instanceof Error ? error.message : String(error));
    }
  }
  return { synced, failed, skipped };
}

async function processQueueItem(
  client: SupabaseClient,
  userId: string,
  item: SyncQueueItem,
): Promise<boolean> {
  switch (item.entity) {
    case 'profile': {
      const profile = item.payload as UserProfile;
      const row = profileToRow(profile, userId);
      const { error } = await client.from('profiles').upsert(row, { onConflict: 'user_id' });
      if (error) throw error;
      return true;
    }
    case 'plan': {
      const plan = item.payload as WeeklyPlan;
      const row = planToRow(plan, userId);
      const { error } = await client.from('weekly_plans').upsert(row, { onConflict: 'user_id,week_start' });
      if (error) throw error;
      return true;
    }
    case 'session': {
      const session = item.payload as ConversationSession;
      const row = sessionToRow(session, userId);
      const { data, error } = await client
        .from('conversation_sessions')
        .upsert(row, { onConflict: 'user_id,client_session_id' })
        .select('id')
        .single();
      if (error) throw error;
      // Guardar turnos si vienen incluidos.
      if (data?.id && session.turns.length > 0) {
        const turns = session.turns.map((turn) => ({
          user_id: userId,
          session_id: data.id,
          client_turn_id: turn.id,
          turn_index: turn.turnIndex,
          role: turn.role,
          phase: turn.phase,
          text_en: turn.textEn,
          text_original: turn.textOriginal ?? '',
          translation_es: turn.translationEs ?? '',
          correction: turn.correction ? JSON.stringify(turn.correction) : null,
          created_at: turn.createdAt,
        }));
        const { error: turnError } = await client
          .from('conversation_turns')
          .upsert(turns, { onConflict: 'session_id,client_turn_id' });
        if (turnError) throw turnError;
      }
      return true;
    }
    case 'turn': {
      // Los turnos se sincronizan junto con su sesión; si llegan solos se ignoran
      // hasta que la sesión esté sincronizada.
      return true;
    }
    case 'error': {
      const err = item.payload as UserError;
      const row = errorToRow(err, userId);
      const { error } = await client.from('user_errors').upsert(row, { onConflict: 'user_id,error_key' });
      if (error) throw error;
      return true;
    }
    case 'attempt': {
      const attempt = item.payload as {
        clientEventId: string;
        gameType: string;
        exerciseId: string;
        cefrLevel: string;
        topic: string;
        prompt: string;
        userAnswer: string;
        correctAnswer: string;
        isCorrect: boolean;
        timeMs: number;
        errorKey?: string | null;
        occurredAt: string;
      };
      const row = {
        user_id: userId,
        client_event_id: attempt.clientEventId,
        game_type: attempt.gameType,
        exercise_id: attempt.exerciseId,
        cefr_level: attempt.cefrLevel,
        topic: attempt.topic,
        prompt: attempt.prompt,
        user_answer: attempt.userAnswer,
        correct_answer: attempt.correctAnswer,
        is_correct: attempt.isCorrect,
        time_ms: attempt.timeMs,
        error_key: attempt.errorKey ?? null,
        occurred_at: attempt.occurredAt,
      };
      const { error } = await client
        .from('game_attempts')
        .upsert(row, { onConflict: 'user_id,client_event_id' });
      if (error) throw error;
      return true;
    }
    case 'test': {
      const test = item.payload as {
        clientEventId: string;
        takenAt: string;
        estimatedLevel: string;
        comprehensionLevel: string;
        speakingLevel: string | null;
        scores: { listening: number; vocabulary: number; grammar: number; speaking: number | null };
        recurringErrors: string[];
        details: unknown;
      };
      const row = {
        user_id: userId,
        client_event_id: test.clientEventId,
        taken_at: test.takenAt,
        estimated_level: test.estimatedLevel,
        comprehension_level: test.comprehensionLevel,
        speaking_level: test.speakingLevel,
        listening_score: test.scores.listening,
        vocabulary_score: test.scores.vocabulary,
        grammar_score: test.scores.grammar,
        speaking_score: test.scores.speaking,
        recurring_errors: test.recurringErrors,
        details: test.details,
      };
      const { error } = await client
        .from('test_results')
        .upsert(row, { onConflict: 'user_id,client_event_id' });
      if (error) throw error;
      return true;
    }
    default:
      return true;
  }
}

export function profileToRow(profile: UserProfile, userId: string) {
  return {
    user_id: userId,
    display_name: profile.displayName,
    learning_goal: profile.learningGoal,
    interests: profile.interests,
    daily_minutes: profile.dailyMinutes,
    comprehension_level: profile.comprehensionLevel,
    speaking_level: profile.speakingLevel,
    speaking_assessed: profile.speakingAssessed,
    diagnostic_completed: profile.diagnosticCompleted,
    streak: profile.streak,
    last_practice_date: profile.lastPracticeDate,
    preferences: profile.preferences,
    updated_at: new Date().toISOString(),
  };
}

export function planToRow(plan: WeeklyPlan, userId: string) {
  return {
    user_id: userId,
    week_start: plan.weekStart,
    goal: plan.goal,
    tasks: plan.tasks,
    is_active: plan.isActive,
    updated_at: new Date().toISOString(),
  };
}

export function sessionToRow(session: ConversationSession, userId: string) {
  return {
    user_id: userId,
    client_session_id: session.clientSessionId,
    topic: session.topic,
    topic_label: session.topicLabel,
    cefr_level: session.level,
    level_mode: session.levelMode,
    phase: session.phase,
    status: session.status,
    summary: session.summary,
    turn_count: session.turns.length,
    started_at: session.startedAt,
    ended_at: session.endedAt ?? null,
    updated_at: new Date().toISOString(),
  };
}

export function errorToRow(error: UserError, userId: string) {
  return {
    user_id: userId,
    error_key: error.errorKey,
    wrong: error.wrong,
    right: error.right,
    original_sentence: error.originalSentence,
    corrected_sentence: error.correctedSentence,
    rule_es: error.ruleEs,
    category: error.category,
    recognition_state: error.recognition,
    production_state: error.production,
    occurrence_count: error.occurrenceCount,
    last_seen_at: error.lastSeenAt,
  };
}

/** Descarga el estado del usuario desde Supabase para continuar en otro dispositivo. */
export async function pullRemoteState(client: SupabaseClient | null = getSupabaseClient()) {
  if (!client || !isSupabaseConfigured) return null;
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return null;

  const [profileRes, planRes, errorsRes, testsRes, attemptsRes] = await Promise.all([
    client.from('profiles').select('*').eq('user_id', user.id).maybeSingle(),
    client
      .from('weekly_plans')
      .select('*')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .order('week_start', { ascending: false })
      .limit(1)
      .maybeSingle(),
    client.from('user_errors').select('*').eq('user_id', user.id),
    client
      .from('test_results')
      .select('*')
      .eq('user_id', user.id)
      .order('taken_at', { ascending: false })
      .limit(20),
    client
      .from('game_attempts')
      .select('*')
      .eq('user_id', user.id)
      .order('occurred_at', { ascending: false })
      .limit(100),
  ]);

  void getCachedProfile;
  return {
    profile: profileRes.data,
    plan: planRes.data,
    errors: errorsRes.data ?? [],
    tests: testsRes.data ?? [],
    attempts: attemptsRes.data ?? [],
  };
}
