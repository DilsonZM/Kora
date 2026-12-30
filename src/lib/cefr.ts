import type { CefrLevel, SkillId } from '../types';

export const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const LEVEL_DESCRIPTIONS_ES: Record<CefrLevel, string> = {
  A1: 'Principiante: palabras y frases básicas.',
  A2: 'Básico: situaciones cotidianas sencillas.',
  B1: 'Intermedio: conversaciones sobre temas conocidos.',
  B2: 'Intermedio alto: opiniones y temas abstractos con fluidez.',
  C1: 'Avanzado: comunicación flexible y matizada.',
  C2: 'Maestría: dominio prácticamente nativo.',
};

export const LEVEL_LABELS: Record<CefrLevel, string> = {
  A1: 'A1 · Principiante',
  A2: 'A2 · Básico',
  B1: 'B1 · Intermedio',
  B2: 'B2 · Intermedio alto',
  C1: 'C1 · Avanzado',
  C2: 'C2 · Maestría',
};

export function levelIndex(level: CefrLevel): number {
  return CEFR_LEVELS.indexOf(level);
}

export function levelFromIndex(index: number): CefrLevel {
  const clamped = Math.max(0, Math.min(CEFR_LEVELS.length - 1, Math.round(index)));
  return CEFR_LEVELS[clamped];
}

export function nextLevel(level: CefrLevel, steps = 1): CefrLevel {
  return levelFromIndex(levelIndex(level) + steps);
}

export function prevLevel(level: CefrLevel, steps = 1): CefrLevel {
  return levelFromIndex(levelIndex(level) - steps);
}

export function maxLevel(a: CefrLevel, b: CefrLevel): CefrLevel {
  return levelIndex(a) >= levelIndex(b) ? a : b;
}

export function minLevel(a: CefrLevel, b: CefrLevel): CefrLevel {
  return levelIndex(a) <= levelIndex(b) ? a : b;
}

export function levelIndexToNumber(level: CefrLevel): number {
  return levelIndex(level);
}

/** Convierte un porcentaje 0-100 en nivel MCER. */
export function mapScoreToLevel(score: number): CefrLevel {
  if (score < 35) return 'A1';
  if (score < 50) return 'A2';
  if (score < 65) return 'B1';
  if (score < 80) return 'B2';
  if (score < 92) return 'C1';
  return 'C2';
}

export interface AbilityAnswer {
  level: CefrLevel;
  skill: SkillId | 'mixed';
  correct: boolean;
}

export interface AbilityEstimate {
  level: CefrLevel;
  theta: number;
  accuracy: number;
  bySkill: Record<string, { correct: number; total: number }>;
  explanationEs: string;
}

/**
 * Estimación de habilidad tipo Elo/IRT (1PL). Cada respuesta ajusta theta
 * según la dificultad de la pregunta. theta se mapea a A1..C2.
 */
export function estimateAbility(answers: AbilityAnswer[], priorTheta = 1.6, k = 0.65): AbilityEstimate {
  let theta = priorTheta;
  const bySkill: Record<string, { correct: number; total: number }> = {};
  let correctCount = 0;

  for (const answer of answers) {
    const d = levelIndex(answer.level);
    const p = 1 / (1 + 10 ** ((d - theta) / 2));
    const actual = answer.correct ? 1 : 0;
    theta += k * (actual - p);
    theta = Math.max(0, Math.min(CEFR_LEVELS.length - 1, theta));

    const key = answer.skill;
    if (!bySkill[key]) bySkill[key] = { correct: 0, total: 0 };
    bySkill[key].total += 1;
    if (answer.correct) {
      bySkill[key].correct += 1;
      correctCount += 1;
    }
  }

  const accuracy = answers.length > 0 ? correctCount / answers.length : 0;
  const level = levelFromIndex(theta);
  const parts = Object.entries(bySkill)
    .filter(([, v]) => v.total > 0)
    .map(([skill, v]) => {
      const label: Record<string, string> = {
        listening: 'escucha',
        vocabulary: 'vocabulario',
        grammar: 'gramática',
        speaking: 'expresión oral',
        mixed: 'mixto',
      };
      return `${label[skill] ?? skill} ${v.correct}/${v.total}`;
    });

  const explanationEs =
    `Acertaste ${correctCount} de ${answers.length} respuestas (${parts.join(', ') || 'sin datos'}). ` +
    'La estimación pondera la dificultad de cada pregunta: acertar preguntas de B1/B2 sube el nivel más que acertar A1. ' +
    `Nivel de comprensión estimado: ${level}.`;

  return { level, theta, accuracy, bySkill, explanationEs };
}

