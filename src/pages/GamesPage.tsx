import { ArrowLeft, CheckCircle2, Flame, Repeat2, Shuffle, Sparkles, Trophy, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ExerciseCard } from '../components/ExerciseCard';
import { TOPICS } from '../data/topics';
import { type SelectedExercise, selectExercises } from '../lib/adaptive';
import { CEFR_LEVELS } from '../lib/cefr';
import { useAppStore } from '../store/useAppStore';
import type { CefrLevel, GameType } from '../types';

type GameMode = 'trivia' | 'matching' | 'fill_blank' | 'adaptive';

const MODES: { id: GameMode; label: string; description: string; emoji: string }[] = [
  { id: 'trivia', label: 'Trivia', description: 'Preguntas de texto y escucha con opciones.', emoji: '🧠' },
  {
    id: 'matching',
    label: 'Emparejar',
    description: 'Une español e inglés con dos toques o arrastrando.',
    emoji: '🔗',
  },
  {
    id: 'fill_blank',
    label: 'Completar oraciones',
    description: 'Coloca las palabras que faltan en la frase.',
    emoji: '✏️',
  },
  {
    id: 'adaptive',
    label: 'Repaso adaptativo',
    description: 'Mezcla según tus errores y probabilidad de acierto.',
    emoji: '🎯',
  },
];

