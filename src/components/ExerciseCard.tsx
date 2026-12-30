import { Check, GripVertical, Lightbulb, RotateCcw, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  checkFillBlank,
  checkMatching,
  checkTrivia,
  correctAnswerText,
  shuffledMatching,
  shuffledWords,
} from '../lib/adaptive';
import { speechService } from '../services/speechService';
import type { Exercise, FillBlankExercise, MatchingExercise, TriviaExercise } from '../types';

interface Props {
  exercise: Exercise;
  onAnswer?: (result: {
    isCorrect: boolean;
    userAnswer: string;
    correctAnswer: string;
    timeMs: number;
    errorKey?: string;
  }) => void;
  /** En modo práctica muestra retroalimentación inmediata; en test se difiere. */
  immediateFeedback?: boolean;
  /** Bloquea editable tras comprobar (para test o cuando ya se respondió). */
  locked?: boolean;
  seed?: number;
  compact?: boolean;
}

export function ExerciseCard({
  exercise,
  onAnswer,
  immediateFeedback = true,
  locked = false,
  seed = 1,
  compact = false,
}: Props) {
  const [answered, setAnswered] = useState(false);
  const startRef = useRef(Date.now());

  useEffect(() => {
    setAnswered(false);
    startRef.current = Date.now();
  }, [exercise.id]);

  if (exercise.type === 'trivia') {
    return (
      <TriviaView
        exercise={exercise}
        onAnswer={onAnswer}
        immediateFeedback={immediateFeedback}
        locked={locked || answered}
        seed={seed}
        answered={answered}
        onAnswered={(a) => {
          setAnswered(true);
          return a;
        }}
        startRef={startRef}
        compact={compact}
      />
    );
  }
  if (exercise.type === 'matching') {
    return (
      <MatchingView
        exercise={exercise}
        onAnswer={onAnswer}
        immediateFeedback={immediateFeedback}
        locked={locked || answered}
        seed={seed}
        answered={answered}
        onAnswered={() => setAnswered(true)}
        startRef={startRef}
        compact={compact}
      />
    );
  }
  return (
    <FillBlankView
      exercise={exercise}
      onAnswer={onAnswer}
      immediateFeedback={immediateFeedback}
      locked={locked || answered}
      seed={seed}
      answered={answered}
      onAnswered={() => setAnswered(true)}
      startRef={startRef}
      compact={compact}
    />
  );
}

// ------------------------------------------------------------------ Trivia

interface ViewProps<T extends Exercise> {
  exercise: T;
  onAnswer?: Props['onAnswer'];
  immediateFeedback: boolean;
  locked: boolean;
  seed: number;
  answered: boolean;
  onAnswered: (result: {
    isCorrect: boolean;
    userAnswer: string;
    correctAnswer: string;
    timeMs: number;
    errorKey?: string;
  }) => void;
  startRef: React.MutableRefObject<number>;
  compact: boolean;
}

