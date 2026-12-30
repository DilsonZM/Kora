import { topicLabel } from '../data/topics';
import type { CefrLevel, PlanTask, UserError, UserProfile, WeeklyPlan } from '../types';
import { dueErrors } from './srs';

export function startOfWeek(date: Date = new Date()): string {
  const d = new Date(date);
  const day = d.getDay() === 0 ? 7 : d.getDay(); // lunes = 1
  d.setDate(d.getDate() - (day - 1));
  d.setHours(0, 0, 0, 0);
  return toDateKey(d);
}

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function dateDateKey(date: Date): string {
  return toDateKey(date);
}

export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

function pickTopic(profile: UserProfile, dayIndex: number): string {
  const available = profile.interests.filter((i) => topicLabel(i) !== 'Tema libre');
  const fallback = ['daily_life', 'travel', 'interviews', 'tech_english'];
  const pool = available.length > 0 ? available : fallback;
  return pool[dayIndex % pool.length] ?? 'daily_life';
}

/**
 * Crea un plan semanal local ajustado a la meta y a las dificultades del usuario.
 * Distribuye las tareas entre los días según los minutos diarios disponibles.
 */
export function generateWeeklyPlan(
  profile: UserProfile,
  errors: UserError[],
  now: Date = new Date(),
): WeeklyPlan {
  const weekStart = startOfWeek(now);
  const level: CefrLevel = profile.comprehensionLevel;
  const minutes = Math.max(5, profile.dailyMinutes);
  const due = dueErrors(errors, now, 'recognition', 12);
  const tasks: PlanTask[] = [];
  const todayKey = toDateKey(now);

  for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
    const dateKey = addDaysToKey(weekStart, dayIndex);
    const isToday = dateKey === todayKey;
    const topic = pickTopic(profile, dayIndex);
    const baseDuration = Math.max(5, Math.round(minutes * 0.6));
    const tasksForDay: PlanTask[] = [];

    // 1) Sesión con el tutor (cada día).
    tasksForDay.push({
      id: `task-${dateKey}-tutor`,
      dayIndex,
      date: dateKey,
      type: 'tutor',
      title: `Conversación: ${topicLabel(topic)}`,
      description: `Habla con Kora sobre ${topicLabel(topic).toLowerCase()} en nivel ${level}.`,
      durationMin: baseDuration,
      status: 'pending',
      meta: { topic, level, focus: 'speaking' },
    });

    // 2) Juego de refuerzo (días alternos).
    const gameTypes = ['fill_blank', 'matching', 'trivia'] as const;
    const gameType = gameTypes[dayIndex % gameTypes.length];
    const gameDuration = Math.max(4, Math.round(minutes * 0.25));
    tasksForDay.push({
      id: `task-${dateKey}-game`,
      dayIndex,
      date: dateKey,
      type: 'game',
      title:
        gameType === 'fill_blank' ? 'Completar oraciones' : gameType === 'matching' ? 'Emparejar' : 'Trivia',
      description:
        gameType === 'fill_blank'
          ? 'Construye frases correctas con palabras mezcladas.'
          : gameType === 'matching'
            ? 'Une español e inglés con dos toques o arrastrando.'
            : 'Preguntas de texto y escucha con explicación.',
      durationMin: gameDuration,
      status: 'pending',
      meta: { topic, level, gameType, focus: 'recognition' },
    });

    // 3) Repaso espaciado de errores vencidos (si hay).
    const dayErrors = due.slice(dayIndex * 2, dayIndex * 2 + 2);
    if (dayErrors.length > 0) {
      const errorKeys = dayErrors.map((e) => e.errorKey);
      tasksForDay.push({
        id: `task-${dateKey}-review`,
        dayIndex,
        date: dateKey,
        type: 'review',
        title: `Repaso: ${dayErrors[0].wrong} → ${dayErrors[0].right}`,
        description:
          `Repasa ${dayErrors.length} error(es): ${dayErrors.map((e) => `${e.wrong} → ${e.right}`).join(', ')}. ` +
          'Primero un juego y después cuéntalo hablando.',
        durationMin: Math.max(4, Math.round(minutes * 0.2)),
        status: 'pending',
        meta: {
          topic,
          level,
          errorKeys,
          focus: 'production',
          productionPrompt: buildProductionPrompt(dayErrors, topic),
        },
      });
    }

    // 4) Test de nivel (domingo o cada 7 días).
    if (dayIndex === 6 || (isToday && profile.lastPracticeDate === null && dayIndex === 0)) {
      tasksForDay.push({
        id: `task-${dateKey}-test`,
        dayIndex,
        date: dateKey,
        type: 'test',
        title: 'Test de nivel',
        description: 'Comprueba tu nivel con preguntas nuevas de dificultad comparable.',
        durationMin: Math.max(6, Math.round(minutes * 0.5)),
        status: 'pending',
        meta: { topic, level, focus: 'assessment' },
      });
    }

    tasks.push(...tasksForDay);
  }

  // Si sobra tiempo, añadir ejercicios extras en días sin repaso.
  const usedIds = new Set(tasks.map((t) => `${t.date}-${t.meta.gameType ?? t.type}`));
  for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
    const dateKey = addDaysToKey(weekStart, dayIndex);
    const hasReview = tasks.some((t) => t.date === dateKey && t.type === 'review');
    if (!hasReview && minutes >= 15 && !usedIds.has(`${dateKey}-extra`)) {
      tasks.push({
        id: `task-${dateKey}-review-extra`,
        dayIndex,
        date: dateKey,
        type: 'review',
        title: 'Práctica extra adaptativa',
        description: 'Ejercicios seleccionados según tu probabilidad de acierto.',
        durationMin: Math.max(4, Math.round(minutes * 0.15)),
        status: 'pending',
        meta: { topic: pickTopic(profile, dayIndex), level, focus: 'recognition' },
      });
      usedIds.add(`${dateKey}-extra`);
    }
  }

  tasks.sort((a, b) => {
    if (a.date === b.date) return a.id.localeCompare(b.id);
    return a.date.localeCompare(b.date);
  });

  return {
    userId: profile.userId,
    weekStart,
    goal: profile.learningGoal,
    tasks,
    isActive: true,
    updatedAt: now.toISOString(),
  };
}

