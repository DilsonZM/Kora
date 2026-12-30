import {
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  Loader2,
  Mic,
  MicOff,
  Sparkles,
  Target,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar3D } from '../components/Avatar3D';
import { ExerciseCard } from '../components/ExerciseCard';
import { INTEREST_OPTIONS } from '../data/topics';
import { LEVEL_DESCRIPTIONS_ES, LEVEL_LABELS, estimateSpeaking } from '../lib/cefr';
import type { SpeakingSample } from '../lib/cefr';
import { findAllCorrections, normalizeAnswer } from '../lib/corrections';
import { type DiagnosticQuestion, buildDiagnostic, evaluateDiagnostic } from '../lib/diagnostics';
import { isRelevantToTopic } from '../lib/tutorEngine';
import { recordSpeakingSample } from '../services/audioCapture';
import { speechService } from '../services/speechService';
import { useAppStore } from '../store/useAppStore';

type Step = 'preferences' | 'conversation' | 'exercises' | 'speaking' | 'result';

export function DiagnosticPage() {
  const navigate = useNavigate();
  const { profile, saveProfile, regeneratePlan, recordError, micStatus, requestMic } = useAppStore();

  const [step, setStep] = useState<Step>('preferences');
  const [learningGoal, setLearningGoal] = useState(profile?.learningGoal ?? '');
  const [interests, setInterests] = useState<string[]>(profile?.interests ?? []);
  const [dailyMinutes, setDailyMinutes] = useState(profile?.dailyMinutes ?? 15);

  const questions = useMemo<DiagnosticQuestion[]>(() => buildDiagnostic(1), []);
  const [qIndex, setQIndex] = useState(0);
  const [results, setResults] = useState<{ exerciseId: string; correct: boolean }[]>([]);
  const [lastFeedback, setLastFeedback] = useState<{ correct: boolean; explanation: string } | null>(null);

  // Conversación breve inicial con el tutor.
  const [conversationStep, setConversationStep] = useState(0);
  const [conversationAnswers, setConversationAnswers] = useState<string[]>([]);
  const [conversationInput, setConversationInput] = useState('');
  const [tutorLine, setTutorLine] = useState('');
  const [tutorThinking, setTutorThinking] = useState(false);
  const conversationPrompts = useMemo(
    () => [
      { en: "Hi! I'm Kora. What is your name?", es: '¿Cómo te llamas?' },
      { en: 'Nice to meet you! Why do you want to learn English?', es: '¿Por qué quieres aprender inglés?' },
      {
        en: 'Great. How much time do you have to practice every day?',
        es: '¿Cuánto tiempo tienes para practicar cada día?',
      },
    ],
    [],
  );

  // Expresión oral.
  const [speakingResult, setSpeakingResult] = useState<SpeakingSample | null>(null);
  const [speakingStatus, setSpeakingStatus] = useState<'idle' | 'recording' | 'done' | 'skipped' | 'denied'>(
    'idle',
  );
  const [speakingTranscript, setSpeakingTranscript] = useState('');
  const [speakingError, setSpeakingError] = useState<string | null>(null);
  const [speakingQuestion] = useState(
    'Tell me about your typical day. What do you do in the morning and in the afternoon?',
  );
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const [finalResult, setFinalResult] = useState<ReturnType<typeof evaluateDiagnostic> | null>(null);
  const [saving, setSaving] = useState(false);
  const abortRef = useRef(false);

  useEffect(() => {
    return () => {
      abortRef.current = true;
    };
  }, []);

  function toggleInterest(id: string) {
    setInterests((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  }

  async function goToConversation() {
    if (!learningGoal.trim()) {
      setLearningGoal('Hablar inglés con más confianza');
    }
    setStep('conversation');
    setTutorLine(conversationPrompts[0].en);
    setTutorThinking(true);
    try {
      await speechService.speak(conversationPrompts[0].en, { rate: 0.92, onError: () => undefined });
    } catch {
      // Sin voz: el texto sigue visible.
    }
    setTutorThinking(false);
  }

  async function sendConversationAnswer() {
    const answer = conversationInput.trim();
    if (!answer) return;
    const nextAnswers = [...conversationAnswers, answer];
    setConversationAnswers(nextAnswers);
    setConversationInput('');

    // Guardar errores detectados durante la conversación como producción oral.
    const corrections = findAllCorrections(answer);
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

    const nextStep = conversationStep + 1;
    if (nextStep >= conversationPrompts.length) {
      setConversationStep(nextStep);
      setTutorLine("Thank you! That's very helpful. Let's try a few short activities now.");
      setTutorThinking(true);
      try {
        await speechService.speak("Thank you! That's very helpful.", {
          rate: 0.92,
          onError: () => undefined,
        });
      } catch {
        // noop
      }
      setTutorThinking(false);
      setStep('exercises');
      return;
    }

    setConversationStep(nextStep);
    const prompt = conversationPrompts[nextStep];
    setTutorLine(prompt.en);
    setTutorThinking(true);
    try {
      await speechService.speak(prompt.en, { rate: 0.92, onError: () => undefined });
    } catch {
      // noop
    }
    setTutorThinking(false);
  }

  async function handleExerciseAnswer(result: {
    isCorrect: boolean;
    errorKey?: string;
    userAnswer: string;
    correctAnswer: string;
  }) {
    const current = questions[qIndex];
    setResults((prev) => [...prev, { exerciseId: current.exercise.id, correct: result.isCorrect }]);
    setLastFeedback({
      correct: result.isCorrect,
      explanation: current.exercise.explanationEs,
    });
    // Registrar error de reconocimiento si falló y hay errorKey o generamos uno con la respuesta.
    if (!result.isCorrect) {
      const ex = current.exercise;
      const errorKey = ex.errorKey ?? `diagnostic:${ex.id}`;
      const wrong = result.userAnswer;
      const right = result.correctAnswer;
      if (errorKey && wrong !== right) {
        await recordError({
          errorKey,
          wrong: wrong.slice(0, 80),
          right: right.slice(0, 80),
          originalSentence:
            ex.type === 'trivia'
              ? ex.question
              : ex.type === 'fill_blank'
                ? ex.sentenceParts.join('___')
                : 'Emparejar',
          correctedSentence: right.slice(0, 120),
          ruleEs: ex.explanationEs,
          category: 'diagnostic',
          domain: 'recognition',
          quality: 1,
        });
      }
    }
  }

  function nextQuestion() {
    setLastFeedback(null);
    if (qIndex + 1 >= questions.length) {
      setStep('speaking');
    } else {
      setQIndex(qIndex + 1);
    }
  }

  async function playSpeakingQuestion() {
    setPreviewPlaying(true);
    try {
      await speechService.speak(speakingQuestion, {
        rate: 0.9,
        onEnd: () => setPreviewPlaying(false),
        onError: () => setPreviewPlaying(false),
      });
    } catch {
      setPreviewPlaying(false);
    }
  }

  async function startSpeaking() {
    setSpeakingError(null);
    setSpeakingStatus('recording');
    const permission = await requestMic();
    if (permission !== 'granted') {
      setSpeakingStatus('denied');
      setSpeakingError(
        permission === 'denied'
          ? 'Permiso de micrófono denegado. Puedes continuar: la expresión oral quedará pendiente.'
          : 'No hay micrófono disponible en este dispositivo. La expresión oral quedará pendiente.',
      );
      return;
    }
    const sample = await recordSpeakingSample({ maxDurationMs: 8000, silenceMs: 1400, lang: 'en-US' });
    if (!sample.supported) {
      setSpeakingStatus('denied');
      setSpeakingError(
        sample.error === 'microphone-denied'
          ? 'Permiso de micrófono denegado. La expresión oral quedará pendiente.'
          : 'No se pudo analizar el audio real. La expresión oral quedará pendiente.',
      );
      return;
    }
    setSpeakingTranscript(sample.transcript);
    if (!sample.transcript.trim()) {
      setSpeakingError(
        'No se reconoció voz en el audio. Puedes repetir o dejar la expresión oral pendiente.',
      );
      setSpeakingStatus('idle');
      return;
    }
    const corrections = findAllCorrections(sample.transcript);
    const sampleForEstimate: SpeakingSample = {
      transcript: sample.transcript,
      audioDurationMs: sample.audioDurationMs,
      rmsSamples: sample.rmsSamples,
      confidence: sample.confidence,
      grammarErrors: corrections.length,
      relevant: isRelevantToTopic('daily_life', sample.transcript, 'A2'),
    };
    const estimate = estimateSpeaking(sampleForEstimate);
    if (!estimate) {
      setSpeakingError(
        'El audio no tuvo suficiente duración para analizar. Intenta hablar un poco más o déjalo pendiente.',
      );
      setSpeakingStatus('idle');
      return;
    }
    setSpeakingResult(sampleForEstimate);
    setSpeakingStatus('done');
    // Guardar errores de producción detectados al hablar.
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

  function skipSpeaking() {
    setSpeakingStatus('skipped');
    setSpeakingResult(null);
    finishDiagnostic(null);
  }

  async function finishDiagnostic(sample: SpeakingSample | null) {
    const allResults = [...results];
    // La conversación inicial también cuenta como respuestas de expresión (no de comprensión).
    // Para comprensión solo contamos los ejercicios.
    const evaluation = evaluateDiagnostic(questions, allResults, sample);
    setFinalResult(evaluation);

    const comprehension = evaluation.comprehensionLevel;
    const speaking = evaluation.speakingLevel;
    const speakingScore = evaluation.scores.speaking;

    const patch: Partial<typeof profile> = {
      learningGoal: learningGoal.trim() || 'Hablar inglés con más confianza',
      interests: interests.length > 0 ? interests : ['daily_life'],
      dailyMinutes,
      comprehensionLevel: comprehension,
      speakingLevel: speaking,
      speakingAssessed: Boolean(speaking),
      diagnosticCompleted: true,
    };

    // Guardar en el perfil antes de generar el plan.
    setSaving(true);
    try {
      await saveProfile(patch, { silent: true });
      await regeneratePlan();
      // Guardar test de diagnóstico inicial.
      if (speakingScore !== undefined) {
        const detailAnswers = questions.map((q, idx) => ({
          exerciseId: q.exercise.id,
          level: q.exercise.level,
          skill: q.skill === 'mixed' ? q.exercise.skill : q.skill,
          prompt: q.exercise.type === 'trivia' ? q.exercise.question : q.exercise.id,
          userAnswer: '',
          correctAnswer: '',
          isCorrect: results[idx]?.correct ?? false,
          errorKey: q.exercise.errorKey ?? null,
        }));
        const { recordTest } = useAppStore.getState();
        await recordTest({
          clientEventId: `diag-${crypto.randomUUID()}`,
          takenAt: new Date().toISOString(),
          estimatedLevel: comprehension,
          comprehensionLevel: comprehension,
          speakingLevel: speaking,
          scores: {
            listening: evaluation.scores.listening,
            vocabulary: evaluation.scores.vocabulary,
            grammar: evaluation.scores.grammar,
            speaking: speakingScore,
          },
          recurringErrors: [],
          details: {
            answers: detailAnswers,
            explanationEs: evaluation.explanationEs,
            speakingNotes: evaluation.speakingExplanationEs,
            variant: 0,
          },
        });
      }
    } finally {
      setSaving(false);
    }
    void normalizeAnswer;
    setStep('result');
  }

  // ---------------------------------------------------------------- Render helpers
  if (step === 'preferences') {
    return (
      <div className="mx-auto min-h-screen w-full max-w-2xl px-4 py-8">
        <div className="mb-6 flex items-center gap-3">
          <Avatar3D speaking={false} listening={false} mouthOpen={0} className="h-20 w-20 shrink-0" />
          <div>
            <h1 className="text-xl font-bold">Bienvenido a Kora 👋</h1>
            <p className="text-sm text-slate-400">Cuéntame un poco para armar tu plan personal.</p>
          </div>
        </div>

        <div className="card space-y-5">
          <div>
            <span className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Target size={16} className="text-brand-300" /> ¿Para qué quieres aprender inglés?
            </span>
            <input
              className="input"
              aria-label="¿Para qué quieres aprender inglés?"
              value={learningGoal}
              onChange={(e) => setLearningGoal(e.target.value)}
              placeholder="Ej.: viajar, conseguir trabajo, entrevistas técnicas…"
            />
          </div>

          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <BookOpen size={16} className="text-brand-300" /> ¿Qué temas te interesan?
            </p>
            <div className="flex flex-wrap gap-2">
              {INTEREST_OPTIONS.map((opt) => {
                const active = interests.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleInterest(opt.id)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'border-brand-400 bg-brand-500/25 text-brand-100'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <Clock size={16} className="text-brand-300" /> ¿Cuántos minutos puedes practicar al día?
            </p>
            <div className="flex flex-wrap gap-2">
              {[5, 10, 15, 20, 30, 45].map((min) => (
                <button
                  key={min}
                  type="button"
                  onClick={() => setDailyMinutes(min)}
                  className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                    dailyMinutes === min
                      ? 'border-brand-400 bg-brand-500/25 text-brand-100'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {min} min
                </button>
              ))}
            </div>
          </div>

          <button type="button" className="btn-primary w-full" onClick={() => void goToConversation()}>
            Empezar mi diagnóstico
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    );
  }

  if (step === 'conversation') {
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-4 py-8">
        <div className="mb-4 text-center">
          <h1 className="text-xl font-bold">Primera conversación</h1>
          <p className="text-sm text-slate-400">
            Habla con Kora y conoce tu punto de partida (paso {conversationStep + 1}/3).
          </p>
        </div>
        <div className="card flex flex-1 flex-col items-center justify-center gap-4">
          <Avatar3D speaking={tutorThinking} listening={false} mouthOpen={0} className="h-40 w-40" />
          <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-center">
            <p className="text-lg font-semibold">{tutorLine}</p>
            {conversationStep < conversationPrompts.length && (
              <p className="mt-1 text-xs text-slate-400">{conversationPrompts[conversationStep]?.es}</p>
            )}
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <input
            className="input flex-1"
            value={conversationInput}
            onChange={(e) => setConversationInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void sendConversationAnswer();
            }}
            placeholder="Responde en inglés…"
          />
          <button
            type="button"
            className="btn-primary"
            onClick={() => void sendConversationAnswer()}
            disabled={!conversationInput.trim()}
          >
            Responder
          </button>
        </div>
      </div>
    );
  }

  if (step === 'exercises') {
    const current = questions[qIndex];
    return (
      <div className="mx-auto min-h-screen w-full max-w-2xl px-4 py-8">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-xl font-bold">Actividades de diagnóstico</h1>
          <span className="chip">
            {qIndex + 1} / {questions.length}
          </span>
        </div>
        <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-brand-500 transition-all"
            style={{ width: `${((qIndex + (lastFeedback ? 1 : 0)) / questions.length) * 100}%` }}
          />
        </div>
        <div className="card">
          <p className="mb-3 text-xs uppercase tracking-wide text-slate-400">
            Nivel {current.exercise.level} ·{' '}
            {current.skill === 'mixed' ? current.exercise.skill : current.skill}
          </p>
          <ExerciseCard
            key={current.exercise.id}
            exercise={current.exercise}
            seed={qIndex + 1}
            immediateFeedback
            onAnswer={(res) => void handleExerciseAnswer(res)}
          />
        </div>
        {lastFeedback && (
          <div className="mt-4 flex justify-end">
            <button type="button" className="btn-primary" onClick={nextQuestion}>
              {qIndex + 1 >= questions.length ? 'Continuar a expresión oral' : 'Siguiente'}
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>
    );
  }

  if (step === 'speaking') {
    return (
      <div className="mx-auto min-h-screen w-full max-w-2xl px-4 py-8">
        <h1 className="mb-2 text-xl font-bold">Expresión oral (opcional)</h1>
        <p className="mb-4 text-sm text-slate-400">
          Graba una respuesta breve para medir tu expresión oral. Solo se evalúa si podemos analizar el audio
          real. Puedes omitir el micrófono y dejar la expresión oral pendiente.
        </p>
        <div className="card space-y-4">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
            <p className="text-base font-semibold">{speakingQuestion}</p>
            <button
              type="button"
              className="btn-secondary mt-2 px-3 py-1.5 text-xs"
              onClick={() => void playSpeakingQuestion()}
            >
              <Volume2 size={14} className={previewPlaying ? 'animate-pulse' : ''} /> Escuchar pregunta
            </button>
          </div>

          {speakingStatus === 'recording' && (
            <div className="flex items-center gap-3 rounded-xl bg-brand-500/10 px-3 py-3 text-sm text-brand-200">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-400" />
              Grabando… habla en inglés durante unos segundos.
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

          {speakingStatus === 'done' && speakingResult && (
            <div className="rounded-xl bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
              ¡Listo! Analizamos {Math.round(speakingResult.audioDurationMs)} ms de audio real.
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              onClick={() => void startSpeaking()}
              disabled={speakingStatus === 'recording'}
            >
              {speakingStatus === 'recording' ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Mic size={16} />
              )}
              {speakingStatus === 'done' ? 'Grabar de nuevo' : 'Grabar mi respuesta'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={skipSpeaking}
              disabled={speakingStatus === 'recording'}
            >
              <MicOff size={16} /> Omitir micrófono
            </button>
            {speakingStatus === 'done' && speakingResult && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => void finishDiagnostic(speakingResult)}
              >
                Ver mi resultado <ChevronRight size={16} />
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            Estado del micrófono:{' '}
            {micStatus === 'granted' ? 'concedido' : micStatus === 'denied' ? 'denegado' : 'no solicitado'}.
            Solo pedimos el micrófono al pulsar “Grabar”.
          </p>
        </div>
      </div>
    );
  }

  // Resultado
  const res = finalResult;
  return (
    <div className="mx-auto min-h-screen w-full max-w-2xl px-4 py-8">
      <div className="mb-6 text-center">
        <Sparkles className="mx-auto mb-2 text-brand-300" size={28} />
        <h1 className="text-2xl font-bold">Tu diagnóstico está listo</h1>
        <p className="text-sm text-slate-400">Este es tu punto de partida y tu plan para hoy.</p>
      </div>

      {res && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="card">
              <p className="text-xs uppercase tracking-wide text-slate-400">Comprensión</p>
              <p className="mt-1 text-2xl font-bold text-brand-200">{LEVEL_LABELS[res.comprehensionLevel]}</p>
              <p className="mt-1 text-xs text-slate-400">{LEVEL_DESCRIPTIONS_ES[res.comprehensionLevel]}</p>
            </div>
            <div className="card">
              <p className="text-xs uppercase tracking-wide text-slate-400">Expresión oral</p>
              <p className="mt-1 text-2xl font-bold text-emerald-200">
                {res.speakingLevel ? LEVEL_LABELS[res.speakingLevel] : 'Pendiente'}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {res.speakingLevel
                  ? LEVEL_DESCRIPTIONS_ES[res.speakingLevel]
                  : 'Sin audio real analizado. Puedes evaluarla más tarde con el tutor.'}
              </p>
            </div>
          </div>

          <div className="card">
            <p className="mb-2 text-sm font-semibold">¿En qué me baso?</p>
            <p className="whitespace-pre-line text-sm text-slate-300">{res.explanationEs}</p>
          </div>

          <div className="card grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <ScoreItem label="Escucha" value={res.scores.listening} />
            <ScoreItem label="Vocabulario" value={res.scores.vocabulary} />
            <ScoreItem label="Gramática" value={res.scores.grammar} />
            <ScoreItem
              label="Expresión oral"
              value={res.scores.speaking}
              pending={res.scores.speaking === null}
            />
          </div>

          <div className="card">
            <p className="text-sm font-semibold">Tu primer día</p>
            <p className="mt-1 text-sm text-slate-300">
              Ya generé tu plan semanal con nivel <strong>{res.comprehensionLevel}</strong> y {dailyMinutes}{' '}
              minutos al día. En Inicio verás qué te toca hoy.
            </p>
          </div>

          <button
            type="button"
            className="btn-primary w-full"
            disabled={saving}
            onClick={() => {
              if (res.speakingLevel === null && !profile?.speakingAssessed) {
                // Asegurar speaking pendiente si se omitió.
                void saveProfile({ speakingLevel: null, speakingAssessed: false }, { silent: true });
              }
              navigate('/', { replace: true });
            }}
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
            Ir a mi inicio
          </button>
        </div>
      )}
    </div>
  );
}

function ScoreItem({ label, value, pending }: { label: string; value: number | null; pending?: boolean }) {
  return (
    <div className="rounded-xl bg-white/5 px-3 py-2 text-center">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="mt-0.5 text-lg font-bold">{pending || value === null ? '—' : `${value}%`}</p>
      {pending && <p className="text-[10px] text-amber-300">pendiente</p>}
    </div>
  );
}
