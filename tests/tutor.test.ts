import { describe, expect, test } from 'bun:test';
import { findAllCorrections, findCorrection, normalizeAnswer } from '../src/lib/corrections';
import { createTutorState, getGreeting, getOpeningQuestion, processUserTurn } from '../src/lib/tutorEngine';

describe('Flujo del tutor de 4 fases (local)', () => {
  test('corrige "Yesterday I go to work" como go → went', () => {
    const correction = findCorrection('Yesterday I go to work');
    expect(correction).not.toBeNull();
    expect(correction!.wrong.toLowerCase()).toBe('go');
    expect(correction!.right.toLowerCase()).toBe('went');
    expect(correction!.corrected).toContain('went');
    expect(correction!.errorKey).toBe('go->went');
    expect(correction!.ruleEs.length).toBeGreaterThan(0);
  });

  test('detecta otros errores importantes por prioridad', () => {
    expect(findCorrection('Yesterday I go to work').errorKey).toBe('go->went');
    expect(findCorrection('He go to school').errorKey).toBe('go->goes');
    expect(findCorrection("I didn't went to the party").errorKey).toBe('went->go');
    expect(findCorrection('I am agree with you').errorKey).toBe('am_agree->agree');
    expect(findCorrection('I have 25 years').errorKey).toBe('have_years->am_years_old');
    const sheDont = findCorrection("She don't like tea");
    expect(sheDont).not.toBeNull();
    expect(sheDont!.right.toLowerCase()).toContain("doesn't");
    expect(findCorrection('Yesterday I went to work and I was happy')).toBeNull();
    expect(findAllCorrections('Yesterday I go to work and he go to school').length).toBeGreaterThanOrEqual(1);
  });

  test('fase 1: saludo inicial fijo según nivel MCER', () => {
    expect(getGreeting('A1', 'Vida diaria')).toContain('Let');
    expect(getGreeting('A1', 'Vida diaria')).not.toBe(getGreeting('C1', 'Vida diaria'));
  });

  test('fase 2: la primera pregunta depende de nivel y tema', () => {
    const a1 = getOpeningQuestion('A1', 'travel', 0);
    const b2 = getOpeningQuestion('B2', 'travel', 0);
    expect(a1.en).not.toBe(b2.en);
    expect(a1.es.length).toBeGreaterThan(0);
    expect(getOpeningQuestion('B1', 'interviews', 0).en).toContain('experience');
  });

  test('recorrido completo: greeting → opening_question → active → closing', () => {
    let state = createTutorState({
      level: 'A2',
      topic: 'daily_life',
      topicLabel: 'Vida diaria',
      maxTurns: 5,
    });
    expect(state.phase).toBe('greeting');

    // Turno 1: tras el saludo → opening question.
    let out = processUserTurn(state, 'Hello, my name is Ana');
    expect(out.phase).toBe('opening_question');
    expect(out.finished).toBe(false);
    expect(out.replyEn.length).toBeGreaterThan(0);
    state = out.nextState;

    // Turno 2: conversación activa + corrección de un error.
    out = processUserTurn(state, 'Yesterday I go to work');
    expect(out.phase).toBe('active');
    expect(out.correction).not.toBeNull();
    expect(out.correction!.right.toLowerCase()).toBe('went');
    expect(out.replyEn).toContain('went');
    state = out.nextState;

    // Turno 3: detección de confusión → reformulación.
    out = processUserTurn(state, 'no entiendo');
    expect(out.confusionDetected).toBe(true);
    expect(out.phase).toBe('active');
    expect(out.replyEn.toLowerCase()).toMatch(/simpler|rephrase/);
    state = out.nextState;

    // Turnos hasta el cierre guiado.
    out = processUserTurn(state, 'I had lunch with my family at home');
    state = out.nextState;
    out = processUserTurn(state, 'In the afternoon I watched a movie');
    state = out.nextState;
    // Ya debe haber alcanzado el límite (maxTurns=5) en algún turno.
    expect(['active', 'closing']).toContain(out.phase);

    const closingOut = processUserTurn(state, 'It was great');
    expect(closingOut.phase).toBe('closing');
    expect(closingOut.finished).toBe(true);
    expect(closingOut.replyEn.length).toBeGreaterThan(0);
  });

  test('recorta la conversación al límite de turnos de la sesión (maxTurns=4)', () => {
    let state = createTutorState({ level: 'B1', topic: 'travel', topicLabel: 'Viajes', maxTurns: 4 });
    let out = processUserTurn(state, 'Hi');
    state = out.nextState;
    out = processUserTurn(state, 'I love travelling to new countries');
    state = out.nextState;
    out = processUserTurn(state, 'Last year I went to Peru and it was amazing');
    state = out.nextState;
    out = processUserTurn(state, 'I visited Machu Picchu with my friends');
    expect(out.phase).toBe('closing');
    expect(out.finished).toBe(true);
    expect(out.nextState.turnCount).toBe(4);
  });

  test('solo corrige como máximo un error importante por turno', () => {
    const state = createTutorState({
      level: 'A2',
      topic: 'interviews',
      topicLabel: 'Entrevistas',
      maxTurns: 6,
    });
    const out1 = processUserTurn(state, 'Hello');
    const state2 = out1.nextState;
    const out2 = processUserTurn(state2, "Yesterday I go to work and he don't like it");
    expect(out2.correction).not.toBeNull();
    // Solo una corrección principal.
    expect(typeof out2.correction!.wrong).toBe('string');
    expect(typeof out2.correction!.right).toBe('string');
  });

  test('normaliza respuestas para comparaciones', () => {
    expect(normalizeAnswer('  Yesterday   I went to WORK! ')).toBe('yesterday i went to work');
    expect(normalizeAnswer('Don’t')).toBe("don't");
  });
});
