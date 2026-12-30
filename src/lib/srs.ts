import type { ErrorDomain, SrsState, UserError } from '../types';

export const DAY_MS = 24 * 60 * 60 * 1000;

export function createSrsState(now: Date | string = new Date()): SrsState {
  void now;
  return {
    next_review_at: null,
    interval_days: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    successes: 0,
    failures: 0,
    mastered: false,
  };
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/**
 * Programador tipo SM-2.
 * quality: 0-2 = fallo, 3 = acierto difícil, 4 = acierto normal, 5 = acierto fácil.
 */
export function scheduleReview(state: SrsState, quality: number, now: Date | string = new Date()): SrsState {
  const nowDate = typeof now === 'string' ? new Date(now) : now;
  const q = Math.max(0, Math.min(5, quality));
  const next: SrsState = { ...state };

  if (q < 3) {
    next.failures += 1;
    next.lapses = state.lapses + 1;
    next.reps = 0;
    next.interval_days = 1;
    next.ease = Math.max(1.3, Number((state.ease - 0.2).toFixed(2)));
    next.mastered = false;
    next.next_review_at = addDays(nowDate, 1).toISOString();
    return next;
  }

  next.successes += 1;
  next.reps = state.reps + 1;
  if (q === 5) next.ease = Math.min(3.0, Number((state.ease + 0.1).toFixed(2)));
  if (q === 3) next.ease = Math.max(1.3, Number((state.ease - 0.15).toFixed(2)));

  let interval: number;
  if (next.reps === 1) interval = 1;
  else if (next.reps === 2) interval = 3;
  else interval = Math.max(4, Math.round(state.interval_days * next.ease));
  if (q === 3) interval = Math.max(1, Math.round(interval * 0.7));

  next.interval_days = interval;
  next.next_review_at = addDays(nowDate, interval).toISOString();
  next.mastered = interval >= 21 && next.reps >= 4;
  return next;
}

export function qualityFromAttempt(isCorrect: boolean, timeMs = 5000): number {
  if (!isCorrect) return 1;
  if (timeMs <= 4000) return 5;
  if (timeMs <= 9000) return 4;
  return 3;
}

export function isDue(state: SrsState, now: Date | string = new Date()): boolean {
  if (state.mastered) return false;
  if (!state.next_review_at) return true;
  const nowMs = (typeof now === 'string' ? new Date(now) : now).getTime();
  return new Date(state.next_review_at).getTime() <= nowMs;
}

export function dueErrors(
  errors: UserError[],
  now: Date | string = new Date(),
  domain: ErrorDomain = 'recognition',
  limit = 10,
): UserError[] {
  return errors
    .filter((e) => isDue(domain === 'recognition' ? e.recognition : e.production, now))
    .sort((a, b) => {
      const aState = domain === 'recognition' ? a.recognition : a.production;
      const bState = domain === 'recognition' ? b.recognition : b.production;
      // Errores nuevos o con más fallos primero.
      const aScore = (aState.next_review_at ? 0 : 1) + aState.failures - aState.successes * 0.2;
      const bScore = (bState.next_review_at ? 0 : 1) + bState.failures - bState.successes * 0.2;
      return bScore - aScore;
    })
    .slice(0, limit);
}

export function errorMastery(state: SrsState): number {
  if (state.mastered) return 1;
  const base = Math.min(1, state.interval_days / 21);
  const successRate =
    state.successes + state.failures > 0 ? state.successes / (state.successes + state.failures) : 0;
  return Number(Math.min(0.95, base * 0.6 + successRate * 0.4).toFixed(2));
}

/** Probabilidad estimada de recordar el error en este momento. */
export function recallProbability(state: SrsState, now: Date | string = new Date()): number {
  if (!state.next_review_at || state.interval_days <= 0) return 0.4;
  const nowMs = (typeof now === 'string' ? new Date(now) : now).getTime();
  const nextMs = new Date(state.next_review_at).getTime();
  const lastMs = nextMs - state.interval_days * DAY_MS;
  const elapsedDays = Math.max(0, (nowMs - lastMs) / DAY_MS);
  return Math.exp(-elapsedDays / Math.max(1, state.interval_days * state.ease));
}
