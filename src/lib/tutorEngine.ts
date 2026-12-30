import type { CefrLevel, Correction, TutorPhase, TutorTurnResult } from '../types';
import { levelIndex, nextLevel, prevLevel } from './cefr';
/**
 * Motor local del tutor de 4 fases (funciona sin llamadas a IA).
 * Fases: greeting → opening_question → active (con evaluación intermedia) → closing.
 */
import { findCorrection, normalizeAnswer } from './corrections';

export interface TutorEngineState {
  phase: TutorPhase;
  level: CefrLevel;
  topic: string;
  topicLabel: string;
  turnCount: number;
  maxTurns: number;
  askedQuestions: string[];
  confusionStreak: number;
}

export interface OpeningQuestion {
  en: string;
  es: string;
  expectedKeywords: string[];
}

const OPENING_QUESTIONS: Record<string, Record<string, OpeningQuestion>> = {
  daily_life: {
    A1: {
      en: 'What time do you wake up on weekdays?',
      es: '¿A qué hora te despiertas entre semana?',
      expectedKeywords: ['wake', 'up', 'morning', 'get', 'hour', "o'clock"],
    },
    A2: {
      en: 'What do you usually do after work or school?',
      es: '¿Qué sueles hacer después del trabajo o la escuela?',
      expectedKeywords: ['after', 'work', 'home', 'usually', 'dinner', 'watch', 'play'],
    },
    B1: {
      en: 'How do you usually organize your week to balance work and free time?',
      es: '¿Cómo sueles organizar tu semana para equilibrar trabajo y tiempo libre?',
      expectedKeywords: ['week', 'balance', 'free', 'time', 'organize', 'usually'],
    },
    B2: {
      en: 'What is one routine you would like to change, and why?',
      es: '¿Qué rutina te gustaría cambiar y por qué?',
      expectedKeywords: ['routine', 'change', 'because', 'would', 'like', 'why'],
    },
    C1: {
      en: 'How has your daily routine evolved over the past few years, and what drove that change?',
      es: '¿Cómo ha cambiado tu rutina diaria en los últimos años y qué impulsó ese cambio?',
      expectedKeywords: ['routine', 'evolved', 'change', 'years', 'because', 'driven'],
    },
    C2: {
      en: 'To what extent do you think daily habits shape long-term wellbeing, and how do you apply that?',
      es: '¿En qué medida crees que los hábitos diarios moldean el bienestar a largo plazo y cómo lo aplicas?',
      expectedKeywords: ['habits', 'shape', 'wellbeing', 'apply', 'think', 'extent'],
    },
  },
  travel: {
    A1: {
      en: 'Where do you want to travel next?',
      es: '¿A dónde quieres viajar próximamente?',
      expectedKeywords: ['travel', 'want', 'go', 'trip', 'country', 'city'],
    },
    A2: {
      en: 'What do you usually take with you when you travel?',
      es: '¿Qué sueles llevar contigo cuando viajas?',
      expectedKeywords: ['take', 'usually', 'travel', 'bag', 'passport', 'clothes'],
    },
    B1: {
      en: 'Tell me about a trip you really enjoyed. What made it special?',
      es: 'Cuéntame sobre un viaje que disfrutaste mucho. ¿Qué lo hizo especial?',
      expectedKeywords: ['trip', 'enjoyed', 'special', 'went', 'visited', 'because'],
    },
    B2: {
      en: 'Do you prefer planning every detail of a trip or improvising? Why?',
      es: '¿Prefieres planificar cada detalle de un viaje o improvisar? ¿Por qué?',
      expectedKeywords: ['prefer', 'plan', 'planning', 'improvise', 'because', 'details'],
    },
    C1: {
      en: 'How has tourism changed the places you have visited, and how do you feel about it?',
      es: '¿Cómo ha cambiado el turismo los lugares que has visitado y qué opinas?',
      expectedKeywords: ['tourism', 'changed', 'places', 'visited', 'feel', 'locals'],
    },
    C2: {
      en: 'What trade-offs should travellers accept in the name of sustainability?',
      es: '¿Qué compensaciones deberían aceptar los viajeros en nombre de la sostenibilidad?',
      expectedKeywords: ['trade', 'sustainability', 'travellers', 'accept', 'should'],
    },
  },
  interviews: {
    A1: {
      en: 'What is your job?',
      es: '¿Cuál es tu trabajo?',
      expectedKeywords: ['job', 'work', 'i am', 'student', 'developer', 'teacher'],
    },
    A2: {
      en: 'What do you do at work every day?',
      es: '¿Qué haces en el trabajo cada día?',
      expectedKeywords: ['work', 'day', 'do', 'team', 'meetings', 'help'],
    },
    B1: {
      en: 'Can you tell me about your experience and one strength you have?',
      es: '¿Puedes contarme sobre tu experiencia y una fortaleza que tienes?',
      expectedKeywords: ['experience', 'strength', 'good', 'years', 'team', 'work'],
    },
    B2: {
      en: 'Describe a challenge you faced at work and how you solved it.',
      es: 'Describe un reto que enfrentaste en el trabajo y cómo lo resolviste.',
      expectedKeywords: ['challenge', 'faced', 'solved', 'problem', 'team', 'because'],
    },
    C1: {
      en: 'How would you lead a cross-functional team through a tight deadline?',
      es: '¿Cómo liderarías a un equipo multidisciplinario con una fecha límite ajustada?',
      expectedKeywords: ['lead', 'team', 'deadline', 'would', 'prioritize', 'communicate'],
    },
    C2: {
      en: 'What makes a decision defensible when trade-offs affect both users and stakeholders?',
      es: '¿Qué hace defendible una decisión cuando las compensaciones afectan a usuarios e interesados?',
      expectedKeywords: ['decision', 'trade', 'stakeholders', 'users', 'defensible', 'affect'],
    },
  },
  tech_english: {
    A1: {
      en: 'What do you use your computer for?',
      es: '¿Para qué usas tu computadora?',
      expectedKeywords: ['computer', 'use', 'work', 'email', 'code', 'study'],
    },
    A2: {
      en: 'What tools do you use in your work?',
      es: '¿Qué herramientas usas en tu trabajo?',
      expectedKeywords: ['tools', 'use', 'work', 'git', 'editor', 'slack'],
    },
    B1: {
      en: 'How do you handle a bug that appears in production?',
      es: '¿Cómo manejas un error que aparece en producción?',
      expectedKeywords: ['bug', 'handle', 'production', 'fix', 'first', 'check'],
    },
    B2: {
      en: 'Explain how you would design a system to handle a sudden spike in traffic.',
      es: 'Explica cómo diseñarías un sistema para manejar un pico repentino de tráfico.',
      expectedKeywords: ['design', 'system', 'traffic', 'scale', 'cache', 'would'],
    },
    C1: {
      en: 'How do you balance observability, reliability, and delivery speed in a team?',
      es: '¿Cómo equilibras observabilidad, fiabilidad y velocidad de entrega en un equipo?',
      expectedKeywords: ['observability', 'reliability', 'speed', 'balance', 'team', 'delivery'],
    },
    C2: {
      en: 'What architectural trade-offs become unavoidable at scale, and how do you document them?',
      es: '¿Qué compensaciones de arquitectura se vuelven inevitables a escala y cómo las documentas?',
      expectedKeywords: ['architecture', 'trade', 'scale', 'document', 'unavoidable', 'design'],
    },
  },
};