export function buildProductionPrompt(errors: UserError[], topic: string): string {
  const first = errors[0];
  if (!first) return `Talk about ${topicLabel(topic).toLowerCase()} using the past tense.`;
  if (first.category === 'past_simple' || /went|did|had|was|were|bought/.test(first.right.toLowerCase())) {
    return 'Now tell me something you did yesterday using the past tense.';
  }
  return `Now use the correct form "${first.right}" in a sentence about ${topicLabel(topic).toLowerCase()}.`;
}

export function todayTasks(plan: WeeklyPlan | null, now: Date = new Date()): PlanTask[] {
  if (!plan) return [];
  const today = toDateKey(now);
  return plan.tasks.filter((t) => t.date === today);
}

export function taskStatusLabel(status: PlanTask['status']): string {
  if (status === 'done') return 'Completada';
  if (status === 'skipped') return 'Omitida';
  return 'Pendiente';
}

export function totalMinutes(tasks: PlanTask[]): number {
  return tasks.reduce((sum, t) => sum + t.durationMin, 0);
}

/** Actualiza la racha: +1 si la última práctica fue ayer, 1 si es hoy, se mantiene si ya practicó hoy. */
export function updateStreak(
  profile: UserProfile,
  now: Date = new Date(),
): { streak: number; lastPracticeDate: string } {
  const today = toDateKey(now);
  if (profile.lastPracticeDate === today) {
    return { streak: Math.max(1, profile.streak), lastPracticeDate: today };
  }
  const yesterday = addDaysToKey(today, -1);
  if (profile.lastPracticeDate === yesterday) {
    return { streak: profile.streak + 1, lastPracticeDate: today };
  }
  return { streak: 1, lastPracticeDate: today };
}
