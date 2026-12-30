import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Mic,
  MicOff,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExerciseCard } from '../components/ExerciseCard';
import {
  LEVEL_LABELS,
  type SpeakingSample,
  estimateAbility,
  estimateSpeaking,
  mapScoreToLevel,
} from '../lib/cefr';
import { findAllCorrections, normalizeAnswer } from '../lib/corrections';
import { buildTest } from '../lib/testGenerator';
import { recordSpeakingSample } from '../services/audioCapture';
import { speechService } from '../services/speechService';
import { useAppStore } from '../store/useAppStore';
import type { CefrLevel, SkillId, TestAnswerDetail, TestResult } from '../types';

type Screen = 'intro' | 'test' | 'speaking' | 'result';

export function TestPage() {
  const navigate = useNavigate();
  const { profile, tests, recordTest, recordError, saveProfile, regeneratePlan, requestMic } = useAppStore();

  const level: CefrLevel = profile?.comprehensionLevel ?? 'A1';
  // El diagnóstico inicial se guarda con variant 0; los tests reales alternan entre 1 y 2.
  const previousTests = useMemo(() => tests.filter((t) => t.details?.variant !== 0), [tests]);
  const variant = useMemo(() => (previousTests.length % 2) + 1, [previousTests.length]);
  const definition = useMemo(() => buildTest(level, variant), [level, variant]);

  const [screen, setScreen] = useState<Screen>('intro');
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<TestAnswerDetail[]>([]);
  const [waitingNext, setWaitingNext] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [saving, setSaving] = useState(false);

  // Expresión oral del test (opcional).
  const [speakingQuestion] = useState('Tell me about something you did last weekend. Use the past tense.');
  const [speakingStatus, setSpeakingStatus] = useState<'idle' | 'recording' | 'done' | 'skipped' | 'denied'>(
    'idle',
  );
  const [speakingSample, setSpeakingSample] = useState<SpeakingSample | null>(null);
  const [speakingTranscript, setSpeakingTranscript] = useState('');
  const [speakingError, setSpeakingError] = useState<string | null>(null);
  const [playingQuestion, setPlayingQuestion] = useState(false);

  const total = definition.questions.length;
  const currentQuestion = definition.questions[index];

  async function answerQuestion(res: {
    isCorrect: boolean;
    userAnswer: string;
    correctAnswer: string;
    errorKey?: string;
  }) {
    if (!currentQuestion) return;
    const detail: TestAnswerDetail = {
      exerciseId: currentQuestion.exercise.id,
      level: currentQuestion.exercise.level,
      skill: currentQuestion.skill as SkillId,
      prompt:
        currentQuestion.exercise.type === 'trivia'
          ? currentQuestion.exercise.question
          : currentQuestion.exercise.id,
      userAnswer: res.userAnswer,
      correctAnswer: res.correctAnswer,
      isCorrect: res.isCorrect,
      errorKey: res.errorKey ?? currentQuestion.exercise.errorKey ?? null,
    };
    setAnswers((prev) => [...prev, detail]);
    setWaitingNext(true);
  }

  function nextQuestion() {
    setWaitingNext(false);
    if (index + 1 >= total) {
      setScreen('speaking');
    } else {
      setIndex(index + 1);
    }
  }

  async function playSpeakingQuestion() {
    setPlayingQuestion(true);
    try {
      await speechService.speak(speakingQuestion, {
        rate: 0.9,
        onEnd: () => setPlayingQuestion(false),
        onError: () => setPlayingQuestion(false),
      });
    } catch {
      setPlayingQuestion(false);
    }
  }

  async function recordTestSpeaking() {
    setSpeakingError(null);
    setSpeakingStatus('recording');
    const permission = await requestMic();
    if (permission !== 'granted') {
      setSpeakingStatus('denied');
      setSpeakingError('Permiso de micrófono denegado. Puedes continuar sin expresión oral.');
      return;
    }
    const sample = await recordSpeakingSample({ maxDurationMs: 9000, silenceMs: 1500, lang: 'en-US' });
    if (!sample.supported) {
      setSpeakingStatus('denied');
      setSpeakingError('No se pudo analizar el audio real. Puedes continuar sin expresión oral.');
      return;
    }
    setSpeakingTranscript(sample.transcript);
    if (!sample.transcript.trim() || sample.audioDurationMs < 250) {
      setSpeakingError('No se reconoció voz suficiente. Puedes repetir o continuar sin expresión oral.');
      setSpeakingStatus('idle');
      return;
    }
    const corrections = findAllCorrections(sample.transcript);
    const speaking: SpeakingSample = {
      transcript: sample.transcript,
      audioDurationMs: sample.audioDurationMs,
      rmsSamples: sample.rmsSamples,
      confidence: sample.confidence,
      grammarErrors: corrections.length,
      relevant: /yesterday|last|went|did|was|were|played|watched|visited|worked|had/i.test(sample.transcript),
    };
    const estimate = estimateSpeaking(speaking);
    if (!estimate) {
      setSpeakingError(
        'El audio fue demasiado corto para evaluar. Intenta hablar más o continúa sin expresión oral.',
      );
      setSpeakingStatus('idle');
      return;
    }
    setSpeakingSample(speaking);
    setSpeakingStatus('done');
    for (const correction of corrections) {
      await recordError({
        errorKey: correction.errorKey,
        wrong: correction.wrong,
        right: correction.right,
        originalSentence: correction.original,
        correctedSentence: correction.corrected,
        ruleEs: correction.ruleEs,
        category: correction.category,
        domain: 'production',
        quality: 2,
      });
    }
  }

  async function finishTest(sample: SpeakingSample | null) {
    setSaving(true);
    try {
      const abilityAnswers = answers.map((a) => ({ level: a.level, skill: a.skill, correct: a.isCorrect }));
      const comprehension = estimateAbility(abilityAnswers, 1.5);
      const speakingEstimate = sample ? estimateSpeaking(sample) : null;

      const totalBySkill = (skill: SkillId) => {
        const list = answers.filter((a) => a.skill === skill);
        if (list.length === 0) return 0;
        return Math.round((list.filter((a) => a.isCorrect).length / list.length) * 100);
      };

      const speakingScore = speakingEstimate ? speakingEstimate.score : null;
      const comprehensionLevel = comprehension.level;
      const estimated: CefrLevel =
        speakingScore !== null
          ? mapScoreToLevel((levelToScore(comprehensionLevel) * 2 + speakingScore) / 3)
          : comprehensionLevel;

      const recurringErrors = answers
        .filter((a) => !a.isCorrect)
        .map((a) => a.errorKey)
        .filter((k): k is string => Boolean(k));

      const test: TestResult = {
        clientEventId: `test-${crypto.randomUUID()}`,
        takenAt: new Date().toISOString(),
        estimatedLevel: estimated,
        comprehensionLevel,
        speakingLevel: speakingEstimate ? speakingEstimate.level : null,
        scores: {
          listening: totalBySkill('listening'),
          vocabulary: totalBySkill('vocabulary'),
          grammar: totalBySkill('grammar'),
          speaking: speakingScore,
        },
        recurringErrors,
        details: {
          answers,
          explanationEs: comprehension.explanationEs,
          speakingNotes: speakingEstimate?.explanationEs,
          variant,
        },
      };

      await recordTest(test);

      // Guardar errores recurrentes como reconocimiento y actualizar el perfil.
      for (const a of answers.filter((x) => !x.isCorrect)) {
        const key = a.errorKey ?? `test:${a.exerciseId}`;
        await recordError({
          errorKey: key,
          wrong: a.userAnswer.slice(0, 80),
          right: a.correctAnswer.slice(0, 80),
          originalSentence: a.prompt.slice(0, 120),
          correctedSentence: a.correctAnswer.slice(0, 120),
          ruleEs: 'Error detectado en el test.',
          category: a.skill,
          domain: 'recognition',
          quality: 1,
        });
      }

      const patch: Record<string, unknown> = {
        comprehensionLevel,
      };
      if (speakingEstimate) {
        patch.speakingLevel = speakingEstimate.level;
        patch.speakingAssessed = true;
      }
      await saveProfile(patch, { silent: true });
      await regeneratePlan();

      setResult(test);
      setScreen('result');
    } finally {
      setSaving(false);
    }
  }

  function levelToScore(level: CefrLevel): number {
    return { A1: 25, A2: 42, B1: 58, B2: 73, C1: 87, C2: 97 }[level];
  }

  const previous = previousTests.length > 0 ? previousTests[previousTests.length - 1] : null;

  if (screen === 'intro') {
    return (
      <div className="mx-auto max-w-2xl space-y-5 animate-fade-in">
        <button type="button" className="btn-ghost px-2 py-1.5 text-xs" onClick={() => navigate(-1)}>
          <ArrowLeft size={14} /> Volver
        </button>
        <div className="card space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/15 text-brand-200">
              <ClipboardCheck size={24} />
            </span>
            <div>
              <h1 className="text-xl font-bold">Test de nivel</h1>
              <p className="text-sm text-slate-400">
                Variante {variant} · Nivel base {level} · {definition.questions.length} preguntas
              </p>
            </div>
          </div>
          <p className="text-sm text-slate-300">
            Las preguntas son nuevas y de dificultad comparable a tu nivel actual. Incluye escucha,
            vocabulario, gramática y una parte opcional de expresión oral con micrófono.
          </p>
          {previous && (
            <div className="rounded-xl bg-white/5 px-3 py-2 text-xs text-slate-400">
              Último test: {new Date(previous.takenAt).toLocaleDateString('es')} · nivel{' '}
              {previous.estimatedLevel}. Al terminar podrás comparar qué mejoró.
            </div>
          )}
          <button type="button" className="btn-primary w-full" onClick={() => setScreen('test')}>
            Empezar test
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'test') {
    const progress = ((index + (waitingNext ? 1 : 0)) / total) * 100;
    return (
      <div className="mx-auto max-w-2xl space-y-4 animate-fade-in">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold">Test de nivel</h1>
          <span className="chip">
            {index + 1} / {total}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-brand-500 transition-all"
            style={{ width: `${progress}%` }}
          />
        </div>
        {currentQuestion && (
          <div className="card">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs uppercase tracking-wide text-slate-400">{currentQuestion.skill}</span>
              <span className="chip">Nivel {currentQuestion.exercise.level}</span>
            </div>
            <ExerciseCard
              key={currentQuestion.exercise.id}
              exercise={currentQuestion.exercise}
              seed={variant * 10 + index}
              immediateFeedback={false}
              locked={waitingNext}
              onAnswer={(res) => void answerQuestion(res)}
            />
          </div>
        )}
        {waitingNext && (
          <div className="flex justify-end">
            <button type="button" className="btn-primary" onClick={nextQuestion}>
              {index + 1 >= total ? 'Continuar a expresión oral' : 'Siguiente pregunta'}
            </button>
          </div>
        )}
      </div>
    );
  }

  if (screen === 'speaking') {
    return (
      <div className="mx-auto max-w-2xl space-y-4 animate-fade-in">
        <h1 className="text-xl font-bold">Expresión oral (opcional)</h1>
        <p className="text-sm text-slate-400">
          Responde en inglés a la pregunta. Solo evaluamos si podemos analizar el audio real.
        </p>
        <div className="card space-y-4">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
            <p className="text-base font-semibold">{speakingQuestion}</p>
            <button
              type="button"
              className="btn-secondary mt-2 px-3 py-1.5 text-xs"
              onClick={() => void playSpeakingQuestion()}
            >
              <Volume2 size={14} className={playingQuestion ? 'animate-pulse' : ''} /> Escuchar pregunta
            </button>
          </div>
          {speakingStatus === 'recording' && (
            <div className="flex items-center gap-3 rounded-xl bg-brand-500/10 px-3 py-3 text-sm text-brand-200">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-400" /> Grabando…
            </div>
          )}
          {speakingTranscript && (
            <div className="rounded-xl bg-white/5 px-3 py-2 text-sm">
              <p className="text-xs text-slate-400">Transcripción:</p>
              <p>{speakingTranscript}</p>
            </div>
          )}
          {speakingError && (
            <p className="rounded-xl bg-amber-400/10 px-3 py-2 text-xs text-amber-200">{speakingError}</p>
          )}
          {speakingStatus === 'done' && speakingSample && (
            <div className="rounded-xl bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              Audio analizado: {Math.round(speakingSample.audioDurationMs)} ms.
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              onClick={() => void recordTestSpeaking()}
              disabled={speakingStatus === 'recording'}
            >
              {speakingStatus === 'recording' ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Mic size={16} />
              )}
              {speakingStatus === 'done' ? 'Grabar de nuevo' : 'Grabar respuesta'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void finishTest(null)}
              disabled={saving}
            >
              <MicOff size={16} /> Continuar sin micrófono
            </button>
            {speakingStatus === 'done' && speakingSample && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => void finishTest(speakingSample)}
                disabled={saving}
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />} Ver
                resultado
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Result
  if (!result) return null;
  const prev = previous ?? (tests.length > 1 ? tests[tests.length - 2] : null);
  return (
    <div className="mx-auto max-w-2xl space-y-4 animate-fade-in">
      <div className="text-center">
        <CheckCircle2 className="mx-auto mb-2 text-emerald-400" size={36} />
        <h1 className="text-2xl font-bold">Resultado del test</h1>
        <p className="text-sm text-slate-400">Variante {variant} completada y guardada.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="card">
          <p className="text-xs uppercase tracking-wide text-slate-400">Nivel estimado</p>
          <p className="mt-1 text-2xl font-bold text-brand-200">{LEVEL_LABELS[result.estimatedLevel]}</p>
          <p className="mt-1 text-xs text-slate-400">Comprensión: {result.comprehensionLevel}</p>
        </div>
        <div className="card">
          <p className="text-xs uppercase tracking-wide text-slate-400">Expresión oral</p>
          <p
            className={`mt-1 text-2xl font-bold ${result.speakingLevel ? 'text-emerald-200' : 'text-amber-300'}`}
          >
            {result.speakingLevel ? LEVEL_LABELS[result.speakingLevel] : 'Pendiente'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {result.speakingLevel ? 'Evaluada con audio real.' : 'No se analizó audio real.'}
          </p>
        </div>
      </div>

      <div className="card grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SkillBar label="Escucha" value={result.scores.listening} previous={prev?.scores.listening ?? null} />
        <SkillBar
          label="Vocabulario"
          value={result.scores.vocabulary}
          previous={prev?.scores.vocabulary ?? null}
        />
        <SkillBar label="Gramática" value={result.scores.grammar} previous={prev?.scores.grammar ?? null} />
        <SkillBar
          label="Expresión oral"
          value={result.scores.speaking}
          previous={prev?.scores.speaking ?? null}
        />
      </div>

      {result.details.explanationEs && (
        <div className="card">
          <p className="mb-1 text-sm font-semibold">¿En qué se basa el resultado?</p>
          <p className="whitespace-pre-line text-sm text-slate-300">{result.details.explanationEs}</p>
          {result.details.speakingNotes && (
            <p className="mt-2 whitespace-pre-line text-sm text-slate-300">{result.details.speakingNotes}</p>
          )}
        </div>
      )}

      {result.recurringErrors.length > 0 && (
        <div className="card">
          <p className="text-sm font-semibold">Errores recurrentes detectados</p>
          <p className="mt-1 text-xs text-slate-400">{result.recurringErrors.slice(0, 8).join(' · ')}</p>
          <p className="mt-2 text-xs text-slate-400">
            Se guardaron para repetición espaciada en juegos y tutor.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => navigate('/progreso')}>
          <TrendingUp size={16} /> Ver mi progreso
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            setScreen('intro');
            setIndex(0);
            setAnswers([]);
            setWaitingNext(false);
            setResult(null);
            setSpeakingStatus('idle');
            setSpeakingSample(null);
            setSpeakingTranscript('');
          }}
        >
          Hacer otro test
        </button>
        <button type="button" className="btn-ghost" onClick={() => navigate('/')}>
          Ir a inicio
        </button>
      </div>
    </div>
  );
}

function SkillBar({
  label,
  value,
  previous,
}: { label: string; value: number | null; previous: number | null }) {
  const delta = value !== null && previous !== null ? value - previous : null;
  return (
    <div className="rounded-xl bg-white/5 px-3 py-2">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="mt-0.5 text-lg font-bold">{value !== null ? `${Math.round(value)}%` : '—'}</p>
      {delta !== null && (
        <p
          className={`text-[11px] ${delta > 0 ? 'text-emerald-300' : delta < 0 ? 'text-red-300' : 'text-slate-400'}`}
        >
          {delta > 0 ? '+' : ''}
          {Math.round(delta)} vs. anterior
        </p>
      )}
    </div>
  );
}

void normalizeAnswer;