const FOLLOW_UPS: Record<string, string[]> = {
  daily_life: [
    'What else do you do during the day?',
    'How did that make you feel?',
    'What would you change about your routine?',
    'Can you give me an example?',
  ],
  travel: [
    'What did you do when you arrived?',
    'Where would you go next time?',
    'How long did you stay?',
    'What surprised you the most?',
  ],
  interviews: [
    'How did your team react?',
    'What was the result?',
    'Why is that important for this role?',
    'Can you give me a concrete example?',
  ],
  tech_english: [
    'What tools would you use for that?',
    'What could go wrong?',
    'How would you test that?',
    'What is the trade-off there?',
  ],
};

const CONFUSION_MARKERS =
  /\b(no entiendo|no comprendo|no sé|no se|qué|confused|repeat|again|slower|más despacio|mas despacio|ayuda|help)\b|^(what|sorry|huh)\??$/i;

function pickFollowUp(topic: string, turnIndex: number): string {
  const list = FOLLOW_UPS[topic] ?? FOLLOW_UPS.daily_life;
  return list[turnIndex % list.length];
}

function hasRelevantKeywords(text: string, keywords: string[]): boolean {
  const normalized = normalizeAnswer(text);
  return keywords.some((k) => normalized.includes(normalizeAnswer(k)));
}

export function getGreeting(level: CefrLevel, topicLabel: string): string {
  switch (levelIndex(level)) {
    case 0:
      return `Hi! I'm Kora. Today we talk about ${topicLabel.toLowerCase()} in English. Let's start easy.`;
    case 1:
      return `Hi there! I'm Kora. Let's practice ${topicLabel.toLowerCase()} together. Take your time.`;
    case 2:
      return `Hello! I'm Kora. Today we'll have a conversation about ${topicLabel.toLowerCase()}.`;
    case 3:
      return `Hi, I'm Kora. Let's have a focused conversation about ${topicLabel.toLowerCase()}.`;
    case 4:
      return `Hello, I'm Kora. I'm looking forward to our discussion on ${topicLabel.toLowerCase()}.`;
    default:
      return `Good day, I'm Kora. Let's explore ${topicLabel.toLowerCase()} with some depth.`;
  }
}

