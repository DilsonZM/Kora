import { AlertTriangle, Check, Cloud, HardDrive, LogOut, Mic, RefreshCw, Save, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { SyncBadge } from '../components/Layout';
import { INTEREST_OPTIONS } from '../data/topics';
import { CEFR_LEVELS, LEVEL_LABELS } from '../lib/cefr';
import { getSpeechEngineLabel, saveVoicePrefs, speechService } from '../services/speechService';
import { requestMicPermission } from '../services/speechService';
import { getMissingSupabaseVars, isSupabaseConfigured } from '../services/supabase';
import { useAppStore } from '../store/useAppStore';

export function ProfilePage() {
  const {
    user,
    profile,
    saveProfile,
    signOut,
    syncNow,
    pendingCount,
    syncStatus,
    missingCloudVars,
    missingTutorVars,
    tutorConfigured,
    lastSyncError,
    micStatus,
    requestMic,
  } = useAppStore();

  const [name, setName] = useState(profile?.displayName ?? '');
  const [goal, setGoal] = useState(profile?.learningGoal ?? '');
  const [interests, setInterests] = useState<string[]>(profile?.interests ?? []);
  const [minutes, setMinutes] = useState(profile?.dailyMinutes ?? 15);
  const [voiceName, setVoiceName] = useState(profile?.preferences?.voiceName ?? '');
  const [rate, setRate] = useState(profile?.preferences?.speechRate ?? 0.95);
  const [saved, setSaved] = useState(false);
  const [speakingSample, setSpeakingSample] = useState(false);

  const voices = useMemo(() => speechService.getVoices(), []);
  const missingVars = missingCloudVars.length > 0 ? missingCloudVars : getMissingSupabaseVars();

  useEffect(() => {
    if (profile) {
      setName(profile.displayName);
      setGoal(profile.learningGoal);
      setInterests(profile.interests);
      setMinutes(profile.dailyMinutes);
      setVoiceName(profile.preferences?.voiceName ?? '');
      setRate(profile.preferences?.speechRate ?? 0.95);
    }
  }, [profile]);

  async function save() {
    await saveProfile({
      displayName: name.trim() || 'Estudiante',
      learningGoal: goal.trim(),
      interests,
      dailyMinutes: minutes,
      preferences: { ...(profile?.preferences ?? {}), voiceName: voiceName || undefined, speechRate: rate },
    });
    saveVoicePrefs({ voiceName: voiceName || undefined, rate });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  async function testVoice() {
    setSpeakingSample(true);
    try {
      await speechService.speak('Hello! This is how I sound.', {
        rate,
        voice: voiceName || undefined,
        onEnd: () => setSpeakingSample(false),
        onError: () => setSpeakingSample(false),
      });
    } catch {
      setSpeakingSample(false);
    }
  }

  function toggleInterest(id: string) {
    setInterests((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  }

  const syncDescription =
    syncStatus === 'online'
      ? 'En línea: tu avance está sincronizado con Supabase.'
      : syncStatus === 'pending'
        ? `Pendiente de sincronizar: ${pendingCount} elemento(s) en cola.`
        : 'Modo local: el avance se guarda en este dispositivo (IndexedDB).';

  return (
    <div className="space-y-5 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">Perfil</h1>
        <p className="mt-1 text-sm text-slate-400">
          Cuenta: {user?.email} · {user?.isLocal ? 'cuenta local' : 'cuenta Supabase'}
        </p>
      </div>

      <section className="card space-y-4">
        <h2 className="text-base font-bold">Datos de aprendizaje</h2>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-400">Nombre</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-400">Meta de aprendizaje</span>
          <input
            className="input"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Ej.: mejorar mi inglés para entrevistas"
          />
        </label>

        <div>
          <p className="mb-2 text-xs font-medium text-slate-400">Temas de interés</p>
          <div className="flex flex-wrap gap-2">
            {INTEREST_OPTIONS.map((opt) => {
              const active = interests.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleInterest(opt.id)}
                  className={`rounded-full border px-3 py-1.5 text-xs transition ${
                    active
                      ? 'border-brand-400 bg-brand-500/25 text-brand-100'
                      : 'border-white/10 bg-white/5 text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-slate-400">
            Minutos diarios disponibles: {minutes} min
          </p>
          <input
            type="range"
            min={5}
            max={60}
            step={5}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            className="w-full accent-brand-500"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-400">Voz del tutor</span>
            <select className="input" value={voiceName} onChange={(e) => setVoiceName(e.target.value)}>
              <option value="">Automática (recomendada)</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-400">
              Velocidad de voz: {rate.toFixed(2)}x
            </span>
            <input
              type="range"
              min={0.6}
              max={1.3}
              step={0.05}
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
              className="w-full accent-brand-500"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary px-3 py-2 text-xs" onClick={() => void testVoice()}>
            <Volume2 size={14} className={speakingSample ? 'animate-pulse' : ''} /> Probar voz
          </button>
          <span className="chip text-[11px]">Motor actual: {getSpeechEngineLabel()}</span>
        </div>

        <button type="button" className="btn-primary w-full" onClick={() => void save()}>
          {saved ? <Check size={16} /> : <Save size={16} />} {saved ? 'Guardado' : 'Guardar cambios'}
        </button>
      </section>

      <section className="card space-y-3">
        <h2 className="text-base font-bold">Niveles y diagnóstico</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-white/5 p-3">
            <p className="text-xs text-slate-400">Comprensión</p>
            <p className="font-bold text-brand-200">{LEVEL_LABELS[profile?.comprehensionLevel ?? 'A1']}</p>
          </div>
          <div className="rounded-xl bg-white/5 p-3">
            <p className="text-xs text-slate-400">Expresión oral</p>
            <p className="font-bold text-emerald-200">
              {profile?.speakingLevel ? LEVEL_LABELS[profile.speakingLevel] : 'Pendiente'}
            </p>
          </div>
        </div>
        {profile?.speakingLevel && !profile.speakingAssessed && (
          <p className="text-xs text-amber-300">La expresión oral aún no se ha evaluado con audio real.</p>
        )}
        <p className="text-xs text-slate-400">
          Diagnóstico completado: {profile?.diagnosticCompleted ? 'sí' : 'no'}. Puedes repetir tu diagnóstico
          o hacer un test cuando quieras.
        </p>
      </section>

      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 text-base font-bold">
          {isSupabaseConfigured ? (
            <Cloud size={18} className="text-brand-300" />
          ) : (
            <HardDrive size={18} className="text-amber-300" />
          )}
          Estado de sincronización
        </h2>
        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-300">{syncDescription}</p>
          <SyncBadge />
        </div>
        {lastSyncError && (
          <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{lastSyncError}</p>
        )}
        {!isSupabaseConfigured && (
          <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-xs text-amber-200">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle size={14} /> Faltan variables para activar la nube
            </p>
            <ul className="mt-1.5 space-y-1">
              {missingVars.map((v) => (
                <li key={v.key}>
                  <code className="rounded bg-black/30 px-1">{v.key}</code> — {v.purpose}
                </li>
              ))}
            </ul>
            <p className="mt-1.5">
              Mientras tanto, tu avance se guarda en IndexedDB y la cola de sincronización se enviará cuando
              configures Supabase.
            </p>
          </div>
        )}
        {tutorConfigured === false && (
          <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-xs text-amber-200">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle size={14} /> Tutor LLM en la nube no configurado
            </p>
            <p className="mt-1">
              Faltan en el backend:{' '}
              {missingTutorVars.map((v) => (
                <code key={v.key} className="mx-1 rounded bg-black/30 px-1">
                  {v.key}
                </code>
              ))}
              — el tutor funciona en modo guiado local de 4 fases.
            </p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary px-3 py-2 text-xs"
            onClick={() => void syncNow()}
            disabled={!isSupabaseConfigured || user?.isLocal}
          >
            <RefreshCw size={14} /> Sincronizar ahora
          </button>
          <Link to="/diagnostico" className="btn-ghost px-3 py-2 text-xs">
            Repetir diagnóstico
          </Link>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <Mic size={18} className="text-brand-300" /> Micrófono y voz
        </h2>
        <p className="text-xs text-slate-400">
          Permiso de micrófono:{' '}
          {micStatus === 'granted'
            ? 'concedido'
            : micStatus === 'denied'
              ? 'denegado'
              : 'no solicitado en esta sesión'}
          . Solo se pide al usar el micrófono. Evaluamos pronunciación únicamente cuando hay audio real.
        </p>
        <button type="button" className="btn-secondary px-3 py-2 text-xs" onClick={() => void requestMic()}>
          <Mic size={14} /> Probar permiso de micrófono
        </button>
      </section>

      <button
        type="button"
        className="btn-secondary w-full text-red-300 hover:bg-red-500/10"
        onClick={() => void signOut()}
      >
        <LogOut size={16} /> Cerrar sesión
      </button>
    </div>
  );
}

void requestMicPermission;
void CEFR_LEVELS;
