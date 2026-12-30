import { describe, expect, test } from 'bun:test';
import {
  estimateAbility,
  estimateSpeaking,
  levelFromIndex,
  levelIndex,
  mapScoreToLevel,
} from '../src/lib/cefr';
import { buildDiagnostic, evaluateDiagnostic } from '../src/lib/diagnostics';

describe('Diagnóstico MCER', () => {
  test('mapea puntajes a niveles MCER de forma coherente', () => {
    expect(mapScoreToLevel(20)).toBe('A1');
    expect(mapScoreToLevel(45)).toBe('A2');
    expect(mapScoreToLevel(58)).toBe('B1');
    expect(mapScoreToLevel(75)).toBe('B2');
    expect(mapScoreToLevel(90)).toBe('C1');
    expect(mapScoreToLevel(98)).toBe('C2');
  });

  test('estima habilidad con dificultad creciente (acertar B2 sube más que acertar A1)', () => {
    const lowEasy = estimateAbility(
      [
        { level: 'A1', skill: 'vocabulary', correct: true },
        { level: 'A2', skill: 'grammar', correct: false },
        { level: 'B1', skill: 'grammar', correct: false },
        { level: 'B2', skill: 'grammar', correct: false },
      ],
      1.4,
    );
    const highHard = estimateAbility(
      [
        { level: 'A1', skill: 'vocabulary', correct: true },
        { level: 'A2', skill: 'grammar', correct: true },
        { level: 'B1', skill: 'grammar', correct: true },
        { level: 'B2', skill: 'grammar', correct: true },
      ],
      1.4,
    );
    expect(levelIndex(highHard.level)).toBeGreaterThan(levelIndex(lowEasy.level));
    expect(highHard.explanationEs).toContain('Nivel de comprensión estimado');
  });

  test('buildDiagnostic genera preguntas de dificultad creciente y varias habilidades', () => {
    const questions = buildDiagnostic(1);
    expect(questions.length).toBeGreaterThanOrEqual(8);
    const skills = new Set(questions.map((q) => q.skill));
    expect(skills.has('grammar')).toBe(true);
    expect(questions.some((q) => q.exercise.type === 'trivia' && q.exercise.mode === 'listening')).toBe(true);

    for (let i = 1; i < questions.length; i++) {
      expect(levelIndex(questions[i].exercise.level)).toBeGreaterThanOrEqual(
        levelIndex(questions[i - 1].exercise.level),
      );
    }
  });

  test('evalúa diagnóstico separando comprensión y expresión oral pendiente si no hay audio', () => {
    const questions = buildDiagnostic(1);
    const results = questions.map((q, i) => ({
      exerciseId: q.exercise.id,
      correct: i < questions.length / 2,
    }));
    const result = evaluateDiagnostic(questions, results, null);

    expect(result.speakingLevel).toBeNull();
    expect(result.scores.speaking).toBeNull();
    expect(result.explanationEs).toContain('pendiente');
    expect(levelFromIndex(levelIndex(result.comprehensionLevel))).toBe(result.comprehensionLevel);
  });

  test('evalúa expresión oral SOLO con audio real y devuelve null sin audio', () => {
    expect(
      estimateSpeaking({
        transcript: 'I went to work yesterday',
        audioDurationMs: 0,
        rmsSamples: [],
        grammarErrors: 0,
        relevant: true,
      }),
    ).toBeNull();

    const sample = {
      transcript: 'Yesterday I went to work and I had lunch with my team in the park',
      audioDurationMs: 5200,
      rmsSamples: [0.08, 0.1, 0.06, 0.09, 0.07],
      confidence: 0.86,
      grammarErrors: 0,
      relevant: true,
    };
    const estimate = estimateSpeaking(sample);
    expect(estimate).not.toBeNull();
    expect(estimate!.score).toBeGreaterThan(0);
    expect(estimate!.explanationEs).toContain('audio real');
  });
});
