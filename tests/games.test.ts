import { describe, expect, test } from 'bun:test';
import { EXERCISE_BANK } from '../src/data/exerciseBank';
import {
  checkFillBlank,
  checkMatching,
  checkTrivia,
  correctAnswerText,
  exercisesFromError,
  selectExercises,
  shuffledMatching,
  shuffledWords,
} from '../src/lib/adaptive';
import { createSrsState } from '../src/lib/srs';
import type { FillBlankExercise, MatchingExercise, TriviaExercise, UserError } from '../src/types';

describe('Juegos y banco de ejercicios', () => {
  test('el banco tiene ejercicios por nivel y variantes suficientes para dos pruebas', () => {
    const byLevel = new Map<string, number>();
    for (const ex of EXERCISE_BANK) byLevel.set(ex.level, (byLevel.get(ex.level) ?? 0) + 1);
    for (const level of ['A1', 'A2', 'B1', 'B2', 'C1']) {
      expect(byLevel.get(level) ?? 0).toBeGreaterThanOrEqual(8);
    }
    const ids = new Set(EXERCISE_BANK.map((e) => e.id));
    expect(ids.size).toBe(EXERCISE_BANK.length);
  });

  test('trivia comprueba la opción correcta', () => {
    const ex = EXERCISE_BANK.find((e) => e.type === 'trivia') as TriviaExercise;
    expect(checkTrivia(ex, ex.correctIndex)).toBe(true);
    expect(checkTrivia(ex, (ex.correctIndex + 1) % ex.options.length)).toBe(false);
  });

  test('emparejar exige todos los pares correctos', () => {
    const ex = EXERCISE_BANK.find((e) => e.type === 'matching') as MatchingExercise;
    const good: Record<string, string> = {};
    for (const p of ex.pairs) good[p.id] = p.id;
    expect(checkMatching(ex, good)).toBe(true);

    const bad = { ...good };
    bad[ex.pairs[0].id] = ex.pairs[1].id;
    expect(checkMatching(ex, bad)).toBe(false);

    const columns = shuffledMatching(ex, 5);
    expect(columns.left.length).toBe(ex.pairs.length);
    expect(columns.right.length).toBe(ex.pairs.length);
    expect(columns.left.map((c) => c.id).sort()).toEqual(columns.right.map((c) => c.id).sort());
  });

  test('completar oraciones acepta respuestas alternativas y normaliza mayúsculas', () => {
    const ex = EXERCISE_BANK.find((e) => e.type === 'fill_blank') as FillBlankExercise;
    const answers = ex.blanks.map((b) => b.answers[0].toUpperCase());
    expect(checkFillBlank(ex, answers)).toBe(true);

    const wrong = ex.blanks.map(() => 'zzz');
    expect(checkFillBlank(ex, wrong)).toBe(false);

    const words = shuffledWords(ex, 3);
    expect(words.length).toBe(ex.words.length);
    expect(correctAnswerText(ex).length).toBeGreaterThan(0);
  });

  test('repetición espaciada: genera ejercicios sintéticos desde un error go → went', () => {
    const error: UserError = {
      errorKey: 'go->went',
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
    };
    const exercises = exercisesFromError(error, 'A2');
    expect(exercises.length).toBeGreaterThanOrEqual(2);
    expect(exercises.some((e) => e.type === 'trivia')).toBe(true);
    expect(exercises.some((e) => e.type === 'fill_blank')).toBe(true);
    expect(exercises.every((e) => e.errorKey === 'go->went')).toBe(true);
  });

  test('selección adaptativa prioriza errores vencidos sobre ejercicios normales', () => {
    const error: UserError = {
      errorKey: 'go->went',
      wrong: 'go',
      right: 'went',
      originalSentence: 'Yesterday I go to work.',
      correctedSentence: 'Yesterday I went to work.',
      ruleEs: 'Pasado simple: go → went.',
      category: 'past_simple',
      recognition: createSrsState(),
      production: createSrsState(),
      occurrenceCount: 2,
      lastSeenAt: new Date().toISOString(),
    };

    const selected = selectExercises({
      level: 'A2',
      errors: [error],
      count: 4,
      gameType: 'mixed',
      seed: 42,
      now: new Date('2026-01-10T10:00:00Z'),
    });
    expect(selected.length).toBeGreaterThan(0);
    expect(selected[0].reason).toBe('error_review');
    expect(selected[0].exercise.errorKey).toBe('go->went');

    // No repite ejercicios excluidos.
    const excluded = selectExercises({
      level: 'A2',
      count: 3,
      gameType: 'trivia',
      seed: 1,
      excludeIds: selected.map((s) => s.exercise.id),
    });
    for (const ex of excluded) {
      expect(selected.some((s) => s.exercise.id === ex.exercise.id)).toBe(false);
    }
  });

  test('selección adaptativa no repite ids y respeta el tipo de juego', () => {
    const selected = selectExercises({ level: 'B1', count: 5, gameType: 'matching', seed: 9 });
    expect(selected.length).toBeGreaterThan(0);
    expect(selected.every((s) => s.exercise.type === 'matching')).toBe(true);
    const ids = new Set(selected.map((s) => s.exercise.id));
    expect(ids.size).toBe(selected.length);
  });
});
