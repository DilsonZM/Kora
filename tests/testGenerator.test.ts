import { describe, expect, test } from 'bun:test';
import { buildTest } from '../src/lib/testGenerator';

describe('Generación de tests', () => {
  test('dos variantes producen pruebas distintas con dificultad comparable', () => {
    const first = buildTest('B1', 1);
    const second = buildTest('B1', 2);
    expect(first.questions.length).toBeGreaterThanOrEqual(3);
    expect(second.questions.length).toBeGreaterThanOrEqual(3);

    const firstIds = new Set(first.questions.map((q) => q.exercise.id));
    const secondIds = second.questions.map((q) => q.exercise.id);
    // Al menos una pregunta distinta entre variantes.
    expect(secondIds.some((id) => !firstIds.has(id))).toBe(true);

    const levels1 = first.questions.map((q) => q.exercise.level).join(',');
    const levels2 = second.questions.map((q) => q.exercise.level).join(',');
    expect(levels1).toBe(levels2);
  });

  test('cada test incluye una pregunta de escucha y cubre gramática/vocabulario', () => {
    const testDef = buildTest('A2', 1);
    const skills = new Set(testDef.questions.map((q) => q.skill));
    expect(skills.has('grammar')).toBe(true);
    expect(
      testDef.questions.some((q) => q.exercise.type === 'trivia' && q.exercise.mode === 'listening'),
    ).toBe(true);
  });
});