export function getOpeningQuestion(level: CefrLevel, topic: string, turnIndex = 0): OpeningQuestion {
  const topicSet = OPENING_QUESTIONS[topic] ?? OPENING_QUESTIONS.daily_life;
  const q = topicSet[level] ?? topicSet.A2;
  if (turnIndex === 0) return q;
  return {
    ...q,
    en: pickFollowUp(topic, turnIndex),
    es: 'Cuéntame un poco más.',
  };
}

export function createTutorState(params: {
  level: CefrLevel;
  topic: string;
  topicLabel: string;
  maxTurns?: number;
}): TutorEngineState {
  return {
    phase: 'greeting',
    level: params.level,
    topic: params.topic,
    topicLabel: params.topicLabel,
    turnCount: 0,
    maxTurns: params.maxTurns ?? 6,
    askedQuestions: [],
    confusionStreak: 0,
  };
}

export interface LocalTurnOutput extends TutorTurnResult {
  nextState: TutorEngineState;
  correction: Correction | null;
}

/**
 * Procesa un turno del usuario en modo local (sin IA).
 * - Corrige como máximo UN error importante por turno.
 * - Retoma la idea del usuario y continúa la conversación.
 * - Si detecta confusión, reformula con claridad en inglés simple y añade ayuda en español.
 */
export function processUserTurn(state: TutorEngineState, userText: string): LocalTurnOutput {
  const nextState: TutorEngineState = { ...state, askedQuestions: [...state.askedQuestions] };
  const text = userText.trim();
  const correction = findCorrection(text);

  // Primer turno después del saludo: pasa a pregunta de apertura.
  if (state.phase === 'greeting') {
    nextState.phase = 'opening_question';
    const opening = getOpeningQuestion(state.level, state.topic, 0);
    nextState.askedQuestions.push(opening.en);
    nextState.turnCount = state.turnCount + 1;
    return {
      replyEn: opening.en,
      translationEs: opening.es,
      correction,
      phase: 'opening_question',
      finished: false,
      confusionDetected: false,
      nextQuestionEs: opening.es,
      source: 'local',
      nextState,
    };
  }

  nextState.turnCount = state.turnCount + 1;
  const confusion = CONFUSION_MARKERS.test(text) || text.length < 3;
  if (confusion) nextState.confusionStreak = state.confusionStreak + 1;
  else nextState.confusionStreak = 0;

  // Límite de turnos -> fase de cierre guiado.
  if (nextState.turnCount >= state.maxTurns) {
    nextState.phase = 'closing';
    const closing = buildClosing(nextState, correction);
    return {
      replyEn: closing,
      translationEs: '¡Buen trabajo hoy! ¿Quieres repasar alguno de los errores o probar un juego?',
      correction,
      phase: 'closing',
      finished: true,
      confusionDetected: confusion,
      source: 'local',
      nextState,
    };
  }

  nextState.phase = 'active';

  if (confusion) {
    // Evaluación intermedia: si se confundió, reformula con claridad.
    const opening = getOpeningQuestion(state.level, state.topic, Math.max(0, nextState.turnCount - 1));
    const reformulated =
      state.confusionStreak >= 2
        ? "No problem! Let's slow down. I'll ask a simpler question: "
        : 'Let me rephrase that. ';
    const simpler = state.confusionStreak >= 2 ? simplifyQuestion(nextState) : opening.en;
    const replyEn = `${reformulated}${simpler}`;
    nextState.askedQuestions.push(simpler);
    return {
      replyEn,
      translationEs:
        'Te lo reformulo con palabras más sencillas. Puedes responder en inglés o pedirme ayuda.',
      correction,
      phase: 'active',
      finished: false,
      confusionDetected: true,
      nextQuestionEs: 'Reformulación de la pregunta',
      source: 'local',
      nextState,
    };
  }

  // Continuidad: retoma la idea del usuario y añade la siguiente pregunta.
  const topicLine = buildContinuation(state.topic, text, state.level);
  const followUp = pickFollowUp(state.topic, nextState.turnCount);
  nextState.askedQuestions.push(followUp);

  // Integrar la corrección de forma natural en la respuesta (una por turno).
  let lead = topicLine;
  if (correction) {
    const isPastYesterday =
      correction.category === 'past_simple' && /\byesterday\b/i.test(correction.original);
    if (isPastYesterday) {
      lead = `Oh, you ${correction.right}!`;
    } else {
      lead = `Good try! The correct form is "${correction.right}" (${correction.wrong} → ${correction.right}).`;
    }
  }

  return {
    replyEn: `${lead} ${followUp}`,
    translationEs: buildTranslationHint(state.topic),
    correction,
    phase: 'active',
    finished: false,
    confusionDetected: false,
    source: 'local',
    nextState,
  };
}

