import {
  AlertCircle,
  CheckCircle2,
  Gauge,
  Languages,
  Loader2,
  MessageSquareText,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Avatar3D } from '../components/Avatar3D';
import { TOPICS, topicLabel } from '../data/topics';
import { CEFR_LEVELS, LEVEL_DESCRIPTIONS_ES, LEVEL_LABELS, estimateSpeaking } from '../lib/cefr';
import { findCorrection, normalizeAnswer } from '../lib/corrections';
import {
  type TutorEngineState,
  createTutorState,
  getGreeting,
  getOpeningQuestion,
  processUserTurn,
  summaryOfSession,
} from '../lib/tutorEngine';
import { requestTutorTurn } from '../services/apiClient';
import { recordSpeakingSample } from '../services/audioCapture';
import { getSpeechEngineLabel, loadVoicePrefs, speechService } from '../services/speechService';
import { useAppStore } from '../store/useAppStore';
import type {
  CefrLevel,
  ConversationSession,
  ConversationTurn,
  Correction,
  TutorPhase,
  TutorTurnResult,
} from '../types';

type Screen = 'setup' | 'call' | 'summary';

export function TutorPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { profile, completeTask, saveSession, recordError, tutorConfigured, syncNow } = useAppStore();

  const [screen, setScreen] = useState<Screen>('setup');
  const [topic, setTopic] = useState('daily_life');
  const [customTopic, setCustomTopic] = useState('');
  const [levelMode, setLevelMode] = useState<'auto' | 'manual'>('auto');
  const [manualLevel, setManualLevel] = useState<CefrLevel>(profile?.comprehensionLevel ?? 'A1');

  const [engine, setEngine] = useState<TutorEngineState | null>(null);
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [currentPhase, setCurrentPhase] = useState<TutorPhase>('greeting');
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [mouthOpen, setMouthOpen] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [smile, setSmile] = useState(0.15);
  const [subtitle, setSubtitle] = useState<{ en: string; es?: string } | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [showSpanish, setShowSpanish] = useState(false);
  const [sessionStartedAt, setSessionStartedAt] = useState<string>('');
  const [sessionId, setSessionId] = useState<string>('');
  const [lastTurnSource, setLastTurnSource] = useState<'local' | 'cloud' | null>(null);
  const [savingSession, setSavingSession] = useState(false);

  const turnsRef = useRef<ConversationTurn[]>([]);
  const engineRef = useRef<TutorEngineState | null>(null);
  const boundaryIndexRef = useRef(0);
  const taskId = searchParams.get('task');
  const returningFromBackground = useRef(false);

  const voicePrefs = useMemo(() => loadVoicePrefs(), []);
  const speechCaps = useMemo(() => speechService.capabilities(), []);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);
  useEffect(() => {
    engineRef.current = engine;
  }, [engine]);

  // Interrupción: cancelar voz y boca al salir de la página, ocultar pestaña o tocar la pantalla.
  useEffect(() => {
    const stopAll = () => {
      speechService.stop();
      speechService.abort();
      setSpeaking(false);
      setListening(false);
      setMouthOpen(0);
    };
    const onVisibility = () => {
      if (document.hidden) {
        returningFromBackground.current = true;
        stopAll();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', stopAll);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', stopAll);
      stopAll();
    };
  }, []);

  // Limpieza al desmontar: si hay sesión en curso, guardarla como abandonada.
  useEffect(() => {
    return () => {
      const eng = engineRef.current;
      const allTurns = turnsRef.current;
      if (eng && allTurns.length > 0 && eng.phase !== 'finished') {
        const session: ConversationSession = {
          clientSessionId: sessionId || 'session',
          topic: eng.topic,
          topicLabel: eng.topicLabel,
          level: eng.level,
          levelMode,
          phase: eng.phase,
          status: 'abandoned',
          summary: summaryOfSession({
            topic: eng.topic,
            level: eng.level,
            turns: allTurns.length,
            corrections: allTurns.filter((t) => t.correction).length,
            userTurns: allTurns.filter((t) => t.role === 'user').map((t) => t.textEn),
          }),
          turns: allTurns,
          startedAt: sessionStartedAt,
          endedAt: new Date().toISOString(),
        };
        void saveSession(session);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function effectiveLevel(): CefrLevel {
    if (levelMode === 'manual') return manualLevel;
    return profile?.comprehensionLevel ?? 'A2';
  }

  function speakText(text: string, rate = voicePrefs.rate ?? 0.95, onDone?: () => void) {
    if (!speechCaps.synthesis) {
      setMouthOpen(0);
      onDone?.();
      return;
    }
    setSpeaking(true);
    boundaryIndexRef.current = 0;
    speechService
      .speak(text, {
        rate,
        voice: voicePrefs.voiceName,
        onBoundary: (charIndex) => {
          boundaryIndexRef.current = charIndex;
          setMouthOpen(0.45 + 0.4 * Math.abs(Math.sin(charIndex / 6)));
        },
        onEnd: () => {
          setSpeaking(false);
          setMouthOpen(0);
          onDone?.();
        },
        onError: () => {
          setSpeaking(false);
          setMouthOpen(0);
          onDone?.();
        },
      })
      .catch(() => {
        setSpeaking(false);
        setMouthOpen(0);
        onDone?.();
      });
  }

  function stopSpeaking() {
    speechService.stop();
    setSpeaking(false);
    setMouthOpen(0);
  }

  function addTurn(partial: Omit<ConversationTurn, 'id' | 'turnIndex' | 'createdAt'>) {
    const turn: ConversationTurn = {
      ...partial,
      id: crypto.randomUUID(),
      turnIndex: turnsRef.current.length,
      createdAt: new Date().toISOString(),
    };
    turnsRef.current = [...turnsRef.current, turn];
    setTurns(turnsRef.current);
    return turn;
  }

  async function startSession() {
    const label = topic === 'custom' ? customTopic.trim() || 'Tema libre' : topicLabel(topic);
    const topicId = topic === 'custom' ? 'daily_life' : topic;
    const level = effectiveLevel();
    const state = createTutorState({ level, topic: topicId, topicLabel: label, maxTurns: 6 });
    setEngine(state);
    engineRef.current = state;
    setSessionId(crypto.randomUUID());
    setSessionStartedAt(new Date().toISOString());
    setTurns([]);
    turnsRef.current = [];
    setScreen('call');
    setCurrentPhase('greeting');
    setLastTurnSource(null);
    setMicError(null);

    // Fase 1: saludo inicial fijo acorde al nivel.
    const greeting = getGreeting(level, label);
    addTurn({
      role: 'tutor',
      phase: 'greeting',
      textEn: greeting,
      translationEs: `Hola, soy Kora. Hoy hablamos de ${label.toLowerCase()}.`,
    });
    setSubtitle({ en: greeting, es: `Hola, soy Kora. Hoy hablamos de ${label.toLowerCase()}.` });

    speakText(greeting, voicePrefs.rate ?? 0.95, () => {
      // Fase 2: pregunta de apertura generada según nivel y tema.
      const opening = getOpeningQuestion(level, topicId, 0);
      const eng = engineRef.current;
      if (!eng) return;
      const next: TutorEngineState = {
        ...eng,
        phase: 'opening_question',
        askedQuestions: [...eng.askedQuestions, opening.en],
      };
      engineRef.current = next;
      setEngine(next);
      setCurrentPhase('opening_question');
      addTurn({ role: 'tutor', phase: 'opening_question', textEn: opening.en, translationEs: opening.es });
      setSubtitle({ en: opening.en, es: opening.es });
      speakText(opening.en, voicePrefs.rate ?? 0.95);
    });
  }

  async function sendUserMessage(rawText: string) {
    const text = rawText.trim();
    const eng = engineRef.current;
    if (!text || !eng || busy) return;
    if (eng.phase === 'finished' || eng.phase === 'closing') return;

    setInput('');
    setMicError(null);
    const correction = findCorrection(text);

    // Guardar turno del usuario.
    addTurn({
      role: 'user',
      phase: eng.phase,
      textEn: text,
      correction,
    });

    // Guardar error en user_errors (producción oral) si hay corrección.
    if (correction) {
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
      setSmile(0.6);
    }

    setBusy(true);
    setThinking(true);

    // Intentar tutor en la nube si está configurado; si falla, motor local.
    let output: TutorTurnResult | null = null;
    let nextState = eng;

    if (tutorConfigured) {
      const cloud = await requestTutorTurn(
        {
          message: text,
          history: turnsRef.current
            .filter((t) => t.role === 'user' || t.role === 'tutor')
            .slice(-8)
            .map((t) => ({ role: t.role === 'user' ? 'user' : 'assistant', content: t.textEn })),
          level: eng.level,
          topic: eng.topic,
          topicLabel: eng.topicLabel,
          phase: eng.phase,
          turnCount: eng.turnCount,
          maxTurns: eng.maxTurns,
        },
        null,
      );
      if (cloud) {
        output = cloud;
        setLastTurnSource('cloud');
        const nextTurnCount = eng.turnCount + 1;
        nextState = {
          ...eng,
          turnCount: nextTurnCount,
          phase: cloud.finished ? 'closing' : 'active',
          confusionStreak: cloud.confusionDetected ? eng.confusionStreak + 1 : 0,
        };
      }
    }

    if (!output) {
      // Motor local de 4 fases.
      const local = processUserTurn(eng, text);
      nextState = local.nextState;
      output = {
        replyEn: local.replyEn,
        translationEs: local.translationEs,
        correction: local.correction,
        phase: local.phase,
        finished: local.finished,
        confusionDetected: local.confusionDetected,
        source: 'local',
      };
      setLastTurnSource('local');
    }

    engineRef.current = nextState;
    setEngine(nextState);
    setCurrentPhase(output.phase);
    setSmile(output.confusionDetected ? 0.1 : output.finished ? 0.8 : 0.35);

    // Insertar la corrección en el texto de respuesta si el tutor no la integró.
    let replyText = output.replyEn;
    const finalCorrection = output.correction ?? correction;
    if (
      output.source === 'local' &&
      finalCorrection &&
      !normalizeAnswer(replyText).includes(normalizeAnswer(finalCorrection.right))
    ) {
      replyText = `Oh, you ${finalCorrection.right}! ${output.replyEn}`;
    }

    addTurn({
      role: 'tutor',
      phase: output.phase,
      textEn: replyText,
      translationEs: output.translationEs,
      correction: output.source === 'local' ? (finalCorrection ?? null) : (output.correction ?? null),
    });

    setSubtitle({ en: replyText, es: output.translationEs });
    setThinking(false);
    setBusy(false);

    speakText(replyText, voicePrefs.rate ?? 0.95, () => {
      if (output?.finished) {
        void finishSession(nextState, replyText);
      }
    });
  }

  async function finishSession(state: TutorEngineState, closingLine: string) {
    if (savingSession) return;
    setSavingSession(true);
    try {
      const allTurns = turnsRef.current;
      const userTurns = allTurns.filter((t) => t.role === 'user').map((t) => t.textEn);
      const correctionsCount = allTurns.filter((t) => t.correction).length;

      const session: ConversationSession = {
        clientSessionId: sessionId || crypto.randomUUID(),
        topic: state.topic,
        topicLabel: state.topicLabel,
        level: state.level,
        levelMode,
        phase: 'finished',
        status: 'completed',
        summary:
          summaryOfSession({
            topic: state.topic,
            level: state.level,
            turns: allTurns.length,
            corrections: correctionsCount,
            userTurns,
          }) + ` Cierre: "${closingLine.slice(0, 90)}"`,
        turns: allTurns,
        startedAt: sessionStartedAt,
        endedAt: new Date().toISOString(),
      };

      // Guardar transcripción y correcciones en la última respuesta como turno de sistema.
      addTurn({
        role: 'system',
        phase: 'finished',
        textEn: closingLine,
        translationEs: 'Sesión finalizada.',
      });
      session.turns = turnsRef.current;

      await saveSession(session);
      if (taskId) await completeTask(taskId);
      await syncNow();
    } finally {
      setSavingSession(false);
    }
    setScreen('summary');
  }

  async function handleMic() {
    if (listening) {
      speechService.abort();
      setListening(false);
      return;
    }
    setMicError(null);

    if (!speechCaps.recognition) {
      setMicError('Este navegador no soporta reconocimiento de voz. Escribe tu respuesta abajo.');
      return;
    }

    setListening(true);
    stopSpeaking();

    let transcript = '';
    let confidence: number | undefined;
    let audioDurationMs = 0;
    let rmsSamples: number[] = [];
    let error: string | undefined;

    // Grabamos audio real en paralelo si es posible para evaluar pronunciación solo con audio real.
    const listenPromise = speechService.listen({ lang: 'en-US', timeoutMs: 15000 });
    const audioPromise = recordSpeakingSample({ maxDurationMs: 9000, silenceMs: 1600, lang: 'en-US' }).catch(
      (e) => ({
        supported: false,
        error: e instanceof Error ? e.message : 'audio-failed',
        transcript: '',
        audioDurationMs: 0,
        rmsSamples: [],
      }),
    );

    try {
      const result = await listenPromise;
      transcript = result.transcript;
      confidence = result.confidence;
      error = result.error;
      const audio = await audioPromise;
      audioDurationMs = audio.audioDurationMs;
      rmsSamples = audio.rmsSamples;
    } catch {
      error = 'listen-failed';
    }

    setListening(false);

    if (error === 'not-allowed' || error === 'service-not-allowed') {
      setMicError(
        'Permiso de micrófono denegado. Puedes escribir tu respuesta o volver a permitirlo en el navegador.',
      );
      return;
    }
    if (error === 'no-speech' || !transcript.trim()) {
      setMicError('No se escuchó nada. Intenta de nuevo o escribe tu respuesta.');
      return;
    }

    // Evaluar pronunciación ÚNICAMENTE con audio real.
    if (audioDurationMs > 250 && rmsSamples.length > 0) {
      const corrections = findCorrection(transcript) ? 1 : 0;
      const estimate = estimateSpeaking({
        transcript,
        audioDurationMs,
        rmsSamples,
        confidence,
        grammarErrors: corrections,
        relevant: true,
      });
      if (estimate) {
        const lastTurn = [...turnsRef.current].reverse().find((t) => t.role === 'user');
        if (lastTurn) {
          const updated = { ...lastTurn, pronunciationScore: estimate.pronunciationScore ?? estimate.score };
          const idx = turnsRef.current.findIndex((t) => t.id === lastTurn.id);
          const copy = [...turnsRef.current];
          copy[idx] = updated;
          turnsRef.current = copy;
          setTurns(copy);
        }
      }
    }

    await sendUserMessage(transcript);
  }

  function repeatSlower() {
    if (!subtitle?.en) return;
    stopSpeaking();
    speakText(subtitle.en, 0.7);
  }

  async function explainInSpanish() {
    const eng = engineRef.current;
    const line = subtitle?.en ?? '';
    const correction = findCorrection(line);
    const explanation = correction
      ? `En español: la forma correcta es "${correction.right}". ${correction.ruleEs} Ejemplo: "${correction.corrected}".`
      : `En español: ${subtitle?.es || 'Kora te está animando a seguir la conversación.'} Si quieres, responde con una frase corta sobre "${eng?.topicLabel ?? 'el tema'}".`;
    setShowSpanish(true);
    setSubtitle({ en: line, es: explanation });
    // Guardar la explicación como turno de sistema.
    addTurn({
      role: 'system',
      phase: eng?.phase ?? 'active',
      textEn: explanation,
      translationEs: explanation,
    });
  }

  // ---------------------------------------------------------------- Render
  if (screen === 'setup') {
    return (
      <div className="space-y-5 animate-fade-in">
        <div>
          <h1 className="text-2xl font-bold">Tutor con voz y gestos</h1>
          <p className="mt-1 text-sm text-slate-400">
            Elige un tema y el nivel de la sesión. Tu nivel estimado se conserva aparte.
          </p>
        </div>

        <div className="card space-y-4">
          <div>
            <p className="mb-2 text-sm font-semibold">¿Sobre qué quieres hablar hoy?</p>
            <div className="grid grid-cols-2 gap-2">
              {TOPICS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTopic(t.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    topic === t.id
                      ? 'border-brand-400 bg-brand-500/20'
                      : 'border-white/10 bg-white/5 hover:bg-white/10'
                  }`}
                >
                  <span className="text-lg">{t.emoji}</span>
                  <p className="mt-1 text-sm font-semibold">{t.label}</p>
                  <p className="text-[11px] text-slate-400">{t.description}</p>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setTopic('custom')}
                className={`col-span-2 rounded-xl border p-3 text-left transition ${
                  topic === 'custom'
                    ? 'border-brand-400 bg-brand-500/20'
                    : 'border-white/10 bg-white/5 hover:bg-white/10'
                }`}
              >
                <p className="text-sm font-semibold">✍️ Escribir mi propio tema</p>
              </button>
            </div>
            {topic === 'custom' && (
              <input
                className="input mt-2"
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                placeholder="Ej.: videojuegos, cocina, entrevista técnica…"
              />
            )}
          </div>

          <div>
            <p className="mb-2 text-sm font-semibold">Nivel de la sesión</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setLevelMode('auto')}
                className={`flex-1 rounded-xl border px-3 py-2 text-sm transition ${
                  levelMode === 'auto' ? 'border-brand-400 bg-brand-500/20' : 'border-white/10 bg-white/5'
                }`}
              >
                Automático ({profile?.comprehensionLevel ?? 'A1'})
              </button>
              <button
                type="button"
                onClick={() => setLevelMode('manual')}
                className={`flex-1 rounded-xl border px-3 py-2 text-sm transition ${
                  levelMode === 'manual' ? 'border-brand-400 bg-brand-500/20' : 'border-white/10 bg-white/5'
                }`}
              >
                Manual
              </button>
            </div>
            {levelMode === 'manual' && (
              <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {CEFR_LEVELS.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setManualLevel(lvl)}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
                      manualLevel === lvl
                        ? 'border-brand-400 bg-brand-500/25 text-brand-100'
                        : 'border-white/10 bg-white/5 text-slate-300'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-slate-400">
              Nivel de sesión: <strong>{LEVEL_LABELS[effectiveLevel()]}</strong> ·{' '}
              {LEVEL_DESCRIPTIONS_ES[effectiveLevel()]}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Tu nivel estimado ({profile?.comprehensionLevel ?? 'A1'}) no cambia por elegir un nivel manual
              de sesión.
            </p>
          </div>

          <div className="rounded-xl bg-white/5 px-3 py-2 text-xs text-slate-400">
            <p className="flex items-center gap-2">
              <Volume2 size={14} /> Voz:{' '}
              {speechCaps.synthesis ? getSpeechEngineLabel() : 'síntesis no disponible (subtítulos activos)'}
            </p>
            <p className="mt-1 flex items-center gap-2">
              <Mic size={14} /> Micrófono:{' '}
              {speechCaps.recognition ? 'reconocimiento del navegador' : 'no soportado (usa texto)'}
            </p>
            {!tutorConfigured && (
              <p className="mt-1 flex items-center gap-2 text-amber-300">
                <AlertCircle size={14} /> Tutor IA en la nube sin configurar: práctica guiada local de 4
                fases.
              </p>
            )}
          </div>

          <button
            type="button"
            className="btn-primary w-full"
            disabled={topic === 'custom' && !customTopic.trim()}
            onClick={() => void startSession()}
          >
            <Sparkles size={16} /> Iniciar sesión con Kora
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'summary') {
    const userTurns = turns.filter((t) => t.role === 'user');
    const corrections = turns.filter((t) => t.role === 'tutor' && t.correction).map((t) => t.correction!);
    const pendingSpeaking = userTurns.filter(
      (t) => t.pronunciationScore === undefined || t.pronunciationScore === null,
    ).length;
    return (
      <div className="mx-auto max-w-2xl space-y-4 animate-fade-in">
        <div className="text-center">
          <CheckCircle2 className="mx-auto mb-2 text-emerald-400" size={36} />
          <h1 className="text-2xl font-bold">Sesión completada</h1>
          <p className="text-sm text-slate-400">Estas son tus correcciones para repasar.</p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <StatCard label="Turnos" value={String(userTurns.length)} />
          <StatCard label="Correcciones" value={String(corrections.length)} />
          <StatCard
            label="Pronunciación"
            value={pendingSpeaking === 0 && userTurns.length > 0 ? 'evaluada' : 'pendiente'}
          />
        </div>

        {corrections.length > 0 ? (
          <div className="card space-y-3">
            <p className="text-sm font-semibold">Errores guardados en user_errors</p>
            {corrections.map((c, idx) => (
              <div key={`${c.errorKey}-${idx}`} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <p className="text-base font-bold">
                  <span className="text-red-300 line-through">{c.wrong}</span>{' '}
                  <span className="text-slate-500">→</span>{' '}
                  <span className="text-emerald-300">{c.right}</span>
                </p>
                <p className="mt-1 text-xs text-slate-400">{c.ruleEs}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1.5 text-xs"
                    onClick={() => speakText(c.corrected, 0.85)}
                  >
                    <Volume2 size={13} /> Escuchar frase
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="card text-sm text-slate-400">
            No hubo correcciones importantes en esta sesión. ¡Buen trabajo!
          </div>
        )}

        <div className="card">
          <p className="text-sm font-semibold">Siguiente paso</p>
          <p className="mt-1 text-sm text-slate-400">
            Repasa estos errores en Juegos y luego intenta usarlos hablando otra vez.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => navigate('/juegos?review=1')}>
              Repasar en juegos
            </button>
            <button type="button" className="btn-secondary" onClick={() => setScreen('setup')}>
              Nueva sesión
            </button>
            <button type="button" className="btn-ghost" onClick={() => navigate('/')}>
              Ir a inicio
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Call screen
  const currentLevel = engine?.level ?? 'A1';
  const turnProgress = Math.min(1, (engine?.turnCount ?? 0) / (engine?.maxTurns ?? 6));
  const lastTutorTurn = [...turns].reverse().find((t) => t.role === 'tutor' && t.correction);
  const lastCorrection: Correction | null = lastTutorTurn?.correction ?? null;

  return (
    <div className="flex flex-col gap-3 animate-fade-in md:flex-row">
      {/* Avatar + subtítulos */}
      <div className="flex flex-col gap-3 md:w-1/2">
        <button
          type="button"
          className="card relative flex h-[240px] w-full items-center justify-center overflow-hidden p-2 sm:h-[300px]"
          onClick={(e) => {
            // Interrumpir voz y boca al tocar la zona del avatar.
            if (speaking) {
              e.stopPropagation();
              stopSpeaking();
            }
          }}
          aria-label="Avatar de Kora; toca para interrumpir la voz"
        >
          <Avatar3D
            speaking={speaking}
            listening={listening}
            mouthOpen={mouthOpen}
            thinking={thinking}
            smile={smile}
            className="h-full w-full"
          />
          <div className="absolute left-3 top-3 flex items-center gap-2">
            <span className="chip">{LEVEL_LABELS[currentLevel]}</span>
            <span className="chip">{engine?.topicLabel}</span>
          </div>
          {speaking && (
            <span className="absolute right-3 top-3 chip border-brand-400/40 text-brand-200">
              <Volume2 size={12} /> Hablando · toca para interrumpir
            </span>
          )}
        </button>

        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-brand-500 transition-all"
              style={{ width: `${turnProgress * 100}%` }}
            />
          </div>
          <span className="text-[11px] text-slate-400">
            {engine?.turnCount ?? 0}/{engine?.maxTurns ?? 6}
          </span>
        </div>

        {subtitle && (
          <div className="card space-y-2">
            <p className="text-sm font-medium text-slate-100">{subtitle.en}</p>
            {showSpanish && subtitle.es && (
              <p className="rounded-lg bg-amber-400/10 px-2.5 py-2 text-xs text-amber-100">{subtitle.es}</p>
            )}
            {lastCorrection && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-2">
                <span className="text-sm font-bold">
                  <span className="text-red-300 line-through">{lastCorrection.wrong}</span> →{' '}
                  <span className="text-emerald-300">{lastCorrection.right}</span>
                </span>
                <button
                  type="button"
                  className="btn-secondary px-2 py-1 text-[11px]"
                  onClick={() => speakText(lastCorrection.corrected, 0.85)}
                >
                  <Volume2 size={12} /> Escuchar frase
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Controles */}
      <div className="flex flex-col gap-3 md:w-1/2">
        <div className="card flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-2 text-xs"
            onClick={repeatSlower}
            disabled={!subtitle}
          >
            <Gauge size={14} /> Repetir más despacio
          </button>
          <button
            type="button"
            className="btn-secondary px-3 py-2 text-xs"
            onClick={() => void explainInSpanish()}
          >
            <Languages size={14} /> Explícamelo en español
          </button>
          {speaking && (
            <button type="button" className="btn-secondary px-3 py-2 text-xs" onClick={stopSpeaking}>
              <Square size={14} /> Detener voz
            </button>
          )}
          <button type="button" className="btn-ghost px-3 py-2 text-xs" onClick={() => navigate('/')}>
            <MessageSquareText size={14} /> Salir
          </button>
        </div>

        {micError && (
          <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
            {micError}
          </div>
        )}

        {currentPhase === 'closing' || engine?.phase === 'finished' ? (
          <div className="card text-sm">
            <p className="font-semibold">Cierre de sesión</p>
            <p className="mt-1 text-slate-400">
              {engine?.phase === 'finished' ? 'Sesión finalizada.' : 'Kora está cerrando la conversación…'}
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={`btn ${listening ? 'bg-red-500 text-white' : 'btn-secondary'}`}
                onClick={() => void handleMic()}
                disabled={busy && !listening}
                aria-label={listening ? 'Detener micrófono' : 'Hablar por micrófono'}
              >
                {listening ? <MicOff size={18} /> : <Mic size={18} />}
                {listening ? 'Escuchando…' : 'Hablar'}
              </button>
              <input
                className="input flex-1"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void sendUserMessage(input);
                }}
                placeholder="O escribe tu respuesta en inglés…"
                disabled={busy || listening}
              />
              <button
                type="button"
                className="btn-primary px-3"
                onClick={() => void sendUserMessage(input)}
                disabled={!input.trim() || busy || listening}
                aria-label="Enviar respuesta"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              {listening
                ? 'Escuchando tu voz… pulsa de nuevo para detener.'
                : 'Pulsa Hablar (solo entonces se pide el micrófono) o escribe tu respuesta.'}
              {lastTurnSource === 'local' && !tutorConfigured
                ? ' · Práctica guiada local (sin IA de pago).'
                : ''}
            </p>
          </>
        )}

        <div className="card max-h-[240px] overflow-y-auto space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Conversación</p>
          {turns
            .filter((t) => t.role !== 'system')
            .slice()
            .reverse()
            .map((turn) => (
              <div
                key={turn.id}
                className={`rounded-xl px-3 py-2 text-sm ${
                  turn.role === 'user'
                    ? 'ml-6 bg-brand-500/15 text-brand-50'
                    : 'mr-6 bg-white/5 text-slate-200'
                }`}
              >
                <p>{turn.textEn}</p>
                {turn.correction && (
                  <p className="mt-1 text-xs text-emerald-300">
                    {turn.correction.wrong} → {turn.correction.right}
                  </p>
                )}
                {turn.pronunciationScore !== undefined && turn.pronunciationScore !== null && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    Pronunciación (audio real): {Math.round(turn.pronunciationScore)}%
                  </p>
                )}
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="card text-center">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-bold">{value}</p>
    </div>
  );
}