function TriviaView({
  exercise,
  onAnswer,
  immediateFeedback,
  locked,
  seed,
  answered,
  onAnswered,
  startRef,
  compact,
}: ViewProps<TriviaExercise>) {
  const [selected, setSelected] = useState<number | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const isListening = exercise.mode === 'listening';

  // Mostrar opciones en orden estable barajado.
  const order = useMemo(() => {
    const arr = exercise.options.map((_, i) => i);
    return arr.sort((a, b) => ((a * 7 + seed * 13) % 11) - ((b * 7 + seed * 13) % 11));
  }, [exercise.id, seed]);

  async function playAudio() {
    if (!isListening || !exercise.audioText) return;
    setSpeaking(true);
    try {
      await speechService.speak(exercise.audioText, {
        rate: 0.9,
        onEnd: () => setSpeaking(false),
        onError: () => setSpeaking(false),
      });
    } catch {
      setSpeaking(false);
    }
  }

  // Reproducir audio automáticamente en preguntas de escucha cuando se muestra.
  useEffect(() => {
    setSelected(null);
  }, [exercise.id]);

  function choose(index: number) {
    if (locked || answered) return;
    setSelected(index);
    const isCorrect = checkTrivia(exercise, index);
    const result = {
      isCorrect,
      userAnswer: exercise.options[index],
      correctAnswer: exercise.options[exercise.correctIndex],
      timeMs: Date.now() - startRef.current,
      errorKey: exercise.errorKey,
    };
    if (immediateFeedback) {
      onAnswered(result);
      onAnswer?.(result);
    } else {
      onAnswer?.(result);
    }
  }

  const showResult = immediateFeedback && answered && selected !== null;
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-base font-semibold leading-snug">{exercise.question}</p>
        {isListening && (
          <button
            type="button"
            onClick={() => void playAudio()}
            className={`btn-secondary shrink-0 px-3 py-2 ${speaking ? 'animate-pulse-soft' : ''}`}
            aria-label="Escuchar audio"
          >
            <Volume2 size={18} />
          </button>
        )}
      </div>

      {isListening && (
        <p className="text-xs text-slate-400">
          Pulsa el botón de altavoz para escuchar (necesita voz del navegador).
        </p>
      )}

      <div className="grid gap-2">
        {order.map((optIdx) => {
          const isCorrect = optIdx === exercise.correctIndex;
          const isSelected = selected === optIdx;
          let style = 'border-white/10 bg-white/5 hover:bg-white/10';
          if (showResult) {
            if (isCorrect) style = 'border-emerald-400/50 bg-emerald-400/15 text-emerald-100';
            else if (isSelected) style = 'border-red-400/50 bg-red-400/15 text-red-100';
          } else if (isSelected && !immediateFeedback) {
            style = 'border-brand-400/60 bg-brand-500/20';
          }
          return (
            <button
              key={optIdx}
              type="button"
              disabled={locked || answered}
              onClick={() => choose(optIdx)}
              className={`flex items-center gap-2 rounded-xl border px-3.5 py-3 text-left text-sm transition active:scale-[0.99] disabled:cursor-default ${style}`}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[10px] opacity-70">
                {String.fromCharCode(65 + optIdx)}
              </span>
              <span className="flex-1">{exercise.options[optIdx]}</span>
              {showResult && isCorrect && <Check size={16} className="text-emerald-400" />}
              {showResult && isSelected && !isCorrect && <X size={16} className="text-red-400" />}
            </button>
          );
        })}
      </div>

      {showResult && !compact && (
        <div
          className={`rounded-xl px-3 py-2 text-xs ${selected === exercise.correctIndex ? 'bg-emerald-500/10 text-emerald-200' : 'bg-white/5 text-slate-300'}`}
        >
          <p className="font-semibold">
            {selected === exercise.correctIndex
              ? '¡Correcto!'
              : `Respuesta correcta: ${exercise.options[exercise.correctIndex]}`}
          </p>
          <p className="mt-1 text-slate-400">{exercise.explanationEs}</p>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Matching

function MatchingView({
  exercise,
  onAnswer,
  immediateFeedback,
  locked,
  seed,
  answered,
  onAnswered,
  startRef,
  compact,
}: ViewProps<MatchingExercise>) {
  const columns = useMemo(() => shuffledMatching(exercise, seed), [exercise.id, seed]);
  const [matches, setMatches] = useState<Record<string, string>>({});
  const [selectedLeft, setSelectedLeft] = useState<string | null>(null);
  const [selectedRight, setSelectedRight] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [result, setResult] = useState<boolean | null>(null);
  const dragSourceRef = useRef<string | null>(null);
  // Evita que un gesto de arrastre se interprete como tap (dos toques).
  const lastTouchTimeRef = useRef(0);

  useEffect(() => {
    setMatches({});
    setSelectedLeft(null);
    setSelectedRight(null);
    setResult(null);
  }, [exercise.id]);

  // Si todos los pares están emparejados, evaluar automáticamente.
  useEffect(() => {
    if (Object.keys(matches).length === exercise.pairs.length && result === null && !locked) {
      finish(matches);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matches]);

  function assign(leftId: string, rightId: string) {
    if (locked) return;
    setMatches((prev) => {
      const next = { ...prev };
      // Un side derecho solo puede estar con un lado izquierdo.
      for (const [k, v] of Object.entries(next)) {
        if (v === rightId && k !== leftId) delete next[k];
      }
      // Quitar el emparejamiento previo del lado izquierdo.
      next[leftId] = rightId;
      return next;
    });
    setSelectedLeft(null);
    setSelectedRight(null);
  }

  function finish(finalMatches: Record<string, string>) {
    const isCorrect = checkMatching(exercise, finalMatches);
    setResult(isCorrect);
    const userAnswer = exercise.pairs.map((p) => `${p.es}=${rightText(finalMatches[p.id])}`).join(' · ');
    const res = {
      isCorrect,
      userAnswer,
      correctAnswer: correctAnswerText(exercise),
      timeMs: Date.now() - startRef.current,
      errorKey: exercise.errorKey,
    };
    if (immediateFeedback) {
      onAnswered(res);
      onAnswer?.(res);
    } else {
      onAnswer?.(res);
    }
  }

  function rightText(rightId: string | undefined): string {
    if (!rightId) return '—';
    return columns.right.find((r) => r.id === rightId)?.text ?? '—';
  }

  function handleLeftTap(id: string) {
    if (locked || Date.now() - lastTouchTimeRef.current < 350) return;
    if (selectedRight) {
      assign(id, selectedRight);
    } else {
      setSelectedLeft((prev) => (prev === id ? null : id));
    }
  }

  function handleRightTap(id: string) {
    if (locked || Date.now() - lastTouchTimeRef.current < 350) return;
    if (selectedLeft) {
      assign(selectedLeft, id);
    } else {
      setSelectedRight((prev) => (prev === id ? null : id));
    }
  }

  // Arrastre con HTML5 (ratón) y con Pointer Events (táctil), sin bloquear el scroll.
  function onPointerDownLeft(e: React.PointerEvent, id: string) {
    if (locked) return;
    if (e.pointerType === 'mouse') return; // el ratón usa HTML5 drag
    dragSourceRef.current = id;
    setDraggingId(id);
  }

  function onPointerUp(e: React.PointerEvent) {
    if (!dragSourceRef.current) return;
    const id = dragSourceRef.current;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const target = el?.closest('[data-right-id]') as HTMLElement | null;
    if (target?.dataset.rightId) {
      assign(id, target.dataset.rightId);
      lastTouchTimeRef.current = Date.now();
    }
    dragSourceRef.current = null;
    setDraggingId(null);
    setSelectedLeft(null);
  }

  function onDragStart(e: React.DragEvent, id: string) {
    if (locked) return;
    setDraggingId(id);
    dragSourceRef.current = id;
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  }

  function onDrop(e: React.DragEvent, rightId: string) {
    e.preventDefault();
    const leftId = e.dataTransfer.getData('text/plain') || dragSourceRef.current;
    if (leftId) assign(leftId, rightId);
    dragSourceRef.current = null;
    setDraggingId(null);
  }

  const rightMatched = new Set(Object.values(matches));
  const settled = result !== null;
  return (
    <div className="space-y-3 no-select" onPointerUp={(e) => onPointerUp(e)}>
      <p className="text-sm text-slate-300">
        Une cada palabra en español con su pareja en inglés.{' '}
        <span className="text-slate-500">Toca una y luego la otra, o arrastra.</span>
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          {columns.left.map((item) => {
            const matched = Boolean(matches[item.id]);
            const active = selectedLeft === item.id || draggingId === item.id;
            const correct = settled && matches[item.id] === item.id;
            const wrong = settled && matches[item.id] && matches[item.id] !== item.id;
            return (
              <button
                key={item.id}
                type="button"
                draggable={!locked}
                onDragStart={(e) => onDragStart(e, item.id)}
                onPointerDown={(e) => onPointerDownLeft(e, item.id)}
                onClick={() => handleLeftTap(item.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                  correct
                    ? 'border-emerald-400/50 bg-emerald-400/15'
                    : wrong
                      ? 'border-red-400/50 bg-red-400/15'
                      : active
                        ? 'border-brand-400 bg-brand-500/25'
                        : matched
                          ? 'border-white/15 bg-white/10'
                          : 'border-white/10 bg-white/5 hover:bg-white/10'
                }`}
              >
                <span>{item.text}</span>
                {!locked && <GripVertical size={14} className="shrink-0 text-slate-600" />}
              </button>
            );
          })}
        </div>
        <div className="space-y-2">
          {columns.right.map((item) => {
            const used = rightMatched.has(item.id);
            const active = selectedRight === item.id;
            const correct = settled && matches[item.id] === item.id;
            const wrong = settled && used && matches[item.id] !== item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-right-id={item.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => onDrop(e, item.id)}
                onClick={() => handleRightTap(item.id)}
                className={`block w-full rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                  correct
                    ? 'border-emerald-400/50 bg-emerald-400/15'
                    : wrong
                      ? 'border-red-400/50 bg-red-400/15'
                      : active
                        ? 'border-brand-400 bg-brand-500/25'
                        : used
                          ? 'border-white/15 bg-white/10'
                          : 'border-white/10 bg-white/5 hover:bg-white/10'
                }`}
              >
                {item.text}
              </button>
            );
          })}
        </div>
      </div>

      {settled && !compact && (
        <div
          className={`rounded-xl px-3 py-2 text-xs ${result ? 'bg-emerald-500/10 text-emerald-200' : 'bg-white/5 text-slate-300'}`}
        >
          <p className="font-semibold">{result ? '¡Pares correctos!' : 'Revisa las parejas en rojo.'}</p>
          <p className="mt-1 text-slate-400">{exercise.explanationEs}</p>
          {!result && immediateFeedback && !answered && (
            <button
              type="button"
              className="btn-secondary mt-2 px-3 py-1.5 text-xs"
              onClick={() => {
                setMatches({});
                setResult(null);
              }}
            >
              <RotateCcw size={14} /> Intentar de nuevo
            </button>
          )}
        </div>
      )}

      {!immediateFeedback && !settled && Object.keys(matches).length < exercise.pairs.length && (
        <p className="text-xs text-slate-500">Empareja todas las palabras para continuar.</p>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Fill blank

function FillBlankView({
  exercise,
  onAnswer,
  immediateFeedback,
  locked,
  seed,
  answered,
  onAnswered,
  startRef,
  compact,
}: ViewProps<FillBlankExercise>) {
  const words = useMemo(() => shuffledWords(exercise, seed), [exercise.id, seed]);
  const [placed, setPlaced] = useState<(string | null)[]>(() => exercise.blanks.map(() => null));
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [usedWords, setUsedWords] = useState<Record<string, number>>({});
  const [result, setResult] = useState<boolean | null>(null);

  useEffect(() => {
    setPlaced(exercise.blanks.map(() => null));
    setSelectedSlot(null);
    setUsedWords({});
    setResult(null);
  }, [exercise.id]);

  function placeWord(word: string, wordIndex: number) {
    if (locked) return;
    const targetSlot = selectedSlot ?? placed.findIndex((p) => p === null);
    if (targetSlot === -1) return;
    const nextPlaced = [...placed];
    const previousWord = nextPlaced[targetSlot];
    nextPlaced[targetSlot] = word;
    setPlaced(nextPlaced);
    const nextUsed = { ...usedWords };
    // Liberar el conteo de la palabra anterior del slot.
    const key = `${word}`;
    nextUsed[key] = (nextUsed[key] ?? 0) + 1;
    if (previousWord) {
      const prevKey = `${previousWord}`;
      nextUsed[prevKey] = Math.max(0, (nextUsed[prevKey] ?? 1) - 1);
    }
    void wordIndex;
    setUsedWords(nextUsed);
    setSelectedSlot(null);
  }

  function removeFromSlot(slotIndex: number) {
    if (locked) return;
    const word = placed[slotIndex];
    if (!word) return;
    const nextPlaced = [...placed];
    nextPlaced[slotIndex] = null;
    setPlaced(nextPlaced);
    setUsedWords((prev) => ({ ...prev, [word]: Math.max(0, (prev[word] ?? 1) - 1) }));
  }

  const allPlaced = placed.every((p) => p !== null);

  function check() {
    if (locked || !allPlaced) return;
    const answers = placed.map((p) => p ?? '');
    const isCorrect = checkFillBlank(exercise, answers);
    setResult(isCorrect);
    const res = {
      isCorrect,
      userAnswer: answers.join(' '),
      correctAnswer: exercise.blanks.map((b) => b.answers[0]).join(' '),
      timeMs: Date.now() - startRef.current,
      errorKey: exercise.errorKey,
    };
    if (immediateFeedback) {
      onAnswered(res);
      onAnswer?.(res);
    } else {
      onAnswer?.(res);
    }
  }

  const showResult = immediateFeedback && result !== null;
  return (
    <div className="space-y-4 no-select">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3.5 text-base leading-relaxed">
        {exercise.sentenceParts.map((part, idx) => (
          <span key={idx} className="flex items-center gap-1.5">
            {part && <span>{part}</span>}
            {idx < exercise.blanks.length && (
              <button
                type="button"
                onClick={() => {
                  if (selectedSlot === idx) removeFromSlot(idx);
                  else setSelectedSlot(idx);
                }}
                className={`inline-flex min-w-[76px] items-center justify-center rounded-lg border px-2 py-1 text-sm font-semibold transition ${
                  placed[idx]
                    ? showResult
                      ? result
                        ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-100'
                        : 'border-red-400/60 bg-red-400/15 text-red-100'
                      : selectedSlot === idx
                        ? 'border-brand-400 bg-brand-500/25'
                        : 'border-white/25 bg-white/10'
                    : selectedSlot === idx
                      ? 'border-brand-400 border-dashed bg-brand-500/15'
                      : 'border-white/20 border-dashed'
                }`}
              >
                {placed[idx] ?? '____'}
              </button>
            )}
          </span>
        ))}
      </div>

      {exercise.blanks[0]?.hintEs && !showResult && (
        <p className="flex items-center gap-1 text-xs text-slate-400">
          <Lightbulb size={13} /> {exercise.blanks[0].hintEs}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {words.map((word, index) => {
          const usedCount = usedWords[word] ?? 0;
          const totalCount = exercise.words.filter((w) => w === word).length;
          const exhausted = usedCount >= totalCount;
          return (
            <button
              key={`${word}-${index}`}
              type="button"
              disabled={locked || exhausted}
              onClick={() => placeWord(word, index)}
              className={`rounded-xl border px-3.5 py-2 text-sm font-medium transition active:scale-95 ${
                exhausted
                  ? 'border-white/5 bg-white/5 text-slate-600'
                  : 'border-white/15 bg-white/10 text-slate-100 hover:bg-white/15'
              }`}
            >
              {word}
            </button>
          );
        })}
      </div>

      {!locked && !answered && immediateFeedback && (
        <div className="flex items-center gap-2">
          <button type="button" className="btn-primary" disabled={!allPlaced} onClick={check}>
            <Check size={16} /> Comprobar
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setPlaced(exercise.blanks.map(() => null));
              setUsedWords({});
              setSelectedSlot(null);
              setResult(null);
            }}
          >
            <RotateCcw size={15} /> Limpiar
          </button>
        </div>
      )}

      {!immediateFeedback && !answered && (
        <button type="button" className="btn-primary" disabled={!allPlaced} onClick={check}>
          <Check size={16} /> Confirmar respuesta
        </button>
      )}

      {showResult && !compact && (
        <div
          className={`rounded-xl px-3 py-2 text-xs ${result ? 'bg-emerald-500/10 text-emerald-200' : 'bg-white/5 text-slate-300'}`}
        >
          <p className="font-semibold">
            {result
              ? '¡Frase correcta!'
              : `Respuesta correcta: ${exercise.blanks.map((b) => b.answers[0]).join(', ')}`}
          </p>
          <p className="mt-1 text-slate-400">{exercise.explanationEs}</p>
        </div>
      )}
    </div>
  );
}
