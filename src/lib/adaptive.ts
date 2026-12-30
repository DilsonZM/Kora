import { EXERCISE_BANK } from '../data/exerciseBank';
import type {
  CefrLevel,
  Exercise,
  FillBlankExercise,
  GameType,
  MatchingExercise,
  SkillId,
  TriviaExercise,
  UserError,
} from '../types';
import { levelIndex } from './cefr';
import { normalizeAnswer } from './corrections';
import { recallProbability } from './srs';

export function getExerciseById(id: string): Exercise | undefined {
  return EXERCISE_BANK.find((e) => e.id === id);
}

/** Generador pseudoaleatorio determinista (mulberry32) para selección reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Crea ejercicios sintéticos a partir de errores del usuario para repaso espaciado. */
export function exercisesFromError(error: UserError, level: CefrLevel): Exercise[] {
  const result: Exercise[] = [];
  const wrong = error.wrong || error.originalSentence;
  const right = error.right || error.correctedSentence;
  if (!wrong || !right) return result;

  // Trivia: elegir la forma correcta
  if (
    error.correctedSentence &&
    error.originalSentence &&
    error.originalSentence !== error.correctedSentence
  ) {
    const distractors = [wrong, error.originalSentence];
    const options = Array.from(new Set([error.correctedSentence, ...distractors])).slice(0, 4);
    if (options.length >= 2) {
      const correctIndex = options.indexOf(error.correctedSentence);
      const trivia: TriviaExercise = {
        id: `err-trivia-${error.errorKey}`,
        type: 'trivia',
        level,
        topic: 'review',
        skill: /past|tense|auxiliary|agreement|verb/.test(error.category) ? 'grammar' : 'vocabulary',
        mode: 'text',
        question: `Elige la frase correcta: "${error.originalSentence}"`,
        options,
        correctIndex: correctIndex >= 0 ? correctIndex : 0,
        explanationEs: error.ruleEs || `${wrong} → ${right}`,
        errorKey: error.errorKey,
      };
      result.push(trivia);
    }
  }

  // Completar oración: rellenar con la forma correcta
  if (error.originalSentence && error.wrong && error.right) {
    const escaped = error.wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, 'i');
    const match = error.originalSentence.match(re);
    if (match && match.index !== undefined) {
      const before = error.originalSentence.slice(0, match.index);
      const after = error.originalSentence.slice(match.index + match[0].length);
      const distractorPool: Record<string, string[]> = {};
      // Distractores simples: el propio error y variaciones comunes
      const distractors = Array.from(
        new Set(
          [error.wrong, error.wrong + 's', error.wrong + 'ed', error.wrong + 'ing'].filter(
            (w) => w.toLowerCase() !== error.right.toLowerCase(),
          ),
        ),
      ).slice(0, 3);
      void distractorPool;
      const fill: FillBlankExercise = {
        id: `err-fill-${error.errorKey}`,
        type: 'fill_blank',
        level,
        topic: 'review',
        skill: 'grammar',
        sentenceParts: [before, after].length === 2 ? [before, after] : [error.originalSentence],
        blanks: [{ answers: [error.right], hintEs: error.ruleEs }],
        words: [error.right, ...distractors].slice(0, 4),
        explanationEs: error.ruleEs || `${wrong} → ${right}`,
        errorKey: error.errorKey,
      };
      result.push(fill);
    }
  }

  // Emparejar: relacionar error y corrección
  if (error.wrong && error.right && error.wrong.toLowerCase() !== error.right.toLowerCase()) {
    const matching: MatchingExercise = {
      id: `err-matching-${error.errorKey}`,
      type: 'matching',
      level,
      topic: 'review',
      skill: 'vocabulary',
      pairs: [
        { id: 'p1', es: `❌ ${error.wrong}`, en: `✅ ${error.right}` },
        { id: 'p2', es: 'regla', en: (error.ruleEs || 'forma correcta').slice(0, 48) },
        { id: 'p3', es: 'práctica', en: 'practice' },
      ],
      explanationEs: error.ruleEs || `${wrong} → ${right}`,
      errorKey: error.errorKey,
    };
    result.push(matching);
  }

  return result;
}

export interface SelectionOptions {
  level: CefrLevel;
  topics?: string[];
  errors?: UserError[];
  excludeIds?: string[];
  count: number;
  gameType?: GameType | 'mixed';
  seed?: number;
  /** Habilidades débiles para priorizar. */
  weakSkills?: SkillId[];
  now?: Date;
}

export interface SelectedExercise {
  exercise: Exercise;
  reason: 'error_review' | 'adaptive' | 'level' | 'variety';
  priority: number;
}

/**
 * Selección adaptativa local sin IA:
 * 1) Prioriza errores vencidos (repetición espaciada) según su probabilidad de recuerdo.
 * 2) Completa con ejercicios del nivel o nivel adyacente, ponderando habilidades débiles.
 */