export function GamesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { profile, errors, recordAttempt, recordError, regeneratePlan, completeTask } = useAppStore();
  const taskId = searchParams.get('task');
  const reviewMode = searchParams.get('review') === '1';

  const [mode, setMode] = useState<GameMode | null>(reviewMode ? 'adaptive' : null);
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [levelFilter, setLevelFilter] = useState<CefrLevel>(profile?.comprehensionLevel ?? 'A2');
  const [queue, setQueue] = useState<SelectedExercise[]>([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<{ isCorrect: boolean; exerciseId: string }[]>([]);
  const [seed, setSeed] = useState(1);
  const [finished, setFinished] = useState(false);
  const [lastResult, setLastResult] = useState<{ isCorrect: boolean; explanation: string } | null>(null);
  const completedTaskRef = useRef(false);

  useEffect(() => {
    if (profile && !levelFilter) setLevelFilter(profile.comprehensionLevel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  function startGame(selectedMode: GameMode) {
    const gameType: GameType | 'mixed' = selectedMode === 'adaptive' ? 'mixed' : selectedMode;
    const topics = topicFilter === 'all' ? undefined : [topicFilter];
    const selected = selectExercises({
      level: levelFilter,
      topics,
      errors,
      count: selectedMode === 'trivia' ? 6 : 5,
      gameType,
      seed: seed + errors.length + selectedMode.length,
      now: new Date(),
    });
    setQueue(selected);
    setIndex(0);
    setAnswers([]);
    setFinished(false);
    setLastResult(null);
    setMode(selectedMode);
  }

  const current = queue[index];
  const total = queue.length;

  async function handleAnswer(result: {
    isCorrect: boolean;
    userAnswer: string;
    correctAnswer: string;
    timeMs: number;
    errorKey?: string;
  }) {
    if (!current) return;
    const exercise = current.exercise;
    setAnswers((prev) => [...prev, { isCorrect: result.isCorrect, exerciseId: exercise.id }]);
    setLastResult({ isCorrect: result.isCorrect, explanation: exercise.explanationEs });

    const errorKey =
      result.errorKey ?? exercise.errorKey ?? (result.isCorrect ? undefined : `game:${exercise.id}`);
    const clientEventId = crypto.randomUUID();

    await recordAttempt(
      {
        clientEventId,
        gameType: exercise.type,
        exerciseId: exercise.id,
        cefrLevel: exercise.level,
        topic: exercise.topic,
        prompt: exercise.type === 'trivia' ? exercise.question : exercise.id,
        userAnswer: result.userAnswer.slice(0, 300),
        correctAnswer: result.correctAnswer.slice(0, 300),
        isCorrect: result.isCorrect,
        timeMs: result.timeMs,
        errorKey: errorKey ?? null,
        skill: exercise.skill,
        occurredAt: new Date().toISOString(),
      },
      errorKey,
    );

    // Si falló y no existía el error, crearlo en user_errors.
    if (!result.isCorrect && errorKey && !errors.some((e) => e.errorKey === errorKey)) {
      await recordError({
        errorKey,
        wrong: result.userAnswer.slice(0, 80),
        right: result.correctAnswer.slice(0, 80),
        originalSentence: exercise.type === 'trivia' ? exercise.question : exercise.id,
        correctedSentence: result.correctAnswer.slice(0, 120),
        ruleEs: exercise.explanationEs,
        category: exercise.skill,
        domain: 'recognition',
        quality: 1,
      });
    }
  }

  function next() {
    setLastResult(null);
    if (index + 1 >= total) {
      setFinished(true);
      return;
    }
    setIndex(index + 1);
  }

  async function finishGame() {
    if (taskId && !completedTaskRef.current) {
      completedTaskRef.current = true;
      await completeTask(taskId);
    }
    await regeneratePlan();
    navigate('/');
  }

  const correctCount = answers.filter((a) => a.isCorrect).length;

  // ---------------------------------------------------------------- Setup
  if (!mode) {
    return (
      <div className="space-y-5 animate-fade-in">
        <div>
          <h1 className="text-2xl font-bold">Juegos</h1>
          <p className="mt-1 text-sm text-slate-400">
            Practica y refuerza lo que hablas. Funcionan sin conexión y sin IA.
          </p>
        </div>

        {reviewMode && errors.length === 0 && (
          <div className="card text-sm text-slate-400">
            Aún no tienes errores guardados. Empieza por Trivia o Completa oraciones.
          </div>
        )}

        <div className="card space-y-3">
          <div>
            <p className="mb-2 text-sm font-semibold">Nivel</p>
            <div className="flex flex-wrap gap-2">
              {CEFR_LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevelFilter(lvl)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    levelFilter === lvl
                      ? 'border-brand-400 bg-brand-500/25 text-brand-100'
                      : 'border-white/10 bg-white/5 text-slate-300'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold">Tema</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTopicFilter('all')}
                className={`rounded-full border px-3 py-1.5 text-xs transition ${
                  topicFilter === 'all'
                    ? 'border-brand-400 bg-brand-500/25 text-brand-100'
                    : 'border-white/10 bg-white/5 text-slate-300'
                }`}
              >
                Todos
              </button>
              {TOPICS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTopicFilter(t.id)}
                  className={`rounded-full border px-3 py-1.5 text-xs transition ${
                    topicFilter === t.id
                      ? 'border-brand-400 bg-brand-500/25 text-brand-100'
                      : 'border-white/10 bg-white/5 text-slate-300'
                  }`}
                >
                  {t.emoji} {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => startGame(m.id)}
              className="card flex items-start gap-3 text-left transition hover:bg-white/[0.07]"
            >
              <span className="text-2xl">{m.emoji}</span>
              <div>
                <p className="font-semibold">{m.label}</p>
                <p className="mt-0.5 text-xs text-slate-400">{m.description}</p>
                {m.id === 'adaptive' && (
                  <p className="mt-1 text-[11px] text-amber-300">
                    {errors.filter((e) => !e.recognition.mastered).length} error(es) pendientes de repasar
                  </p>
                )}
              </div>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary text-xs" onClick={() => setSeed((s) => s + 7)}>
            <Shuffle size={14} /> Variar ejercicios
          </button>
          <button type="button" className="btn-ghost text-xs" onClick={() => navigate('/')}>
            <ArrowLeft size={14} /> Volver
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- Finished
  if (finished) {
    const accuracy = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    return (
      <div className="mx-auto max-w-xl space-y-4 animate-fade-in">
        <div className="text-center">
          <Trophy className="mx-auto mb-2 text-amber-400" size={40} />
          <h1 className="text-2xl font-bold">¡Ronda terminada!</h1>
          <p className="mt-1 text-sm text-slate-400">
            Acertaste {correctCount} de {total} ({accuracy}%).
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="card text-center">
            <p className="text-[11px] text-slate-400">Aciertos</p>
            <p className="mt-1 text-2xl font-bold text-emerald-300">{correctCount}</p>
          </div>
          <div className="card text-center">
            <p className="text-[11px] text-slate-400">Fallos</p>
            <p className="mt-1 text-2xl font-bold text-red-300">{total - correctCount}</p>
          </div>
          <div className="card text-center">
            <p className="text-[11px] text-slate-400">Precisión</p>
            <p className="mt-1 text-2xl font-bold text-brand-200">{accuracy}%</p>
          </div>
        </div>

        {errors.filter((e) => !e.recognition.mastered).length > 0 && (
          <div className="card">
            <p className="text-sm font-semibold">Errores para repasar</p>
            <ul className="mt-2 space-y-1 text-sm text-slate-300">
              {errors
                .filter((e) => !e.recognition.mastered)
                .slice(0, 4)
                .map((e) => (
                  <li key={e.errorKey} className="rounded-lg bg-white/5 px-2.5 py-1.5">
                    <span className="text-red-300 line-through">{e.wrong}</span> →{' '}
                    <span className="text-emerald-300">{e.right}</span>
                  </li>
                ))}
            </ul>
            <p className="mt-2 text-xs text-slate-400">
              Después del juego, cuéntale al tutor algo usando la forma correcta (producción oral).
            </p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={() => void finishGame()}>
            <CheckCircle2 size={16} /> Guardar y volver a inicio
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setMode(null);
              setFinished(false);
            }}
          >
            <Repeat2 size={16} /> Otro juego
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- Playing
  if (!current) {
    return (
      <div className="card text-sm text-slate-400">
        No hay ejercicios disponibles para esta combinación. Prueba otro nivel o tema.
        <button type="button" className="btn-secondary mt-3" onClick={() => setMode(null)}>
          Volver
        </button>
      </div>
    );
  }

  const progress = total > 0 ? ((index + (lastResult ? 1 : 0)) / total) * 100 : 0;
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center justify-between">
        <button type="button" className="btn-ghost px-2 py-1.5 text-xs" onClick={() => setMode(null)}>
          <ArrowLeft size={14} /> Juegos
        </button>
        <div className="flex items-center gap-2">
          {current.reason === 'error_review' && (
            <span className="chip border-amber-400/30 bg-amber-400/10 text-amber-300">
              <Flame size={12} /> Repaso espaciado
            </span>
          )}
          <span className="chip">
            {index + 1} / {total}
          </span>
        </div>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${progress}%` }} />
      </div>

      <div className="card">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs uppercase tracking-wide text-slate-400">
            {current.exercise.type === 'trivia'
              ? `Trivia · ${current.exercise.mode === 'listening' ? 'escucha' : 'texto'}`
              : current.exercise.type === 'matching'
                ? 'Emparejar'
                : 'Completar oraciones'}
          </span>
          <span className="chip">Nivel {current.exercise.level}</span>
        </div>
        <ExerciseCard
          key={`${current.exercise.id}-${index}`}
          exercise={current.exercise}
          seed={seed + index}
          immediateFeedback
          onAnswer={(res) => void handleAnswer(res)}
        />
      </div>

      {lastResult && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
          <div className="flex items-center gap-2 text-sm">
            {lastResult.isCorrect ? (
              <span className="flex items-center gap-1 text-emerald-300">
                <CheckCircle2 size={16} /> ¡Correcto!
              </span>
            ) : (
              <span className="flex items-center gap-1 text-red-300">
                <XCircle size={16} /> Incorrecto
              </span>
            )}
          </div>
          <button type="button" className="btn-primary" onClick={next}>
            {index + 1 >= total ? 'Ver resultado' : 'Siguiente'}
          </button>
        </div>
      )}

      <p className="flex items-center gap-1 text-[11px] text-slate-500">
        <Sparkles size={12} /> Selección adaptativa local: prioriza errores vencidos y tu probabilidad de
        acierto.
      </p>
    </div>
  );
}
