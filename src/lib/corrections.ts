import { COMMON_REGULAR_VERBS, IRREGULAR_VERBS, pastForm } from '../data/irregularVerbs';
import type { Correction } from '../types';

interface CorrectionDraft {
  rule: string;
  category: string;
  weight: number;
  wrong: string;
  right: string;
  original: string;
  corrected: string;
  ruleEs: string;
  errorKey: string;
}

const PAST_TIME_MARKERS =
  /\b(yesterday|last\s+(night|week|weekend|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(\d+|two|three|five|ten)\s+(days?|weeks?|months?|years?)\s+ago|ago|in\s+(19|20)\d{2})\b/i;

const SUBJECTS = '(i|you|he|she|it|we|they)';
const BASE_VERBS = new Set([...Object.keys(IRREGULAR_VERBS), ...COMMON_REGULAR_VERBS]);

function preserveCase(source: string, replacement: string): string {
  if (/^[A-Z]/.test(source)) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  return replacement;
}

function makeDraft(
  template: { category: string; weight: number; ruleEs: string; errorKey: (w: string, r: string) => string },
  sentence: string,
  wrong: string,
  right: string,
  corrected: string,
): CorrectionDraft {
  return {
    category: template.category,
    weight: template.weight,
    wrong,
    right,
    original: sentence,
    corrected,
    ruleEs: template.ruleEs,
    errorKey: template.errorKey(wrong, right),
    rule: template.category,
  };
}

type Rule = {
  category: string;
  weight: number;
  ruleEs: string;
  errorKey: (wrong: string, right: string) => string;
  test: (sentence: string) => CorrectionDraft | null;
};

const rules: Rule[] = [
  // 1. "Yesterday I go to work" / "I go to work yesterday" -> go -> went
  {
    category: 'past_simple',
    weight: 100,
    ruleEs:
      'Para hablar del pasado con "yesterday", "last..." o "ago" usamos el verbo en pasado simple: go → went.',
    errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
    test: (sentence) => {
      if (!PAST_TIME_MARKERS.test(sentence)) return null;
      const re = new RegExp(`\\b(${SUBJECTS.slice(1, -1)})\\s+([a-z]+)\\b`, 'gi');
      let m: RegExpExecArray | null = re.exec(sentence);
      while (m !== null) {
        const verb = m[2];
        const lowerVerb = verb.toLowerCase();
        const skip =
          !BASE_VERBS.has(lowerVerb) || lowerVerb === 'be' || lowerVerb === 'do' || lowerVerb === 'have';
        if (skip) {
          m = re.exec(sentence);
          continue;
        }
        // Evitar confundir "I go" con sujetos como "it" en frases presentes sin marcador de pasado.
        const past = skip ? null : pastForm(lowerVerb);
        if (!past || past === lowerVerb) {
          m = re.exec(sentence);
          continue;
        }
        const wrong = verb;
        const right = preserveCase(verb, past);
        const corrected =
          sentence.slice(0, m.index) + m[1] + ' ' + right + sentence.slice(m.index + m[0].length);
        return makeDraft(
          {
            category: 'past_simple',
            weight: 100,
            ruleEs:
              'Para hablar del pasado con "yesterday", "last..." o "ago" usamos el verbo en pasado simple: go → went.',
            errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
          },
          sentence,
          wrong,
          right,
          corrected,
        );
      }
      return null;
    },
  },
  // 2. "he go" -> "he goes", "she have" -> "she has"
  {
    category: 'third_person',
    weight: 70,
    ruleEs: 'Con he / she / it en presente añadimos -s al verbo (he goes, she has, it works).',
    errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
    test: (sentence) => {
      const m = sentence.match(
        /\b(he|she|it)\s+(go|do|have|like|want|need|work|live|play|watch|study|take|make|come|see|know|think|say|get|give|eat|run|speak)\b/i,
      );
      if (!m) return null;
      const verb = m[2];
      const lower = verb.toLowerCase();
      const third =
        lower === 'go' || lower === 'do'
          ? lower + 'es'
          : lower === 'have'
            ? 'has'
            : lower.endsWith('y')
              ? lower.slice(0, -1) + 'ies'
              : lower + 's';
      const right = preserveCase(verb, third);
      const corrected = sentence.replace(m[0], `${m[1]} ${right}`);
      return makeDraft(
        {
          category: 'third_person',
          weight: 70,
          ruleEs: 'Con he / she / it en presente añadimos -s al verbo (he goes, she has, it works).',
          errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
        },
        sentence,
        verb,
        right,
        corrected,
      );
    },
  },
  // 3. "didn't + past" -> "didn't go"
  {
    category: 'past_simple',
    weight: 95,
    ruleEs: "Después de didn't / did not el verbo va en forma base: didn't go (no \"didn't went\").",
    errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
    test: (sentence) => {
      const m = sentence.match(/\b(didn'?t|did not)\s+([a-z]+)\b/i);
      if (!m) return null;
      const verb = m[2].toLowerCase();
      let base: string | null = null;
      if (verb.endsWith('ed')) {
        base = verb.slice(0, -2);
        if (verb.endsWith('ied')) base = verb.slice(0, -3) + 'y';
      } else {
        for (const [b, p] of Object.entries(IRREGULAR_VERBS)) {
          if (p.toLowerCase() === verb && b !== p) {
            base = b;
            break;
          }
        }
      }
      if (!base || !BASE_VERBS.has(base)) return null;
      const right = base;
      const corrected = sentence.replace(m[0], `${m[1]} ${right}`);
      return makeDraft(
        {
          category: 'past_simple',
          weight: 95,
          ruleEs: "Después de didn't / did not el verbo va en forma base: didn't go (no \"didn't went\").",
          errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
        },
        sentence,
        m[2],
        right,
        corrected,
      );
    },
  },
  // 4. "he don't" -> "he doesn't"
  {
    category: 'auxiliary',
    weight: 80,
    ruleEs: "Con he / she / it usamos doesn't en presente negativo (he doesn't, no \"he don't\").",
    errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
    test: (sentence) => {
      const m = sentence.match(/\b(he|she|it)\s+(don'?t)\b/i);
      if (!m) return null;
      const right = "doesn't";
      const corrected = sentence.replace(m[0], `${m[1]} ${right}`);
      return makeDraft(
        {
          category: 'auxiliary',
          weight: 80,
          ruleEs: "Con he / she / it usamos doesn't en presente negativo (he doesn't, no \"he don't\").",
          errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
        },
        sentence,
        `${m[1]} ${m[2]}`,
        `${m[1]} ${right}`,
        corrected,
      );
    },
  },
  // 5. "I am agree" -> "I agree"
  {
    category: 'collocation',
    weight: 75,
    ruleEs: '"Agree" ya es un verbo: decimos "I agree", no "I am agree".',
    errorKey: () => 'am_agree->agree',
    test: (sentence) => {
      const m = sentence.match(/\b(am|is|are)\s+agree\b/i);
      if (!m) return null;
      const corrected = sentence.replace(m[0], 'agree');
      return makeDraft(
        {
          category: 'collocation',
          weight: 75,
          ruleEs: '"Agree" ya es un verbo: decimos "I agree", no "I am agree".',
          errorKey: () => 'am_agree->agree',
        },
        sentence,
        m[0],
        'agree',
        corrected,
      );
    },
  },
  // 6. "I have 25 years" -> "I am 25 years old"
  {
    category: 'collocation',
    weight: 85,
    ruleEs: 'La edad se expresa con el verbo "to be": I am 25 years old (no "I have 25 years").',
    errorKey: () => 'have_years->am_years_old',
    test: (sentence) => {
      const m = sentence.match(
        /\b(i|you|he|she|we|they)\s+(have|has|had)\s+(\d+|twenty|thirty|forty|fifteen|sixteen|seventeen|eighteen|nineteen)\s+years?\b( old)?/i,
      );
      if (!m) return null;
      const be = { i: 'am', you: 'are', he: 'is', she: 'is', we: 'are', they: 'are' }[
        m[1].toLowerCase() as 'i' | 'you' | 'he' | 'she' | 'we' | 'they'
      ];
      const right = `${m[1]} ${be} ${m[3]} years old`;
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'collocation',
          weight: 85,
          ruleEs: 'La edad se expresa con el verbo "to be": I am 25 years old (no "I have 25 years").',
          errorKey: () => 'have_years->am_years_old',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 7. "I going to" -> "I am going to"
  {
    category: 'be_verb',
    weight: 82,
    ruleEs: 'Para planes cercanos usamos "be going to": I am going to..., she is going to...',
    errorKey: () => 'going_to->am_going_to',
    test: (sentence) => {
      const m = sentence.match(/\b(i|you|he|she|it|we|they)\s+going\s+to\b/i);
      if (!m) return null;
      const be = { i: 'am', you: 'are', he: 'is', she: 'is', it: 'is', we: 'are', they: 'are' }[
        m[1].toLowerCase() as 'i' | 'you' | 'he' | 'she' | 'it' | 'we' | 'they'
      ];
      const right = `${m[1]} ${be} going to`;
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'be_verb',
          weight: 82,
          ruleEs: 'Para planes cercanos usamos "be going to": I am going to..., she is going to...',
          errorKey: () => 'going_to->am_going_to',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 8. "more better" -> "better"
  {
    category: 'comparatives',
    weight: 72,
    ruleEs: 'Los comparativos irregulares no llevan "more": better, worse, easier.',
    errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
    test: (sentence) => {
      const m = sentence.match(/\bmore\s+(better|easier|worse|bigger|faster|smaller)\b/i);
      if (!m) return null;
      const right = m[1];
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'comparatives',
          weight: 72,
          ruleEs: 'Los comparativos irregulares no llevan "more": better, worse, easier.',
          errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 9. "We was" / "They was" -> were
  {
    category: 'past_simple',
    weight: 78,
    ruleEs: 'Con we / you / they el pasado de "to be" es "were".',
    errorKey: () => 'was->were',
    test: (sentence) => {
      const m = sentence.match(/\b(we|you|they)\s+was\b/i);
      if (!m) return null;
      const right = `${m[1]} were`;
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'past_simple',
          weight: 78,
          ruleEs: 'Con we / you / they el pasado de "to be" es "were".',
          errorKey: () => 'was->were',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 10. "I am boring" -> "I am bored"
  {
    category: 'adjectives',
    weight: 60,
    ruleEs: 'Con -ed describimos cómo nos sentimos (bored); con -ing describimos la cosa (boring).',
    errorKey: () => 'boring->bored',
    test: (sentence) => {
      const m = sentence.match(
        /\b(i am|i'm|he is|she is|we are|they are|you are)\s+(boring|interesting|exciting|tiring|confusing)\b/i,
      );
      if (!m) return null;
      const map: Record<string, string> = {
        boring: 'bored',
        interesting: 'interested',
        exciting: 'excited',
        tiring: 'tired',
        confusing: 'confused',
      };
      const right = `${m[1]} ${map[m[2].toLowerCase()]}`;
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'adjectives',
          weight: 60,
          ruleEs: 'Con -ed describimos cómo nos sentimos (bored); con -ing describimos la cosa (boring).',
          errorKey: () => 'boring->bored',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 11. "a" before vowel -> "an apple"
  {
    category: 'articles',
    weight: 40,
    ruleEs: 'Antes de sonido vocal usamos "an": an apple, an hour, an interview.',
    errorKey: () => 'a->an',
    test: (sentence) => {
      const m = sentence.match(/\b([Aa])\s+([aeiouAEIOU][a-z]+)\b/);
      if (!m) return null;
      const word = m[2].toLowerCase();
      if (['one', 'university', 'uniform', 'user', 'useful', 'european', 'unique'].includes(word))
        return null;
      const right = `${m[1] === 'A' ? 'An' : 'an'} ${m[2]}`;
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'articles',
          weight: 40,
          ruleEs: 'Antes de sonido vocal usamos "an": an apple, an hour, an interview.',
          errorKey: () => 'a->an',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 12. "People is" -> "People are"
  {
    category: 'agreement',
    weight: 68,
    ruleEs: '"People" es plural en inglés: people are.',
    errorKey: () => 'people_is->people_are',
    test: (sentence) => {
      const m = sentence.match(/\bpeople\s+is\b/i);
      if (!m) return null;
      const right = sentence.slice(m.index ?? 0, (m.index ?? 0) + m[0].length).replace(/is/i, 'are');
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'agreement',
          weight: 68,
          ruleEs: '"People" es plural en inglés: people are.',
          errorKey: () => 'people_is->people_are',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 13. "married with" -> "married to"
  {
    category: 'collocation',
    weight: 65,
    ruleEs: 'Se dice "married to someone" (no "married with").',
    errorKey: () => 'married_with->married_to',
    test: (sentence) => {
      const m = sentence.match(/\bmarried\s+with\b/i);
      if (!m) return null;
      const right = sentence.slice(m.index ?? 0, (m.index ?? 0) + m[0].length).replace(/with/i, 'to');
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'collocation',
          weight: 65,
          ruleEs: 'Se dice "married to someone" (no "married with").',
          errorKey: () => 'married_with->married_to',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 14. Uncountables
  {
    category: 'vocabulary',
    weight: 55,
    ruleEs: 'Algunos sustantivos son incontables y no llevan -s: information, advice, money, furniture.',
    errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
    test: (sentence) => {
      const m = sentence.match(/\b(informations|advices|furnitures|moneys|peoples|equipments)\b/i);
      if (!m) return null;
      const map: Record<string, string> = {
        informations: 'information',
        advices: 'advice',
        furnitures: 'furniture',
        moneys: 'money',
        peoples: 'people',
        equipments: 'equipment',
      };
      const right = map[m[1].toLowerCase()];
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'vocabulary',
          weight: 55,
          ruleEs:
            'Algunos sustantivos son incontables y no llevan -s: information, advice, money, furniture.',
          errorKey: (w, r) => `${w.toLowerCase()}->${r.toLowerCase()}`,
        },
        sentence,
        m[1],
        right,
        corrected,
      );
    },
  },
  // 15. Double negative
  {
    category: 'negation',
    weight: 66,
    ruleEs: 'En inglés estándar no se usa doble negación: I don\'t know anything (no "nothing").',
    errorKey: () => 'double_negative',
    test: (sentence) => {
      const m = sentence.match(
        /\b(don'?t|doesn'?t|didn'?t|can'?t|won'?t)\s+([a-z ]+?)\s+(nothing|nobody|nowhere)\b/i,
      );
      if (!m) return null;
      const map: Record<string, string> = { nothing: 'anything', nobody: 'anybody', nowhere: 'anywhere' };
      const right = sentence
        .slice(m.index ?? 0, (m.index ?? 0) + m[0].length)
        .replace(new RegExp(m[3], 'i'), map[m[3].toLowerCase()]);
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'negation',
          weight: 66,
          ruleEs: 'En inglés estándar no se usa doble negación: I don\'t know anything (no "nothing").',
          errorKey: () => 'double_negative',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 16. "How I can" -> "How can I"
  {
    category: 'questions',
    weight: 64,
    ruleEs: 'En preguntas con wh- el auxiliar va antes del sujeto: How can I...? What did you...?',
    errorKey: () => 'question_word_order',
    test: (sentence) => {
      const m = sentence.match(
        /\b(what|where|when|why|how|who)\s+(i|you|he|she|we|they)\s+(can|could|do|does|did|are|is|will|would|should)\b/i,
      );
      if (!m) return null;
      const right = `${m[1]} ${m[3]} ${m[2]}`;
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'questions',
          weight: 64,
          ruleEs: 'En preguntas con wh- el auxiliar va antes del sujeto: How can I...? What did you...?',
          errorKey: () => 'question_word_order',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 17. "I very like" -> "I really like"
  {
    category: 'adverbs',
    weight: 62,
    ruleEs: 'Se dice "I really like..." (no "I very like...").',
    errorKey: () => 'very_like->really_like',
    test: (sentence) => {
      const m = sentence.match(/\b(i|you|we|they|he|she)\s+very\s+(like|love|enjoy|want)\b/i);
      if (!m) return null;
      const right = `${m[1]} really ${m[2]}`;
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'adverbs',
          weight: 62,
          ruleEs: 'Se dice "I really like..." (no "I very like...").',
          errorKey: () => 'very_like->really_like',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
  // 18. "I am living here since" -> "I have been living here since"
  {
    category: 'present_perfect',
    weight: 74,
    ruleEs: 'Con "since" o "for" + tiempo usamos present perfect: I have lived here since 2020.',
    errorKey: () => 'present_perfect_since',
    test: (sentence) => {
      const m = sentence.match(
        /\b(i am|i'm|he is|she is|we are|they are|you are)\s+(living|working|studying)\s+([a-z ]+?)\s+(since|for)\b/i,
      );
      if (!m) return null;
      const subject = m[1].toLowerCase().replace(/['’]m/, ' am').split(' ')[0] as string;
      const have = subject === 'he' || subject === 'she' ? 'has' : 'have';
      const participle: Record<string, string> = {
        living: 'living',
        working: 'working',
        studying: 'studying',
      };
      const right = `${subject} ${have} been ${participle[m[2].toLowerCase()]} ${m[3]} ${m[4]}`;
      const corrected = sentence.replace(m[0], right);
      return makeDraft(
        {
          category: 'present_perfect',
          weight: 74,
          ruleEs: 'Con "since" o "for" + tiempo usamos present perfect: I have lived here since 2020.',
          errorKey: () => 'present_perfect_since',
        },
        sentence,
        m[0],
        right,
        corrected,
      );
    },
  },
];

/**
 * Detecta el error más importante de una frase y devuelve la corrección.
 * Si no hay errores conocidos devuelve null.
 */
export function findCorrection(sentence: string): Correction | null {
  const trimmed = sentence.trim();
  if (!trimmed) return null;
  const drafts: CorrectionDraft[] = [];
  for (const rule of rules) {
    const draft = rule.test(trimmed);
    if (draft) drafts.push(draft);
  }
  if (drafts.length === 0) return null;
  drafts.sort((a, b) => b.weight - a.weight);
  const best = drafts[0];
  return {
    wrong: best.wrong,
    right: best.right,
    ruleEs: best.ruleEs,
    original: best.original,
    corrected: best.corrected,
    category: best.category,
    errorKey: best.errorKey,
  };
}

/** Detecta TODOS los errores reconocidos (para contar penalizaciones). */
export function findAllCorrections(sentence: string): Correction[] {
  const trimmed = sentence.trim();
  if (!trimmed) return [];
  const drafts: CorrectionDraft[] = [];
  for (const rule of rules) {
    const draft = rule.test(trimmed);
    if (draft) drafts.push(draft);
  }
  return drafts.map((best) => ({
    wrong: best.wrong,
    right: best.right,
    ruleEs: best.ruleEs,
    original: best.original,
    corrected: best.corrected,
    category: best.category,
    errorKey: best.errorKey,
  }));
}

/** Aplica la corrección principal a una frase. */
export function tryCorrectSentences(text: string): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  return sentences.map((s) => findCorrection(s)?.corrected ?? s);
}

/** Normaliza una respuesta de texto para comparaciones. */
export function normalizeAnswer(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[.,!?;:¿¡"“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