export interface SpeakingSample {
  transcript: string;
  /** Duración real del audio en ms (solo si se grabó audio). */
  audioDurationMs: number;
  /** Muestras de energía RMS del audio real. */
  rmsSamples: number[];
  /** Confianza del reconocedor de voz (0-1), si está disponible. */
  confidence?: number;
  /** Errores gramaticales detectados en el transcript. */
  grammarErrors: number;
  /** Si la respuesta es relevante a la pregunta. */
  relevant: boolean;
}

export interface SpeakingEstimate {
  level: CefrLevel;
  score: number;
  fluencyWpm: number;
  pronunciationScore: number | null;
  explanationEs: string;
}

/**
 * Estima expresión oral SOLO a partir de audio real + transcripción.
 * Devuelve null si faltan datos de audio (no se debe inventar pronunciación).
 */
export function estimateSpeaking(sample: SpeakingSample): SpeakingEstimate | null {
  if (!sample.audioDurationMs || sample.audioDurationMs < 250 || sample.rmsSamples.length === 0) {
    return null;
  }
  const words = sample.transcript.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;

  const durationMin = sample.audioDurationMs / 60000;
  const wpm = words.length / Math.max(durationMin, 0.01);
  const uniqueRatio = new Set(words.map((w) => w.toLowerCase())).size / words.length;
  const avgRms = sample.rmsSamples.reduce((a, b) => a + b, 0) / sample.rmsSamples.length;
  const energyScore = Math.min(100, Math.round((avgRms / 0.15) * 100));
  const confidenceScore =
    typeof sample.confidence === 'number' && !Number.isNaN(sample.confidence)
      ? Math.round(Math.max(0, Math.min(1, sample.confidence)) * 100)
      : null;

  // Fluidez: ideal 90-160 palabras por minuto para aprendices.
  let fluencyScore = 100;
  if (wpm < 60) fluencyScore = Math.max(20, (wpm / 60) * 100);
  else if (wpm > 200) fluencyScore = Math.max(35, 100 - (wpm - 200) * 0.5);

  const errorPenalty = words.length > 0 ? Math.min(40, (sample.grammarErrors / words.length) * 400) : 0;
  const relevanceBonus = sample.relevant ? 6 : -10;
  const lengthBonus = Math.min(12, words.length * 1.2);
  const varietyScore = Math.min(100, uniqueRatio * 140);

  const base = (confidenceScore ?? 62) * 0.4 + fluencyScore * 0.25 + varietyScore * 0.15 + energyScore * 0.2;
  const score = Math.max(0, Math.min(100, Math.round(base - errorPenalty + relevanceBonus + lengthBonus)));
  const level = mapScoreToLevel(score);
  const pronunciationScore =
    confidenceScore !== null && energyScore > 5
      ? Math.round(energyScore * 0.35 + confidenceScore * 0.65)
      : null;

  const explanationEs =
    `Se analizó el audio real (${Math.round(sample.audioDurationMs)} ms, ${words.length} palabras, ${Math.round(wpm)} palabras/min). ` +
    `${confidenceScore !== null ? `Confianza del reconocedor: ${confidenceScore}%. ` : ''}` +
    `${sample.relevant ? 'La respuesta fue relevante a la pregunta. ' : 'La respuesta pareció poco relacionada con la pregunta. '}` +
    `${sample.grammarErrors > 0 ? `Se detectaron ${sample.grammarErrors} error(es) gramaticales. ` : 'Sin errores gramaticales graves. '}` +
    `Expresión oral estimada: ${level}.`;

  return { level, score, fluencyWpm: Math.round(wpm), pronunciationScore, explanationEs };
}
