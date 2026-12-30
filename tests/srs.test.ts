import { describe, expect, test } from 'bun:test';
import {
  DAY_MS,
  createSrsState,
  dueErrors,
  errorMastery,
  isDue,
  qualityFromAttempt,
  recallProbability,
  scheduleReview,
} from '../src/lib/srs';
import type { UserError } from '../src/types';

function makeError(key: string, overrides: Partial<UserError> = {}): UserError {
  return {
    errorKey: key,
    wrong: 'go',
    right: 'went',
    originalSentence: 'Yesterday I go to work.',
    correctedSentence: 'Yesterday I went to work.',
    ruleEs: 'Pasado simple: go → went.',
    category: 'past_simple',
    recognition: createSrsState(),
    production: createSrsState(),
    occurrenceCount: 1,
    lastSeenAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('Repetición espaciada (SRS)', () => {
  test('un fallo reinicia el intervalo y programa repaso en 1 día', () => {
    const base = { ...createSrsState(), interval_days: 10, reps: 3, ease: 2.5 };
    const now = new Date('2026-01-10T10:00:00Z');
    const next = scheduleReview(base, 1, now);
    expect(next.interval_days).toBe(1);
    expect(next.reps).toBe(0);
    expect(next.failures).toBe(1);
    expect(next.lapses).toBe(1);
    expect(next.mastered).toBe(false);
    expect(new Date(next.next_review_at!).getTime() - now.getTime()).toBe(DAY_MS);
  });

  test('los aciertos aumentan el intervalo (1 → 3 → factor de facilidad)', () => {
    const now = new Date('2026-01-10T10:00:00Z');
    const s1 = scheduleReview(createSrsState(), 4, now);
    expect(s1.interval_days).toBe(1);
    expect(s1.reps).toBe(1);

    const s2 = scheduleReview(s1, 4, now);
    expect(s2.interval_days).toBe(3);
    expect(s2.reps).toBe(2);

    const s3 = scheduleReview(s2, 4, now);
    expect(s3.interval_days).toBeGreaterThanOrEqual(4);
    expect(s3.successes).toBe(3);
  });

  test('marca como dominado tras varios aciertos y un intervalo largo', () => {
    let state = createSrsState();
    const now = new Date('2026-01-10T10:00:00Z');
    for (let i = 0; i < 5; i++) state = scheduleReview(state, 5, now);
    expect(state.interval_days).toBeGreaterThanOrEqual(21);
    expect(state.mastered).toBe(true);
  });

  test('isDue detecta errores nuevos y vencidos, e ignora dominados', () => {
    const now = new Date('2026-01-10T10:00:00Z');
    expect(isDue(createSrsState(), now)).toBe(true);
    expect(
      isDue({ ...createSrsState(), next_review_at: new Date('2026-01-09T00:00:00Z').toISOString() }, now),
    ).toBe(true);
    expect(
      isDue({ ...createSrsState(), next_review_at: new Date('2026-01-12T00:00:00Z').toISOString() }, now),
    ).toBe(false);
    expect(isDue({ ...createSrsState(), mastered: true }, now)).toBe(false);
  });

  test('dueErrors prioriza los errores con más fallos', () => {
    const now = new Date('2026-01-10T10:00:00Z');
    const a = makeError('a', { recognition: { ...createSrsState(), failures: 0 } });
    const b = makeError('b', { recognition: { ...createSrsState(), failures: 3 } });
    const list = dueErrors([a, b], now, 'recognition');
    expect(list[0].errorKey).toBe('b');
  });

  test('calidad según intento y tiempo', () => {
    expect(qualityFromAttempt(false, 2000)).toBe(1);
    expect(qualityFromAttempt(true, 2000)).toBe(5);
    expect(qualityFromAttempt(true, 6000)).toBe(4);
    expect(qualityFromAttempt(true, 12000)).toBe(3);
  });

  test('recallProbability baja con el tiempo y errorMastery crece con aciertos', () => {
    const now = new Date('2026-01-10T10:00:00Z');
    const fresh = {
      ...createSrsState(),
      interval_days: 3,
      ease: 2.5,
      next_review_at: new Date(now.getTime() + 2 * DAY_MS).toISOString(),
    };
    const overdue = {
      ...createSrsState(),
      interval_days: 3,
      ease: 2.5,
      next_review_at: new Date(now.getTime() - 5 * DAY_MS).toISOString(),
    };
    expect(recallProbability(fresh, now)).toBeGreaterThan(recallProbability(overdue, now));

    const learned = scheduleReview(scheduleReview(createSrsState(), 5, now), 5, now);
    expect(errorMastery(learned)).toBeGreaterThan(errorMastery(createSrsState()));
  });
});