function simplifyQuestion(state: TutorEngineState): string {
  const topicQuestions: Record<string, string> = {
    daily_life: 'What do you do every morning?',
    travel: 'Do you like to travel? Where?',
    interviews: 'What is your job?',
    tech_english: 'What do you do with a computer?',
  };
  return topicQuestions[state.topic] ?? 'Can you tell me more?';
}

function buildContinuation(topic: string, userText: string, level: CefrLevel): string {
  const words = userText.trim().split(/\s+/).filter(Boolean);
  const isShort = words.length <= 4;
  const shortReaction = ['Nice!', 'I see.', 'Good job!', 'Great!', 'Interesting!'][
    Math.min(4, Math.floor(words.length / 3))
  ];
  if (isShort) {
    return levelIndex(level) <= 1 ? 'Good! ' : 'Clear. ';
  }
  const reactions: Record<string, string[]> = {
    daily_life: [
      'That sounds like a busy day!',
      'Nice, that sounds interesting.',
      'I see, thanks for sharing.',
    ],
    travel: [
      'That sounds like a great trip!',
      'Interesting, thanks for telling me.',
      'Nice, I would love to see that.',
    ],
    interviews: [
      'Thanks, that is very clear.',
      'That sounds like valuable experience.',
      'Good example, thank you.',
    ],
    tech_english: [
      'That makes sense technically.',
      'Good approach, thanks for explaining.',
      'Nice, that is a solid answer.',
    ],
  };
  const list = reactions[topic] ?? reactions.daily_life;
  return list[words.length % list.length] ?? shortReaction;
}

function buildTranslationHint(topic: string): string {
  const hints: Record<string, string> = {
    daily_life: 'Cuéntame más sobre tu día a día en inglés.',
    travel: 'Cuéntame más sobre tu viaje en inglés.',
    interviews: 'Cuéntame más sobre tu experiencia en inglés.',
    tech_english: 'Cuéntame más sobre tu trabajo técnico en inglés.',
  };
  return hints[topic] ?? 'Cuéntame un poco más.';
}

function buildClosing(state: TutorEngineState, correction: Correction | null): string {
  const base =
    state.topic === 'travel'
      ? 'Great work today! You talked about travel and practiced real English.'
      : state.topic === 'interviews'
        ? 'Great work today! You practiced interview English with clear answers.'
        : state.topic === 'tech_english'
          ? 'Great work today! You practiced technical English in context.'
          : 'Great work today! You kept the conversation going.';
  const correctionNote = correction
    ? ` Remember: ${correction.wrong} → ${correction.right}.`
    : ' Keep practicing one small correction next time.';
  return `${base}${correctionNote}`;
}

/** Ajusta el nivel sugerido de sesión según la precisión del usuario. */
export function suggestSessionLevel(
  baseLevel: CefrLevel,
  correctAnswers: number,
  totalAnswers: number,
  correctionsCount: number,
): CefrLevel {
  if (totalAnswers === 0) return baseLevel;
  const correctRate = correctAnswers / totalAnswers;
  const errorRate = (correctionsCount + (totalAnswers - correctAnswers)) / Math.max(1, totalAnswers);
  if (correctRate >= 0.8 && errorRate < 0.35) return nextLevel(baseLevel);
  if (correctRate < 0.45 || errorRate > 0.75) return prevLevel(baseLevel);
  return baseLevel;
}

/** Evalúa si la respuesta del usuario es relevante al tema (para la fase activa). */
export function isRelevantToTopic(topic: string, text: string, level: CefrLevel): boolean {
  const opening = OPENING_QUESTIONS[topic]?.[level] ?? OPENING_QUESTIONS.daily_life.A2;
  return hasRelevantKeywords(text, opening.expectedKeywords) || text.trim().split(/\s+/).length >= 4;
}

export function summaryOfSession(params: {
  topic: string;
  level: CefrLevel;
  turns: number;
  corrections: number;
  userTurns: string[];
}): string {
  const topicName: Record<string, string> = {
    daily_life: 'vida diaria',
    travel: 'viajes',
    interviews: 'entrevistas',
    tech_english: 'inglés técnico',
  };
  const t = topicName[params.topic] ?? params.topic;
  return (
    `Sesión de ${params.turns} turnos sobre ${t} en nivel ${params.level}. Se corrigieron ${params.corrections} error(es). ` +
    `Último mensaje: "${params.userTurns[params.userTurns.length - 1]?.slice(0, 80) ?? ''}"`
  );
}
