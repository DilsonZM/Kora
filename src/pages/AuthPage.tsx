import { AlertTriangle, Loader2, Lock, LogIn, Mail, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { isSupabaseConfigured } from '../services/supabase';
import { useAppStore } from '../store/useAppStore';

export function AuthPage() {
  const navigate = useNavigate();
  const { signIn, signUp, missingCloudVars } = useAppStore();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (mode === 'register') {
        const res = await signUp(email, password, name.trim() || 'Estudiante');
        if (!res.ok) {
          setError(res.error ?? 'No se pudo crear la cuenta.');
          return;
        }
        navigate('/onboarding', { replace: true });
      } else {
        const res = await signIn(email, password);
        if (!res.ok) {
          setError(res.error ?? 'No se pudo iniciar sesión.');
          return;
        }
        navigate('/', { replace: true });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-ink-900 via-ink-800 to-ink-900 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 to-brand-700 text-2xl font-black text-white shadow-xl shadow-brand-900/40">
            K
          </div>
          <h1 className="text-2xl font-bold">Kora</h1>
          <p className="mt-1 text-sm text-slate-400">
            Habla inglés con un tutor 3D, juegos y repaso inteligente.
          </p>
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-4 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-xs text-amber-200">
            <div className="flex items-start gap-2">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">Modo local activo</p>
                <p className="mt-1">
                  Faltan variables para activar la nube:{' '}
                  {missingCloudVars.map((v) => (
                    <code key={v.key} className="mx-1 rounded bg-black/30 px-1">
                      {v.key}
                    </code>
                  ))}
                </p>
                <p className="mt-1">La cuenta y el progreso se guardan en este dispositivo (IndexedDB).</p>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={submit} className="card space-y-4">
          <div className="flex rounded-xl bg-white/5 p-1">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === 'login' ? 'bg-brand-500 text-white' : 'text-slate-400'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                mode === 'register' ? 'bg-brand-500 text-white' : 'text-slate-400'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          {mode === 'register' && (
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-400">Nombre</span>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Tu nombre"
                autoComplete="name"
              />
            </label>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-400">Correo</span>
            <div className="relative">
              <Mail
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
              />
              <input
                className="input pl-9"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                autoComplete="email"
              />
            </div>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-400">Contraseña</span>
            <div className="relative">
              <Lock
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
              />
              <input
                className="input pl-9"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>
          </label>

          {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
          {info && <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">{info}</p>}

          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy ? (
              <Loader2 size={16} className="animate-spin" />
            ) : mode === 'login' ? (
              <LogIn size={16} />
            ) : (
              <UserPlus size={16} />
            )}
            {mode === 'login' ? 'Entrar' : 'Crear mi cuenta'}
          </button>

          <p className="text-center text-[11px] text-slate-500">
            Puedes instalar Kora en Android desde el menú del navegador (Añadir a pantalla de inicio).
          </p>
        </form>
      </div>
    </div>
  );
}