export function selectExercises(options: SelectionOptions): SelectedExercise[] {
  const { level, count, gameType = 'mixed', seed = 7, now = new Date() } = options;
  const rng = seededRandom(seed);
  const exclude = new Set(options.excludeIds ?? []);
  const selected: SelectedExercise[] = [];
  const usedIds = new Set<string>();

  const push = (ex: Exercise, reason: SelectedExercise['reason'], priority: number) => {
    if (usedIds.has(ex.id) || exclude.has(ex.id)) return;
    if (selected.length >= count) return;
    usedIds.add(ex.id);
    selected.push({ exercise: ex, reason, priority });
  };

  // 1) Repaso espaciado de errores.
  if (options.errors && options.errors.length > 0) {
    const due = options.errors
      .map((err) => ({
        err,
        p: recallProbability(err.recognition, now),
        due:
          !err.recognition.next_review_at ||
          new Date(err.recognition.next_review_at).getTime() <= now.getTime(),
      }))
      .filter((x) => x.due && !x.err.recognition.mastered)
      .sort((a, b) => a.p - b.p); // menor probabilidad de recuerdo primero

    for (const item of due) {
      if (selected.length >= Math.max(1, Math.ceil(count / 2))) break;
      const synthetic = exercisesFromError(item.err, level).filter(
        (ex) => gameType === 'mixed' || ex.type === gameType,
      );
      if (synthetic.length === 0) continue;
      const pick = synthetic[Math.floor(rng() * synthetic.length)];
      push(pick, 'error_review', 100 - item.p * 50);
    }
  }

  // 2) Ejercicios reales del banco, ponderados por nivel y tema.
  const cursor = levelIndex(level);
  const topics = options.topics?.length ? options.topics : undefined;
  const pool = EXERCISE_BANK.filter(
    (ex) => (gameType === 'mixed' || ex.type === gameType) && !exclude.has(ex.id),
  );

  const scored = pool
    .map((ex) => {
      const d = Math.abs(levelIndex(ex.level) - cursor);
      let score = 30;
      if (d === 0) score += 45;
      else if (d === 1)
        score += 25 - 4 * (cursor > levelIndex(ex.level) ? 1 : 0); // ligeramente preferido hacia abajo
      else score -= 15 * d;

      if (topics?.includes(ex.topic)) score += 20;
      if (ex.topic === 'review') score -= 10;
      if (options.weakSkills?.includes(ex.skill)) score += 12;
      // Errores ya dominados se evitan.
      if (ex.errorKey && options.errors?.some((e) => e.errorKey === ex.errorKey && e.recognition.mastered)) {
        score -= 25;
      }
      // Aleatoriedad controlada para variar variantes.
      score += rng() * 10;
      return { ex, score };
    })
    .sort((a, b) => b.score - a.score);

  for (const { ex, score } of scored) {
    if (selected.length >= count) break;
    const isAtLevel = levelIndex(ex.level) === cursor;
    push(ex, isAtLevel ? 'level' : 'adaptive', score);
  }

  return selected;
}

// ---------------------------------------------------------------- Respuestas

export function checkTrivia(exercise: TriviaExercise, selectedIndex: number): boolean {
  return selectedIndex === exercise.correctIndex;
}

export function normalizeMatchingAnswer(items: { es: string; en: string }[]): string {
  return items
    .map((i) => `${normalizeAnswer(i.es)}=${normalizeAnswer(i.en)}`)
    .sort()
    .join('|');
}

export function checkMatching(exercise: MatchingExercise, matches: Record<string, string>): boolean {
  // matches: pairId(es) -> pairId(en) o texto
  return exercise.pairs.every((p) => matches[p.id] === p.id);
}

export function checkFillBlank(exercise: FillBlankExercise, answers: string[]): boolean {
  if (answers.length !== exercise.blanks.length) return false;
  return exercise.blanks.every((blank, i) => {
    const given = normalizeAnswer(answers[i] ?? '');
    return blank.answers.some((a) => normalizeAnswer(a) === given);
  });
}

export function correctAnswerText(exercise: Exercise): string {
  if (exercise.type === 'trivia') return exercise.options[exercise.correctIndex] ?? '';
  if (exercise.type === 'fill_blank') return exercise.blanks.map((b) => b.answers[0]).join(', ');
  return exercise.pairs.map((p) => `${p.es} = ${p.en}`).join(' · ');
}

export function shuffle<T>(items: T[], seed = 1): T[] {
  const rng = seededRandom(seed);
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Genera las opciones mezcladas de un ejercicio de completar. */
export function shuffledWords(exercise: FillBlankExercise, seed = 3): string[] {
  return shuffle(exercise.words, seed + exercise.id.length);
}

/** Genera las dos columnas mezcladas de un ejercicio de emparejar. */
export function shuffledMatching(
  exercise: MatchingExercise,
  seed = 5,
): { left: { id: string; text: string }[]; right: { id: string; text: string }[] } {
  const left = exercise.pairs.map((p) => ({ id: p.id, text: p.es }));
  const right = shuffle(
    exercise.pairs.map((p) => ({ id: p.id, text: p.en })),
    seed + exercise.id.length,
  );
  return { left, right };
}
