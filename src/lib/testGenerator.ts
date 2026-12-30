import { EXERCISE_BANK } from '../data/exerciseBank';
import type { CefrLevel, Exercise, SkillId } from '../types';
import { levelFromIndex, levelIndex } from './cefr';

export interface TestDefinition {
  variant: number;
  questions: { exercise: Exercise; skill: SkillId }[];
}

/**
 * Genera una prueba con preguntas nuevas de dificultad comparable.
 * `variant` alterna entre distintas preguntas del mismo nivel/habilidad.
 */
export function buildTest(level: CefrLevel, variant: number): TestDefinition {
  const questions: { exercise: Exercise; skill: SkillId }[] = [];
  const used = new Set<string>();
  const base = levelIndex(level);

  // 4 preguntas de gramática/vocabulario/escucha alrededor del nivel + 1 de escucha.
  const plan: { skill: SkillId; delta: number }[] = [
    { skill: 'grammar', delta: 0 },
    { skill: 'vocabulary', delta: 0 },
    { skill: 'listening', delta: 0 },
    { skill: 'grammar', delta: 1 },
  ];

  for (const item of plan) {
    const lvl = levelFromIndex(Math.max(0, Math.min(4, base + item.delta)));
    const picked = pickExercisesForTest({ level: lvl, skill: item.skill, count: 1, variant, exclude: used });
    for (const ex of picked) {
      used.add(ex.id);
      questions.push({ exercise: ex, skill: item.skill });
    }
  }

  // Siempre al menos una de escucha.
  if (!questions.some((q) => q.exercise.type === 'trivia' && q.exercise.mode === 'listening')) {
    const listening = pickExercisesForTest({
      level,
      skill: 'listening',
      count: 1,
      variant,
      exclude: used,
    })[0];
    if (listening) {
      used.add(listening.id);
      questions.push({ exercise: listening, skill: 'listening' });
    }
  }

  // Orden aleatorio reproducible por variante.
  const sorted = questions.sort((a, b) => levelIndex(a.exercise.level) - levelIndex(b.exercise.level));
  return { variant, questions: sorted };
}

export interface PickOptions {
  level: CefrLevel;
  skill: SkillId | 'mixed';
  count: number;
  variant: number;
  exclude?: Set<string>;
}

/** Selecciona ejercicios para una prueba, alternando según la variante. */
export function pickExercisesForTest(options: PickOptions): Exercise[] {
  const { level, skill, count, variant, exclude = new Set() } = options;
  const candidates = EXERCISE_BANK.filter((ex) => {
    if (ex.level !== level) return false;
    if (exclude.has(ex.id)) return false;
    if (skill === 'mixed') return true;
    if (skill === 'listening') return ex.type === 'trivia' && ex.mode === 'listening';
    return ex.skill === skill;
  });

  // Preferir ejercicios de trivia para pruebas.
  const trivia = candidates.filter((e) => e.type === 'trivia');
  const pool = trivia.length >= count ? trivia : candidates;
  if (pool.length === 0) {
    // Relajar nivel (±1) si no hay suficientes.
    const near = EXERCISE_BANK.filter(
      (ex) => Math.abs(levelIndex(ex.level) - levelIndex(level)) <= 1 && !exclude.has(ex.id),
    );
    return near.slice(0, count);
  }

  const start = Math.abs((variant - 1) * count) % pool.length;
  const result: Exercise[] = [];
  for (let i = 0; i < pool.length && result.length < count; i++) {
    result.push(pool[(start + i) % pool.length]);
  }
  return result;
}
