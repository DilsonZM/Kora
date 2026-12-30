import { EXERCISE_BANK } from '../data/exerciseBank';
import type { CefrLevel, Exercise, SkillId } from '../types';
import { type AbilityAnswer, type SpeakingSample, estimateAbility, estimateSpeaking } from './cefr';
import { pickExercisesForTest } from './testGenerator';

export interface DiagnosticQuestion {
  exercise: Exercise;
  skill: SkillId | 'mixed';
}

export interface DiagnosticResult {
  comprehensionLevel: CefrLevel;
  speakingLevel: CefrLevel | null;
  scores: { listening: number; vocabulary: number; grammar: number; speaking: number | null };
  explanationEs: string;
  speakingExplanationEs?: string;
  answers: AbilityAnswer[];
}

/**
 * Construye un diagnóstico breve con dificultad creciente.
 * Mezcla escucha, vocabulario y gramática de A1 a B2 (con opción C1).
 */
export function buildDiagnostic(variant = 1): DiagnosticQuestion[] {
  const levels: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];
  const questions: DiagnosticQuestion[] = [];

  for (const level of levels) {
    const grammar = pickExercisesForTest({ level, skill: 'grammar', count: 1, variant });
    const vocabOrListen = pickExercisesForTest({
      level,
      skill: variant % 2 === 0 ? 'vocabulary' : 'listening',
      count: 1,
      variant,
    });
    for (const ex of grammar) questions.push({ exercise: ex, skill: 'grammar' });
    for (const ex of vocabOrListen) questions.push({ exercise: ex, skill: ex.skill });
  }

  // Asegura al menos una pregunta de escucha.
  if (!questions.some((q) => q.exercise.type === 'trivia' && q.exercise.mode === 'listening')) {
    const listening = EXERCISE_BANK.find((e) => e.type === 'trivia' && e.mode === 'listening');
    if (listening) questions.unshift({ exercise: listening, skill: 'listening' });
  }

  // Orden por dificultad creciente.
  const order = { A1: 0, A2: 1, B1: 2, B2: 3, C1: 4, C2: 5 };
  return questions.sort((a, b) => order[a.exercise.level] - order[b.exercise.level]);
}

export function evaluateDiagnostic(
  questions: DiagnosticQuestion[],
  results: { exerciseId: string; correct: boolean }[],
  speaking: SpeakingSample | null,
): DiagnosticResult {
  const answers: AbilityAnswer[] = [];
  const bySkill = new Map<SkillId, AbilityAnswer[]>();

  for (const q of questions) {
    const r = results.find((x) => x.exerciseId === q.exercise.id);
    if (!r) continue;
    const answer: AbilityAnswer = { level: q.exercise.level, skill: q.skill, correct: r.correct };
    answers.push(answer);
    const skill = q.skill === 'mixed' ? q.exercise.skill : q.skill;
    if (!bySkill.has(skill)) bySkill.set(skill, []);
    bySkill.get(skill)!.push(answer);
  }

  const comprehensionAnswers = answers.filter((a) => a.skill !== 'speaking');
  const comprehension = estimateAbility(comprehensionAnswers);

  const percent = (list: AbilityAnswer[] | undefined) => {
    if (!list || list.length === 0) return 0;
    return Math.round((list.filter((a) => a.correct).length / list.length) * 100);
  };

  let speakingEstimate = null as ReturnType<typeof estimateSpeaking>;
  if (speaking) {
    speakingEstimate = estimateSpeaking(speaking);
  }

  const scores = {
    listening: percent(bySkill.get('listening')),
    vocabulary: percent(bySkill.get('vocabulary')),
    grammar: percent(bySkill.get('grammar')),
    speaking: speakingEstimate ? speakingEstimate.score : null,
  };

  const explanationParts = [
    `Comprensión (escucha, vocabulario y gramática): ${comprehension.explanationEs}`,
    speakingEstimate
      ? `Expresión oral: ${speakingEstimate.explanationEs}`
      : 'Expresión oral: pendiente. No se grabó audio real, así que no se puede estimar pronunciación ni fluidez todavía.',
  ];

  return {
    comprehensionLevel: comprehension.level,
    speakingLevel: speakingEstimate ? speakingEstimate.level : null,
    scores,
    explanationEs: explanationParts.join(' '),
    speakingExplanationEs: speakingEstimate?.explanationEs,
    answers,
  };
}

/** Comprueba que haya suficientes ejercicios por nivel para dos pruebas distintas. */
export function bankCoverage(): Record<CefrLevel, number> {
  const coverage = { A1: 0, A2: 0, B1: 0, B2: 0, C1: 0, C2: 0 } as Record<CefrLevel, number>;
  for (const ex of EXERCISE_BANK) coverage[ex.level] += 1;
  return coverage;
}
