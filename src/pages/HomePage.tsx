import {
  AlertTriangle,
  ClipboardCheck,
  Clock,
  Flame,
  Gamepad2,
  MessageCircle,
  Play,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SyncBadge } from '../components/Layout';
import { LEVEL_LABELS } from '../lib/cefr';
import { todayTasks, totalMinutes } from '../lib/plan';
import { useAppStore } from '../store/useAppStore';
import type { FolderTaskType } from './types';

export function HomePage() {
  const navigate = useNavigate();
  const {
    profile,
    plan,
    errors,
    tests,
    missingCloudVars,
    tutorConfigured,
    missingTutorVars,
    regeneratePlan,
  } = useAppStore();

  useEffect(() => {
    if (profile && !plan) void regeneratePlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, plan]);

  const tasks = useMemo(() => todayTasks(plan), [plan]);
  const todayMinutes = totalMinutes(tasks);
  const pending = tasks.filter((t) => t.status === 'pending');
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const errorsToReview = errors.filter((e) => !e.recognition.mastered).length;
  const lastTest = tests.length > 0 ? tests[tests.length - 1] : null;

  return (
    <div className="space-y-5 animate-fade-in">
      <section className="card flex items-center justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-400">Hola de nuevo</p>
          <h1 className="mt-0.5 text-2xl font-bold">{profile?.displayName ?? 'Estudiante'}</h1>
          <p className="mt-1 text-sm text-slate-400">
            Nivel de comprensión:{' '}
            <strong className="text-brand-200">{LEVEL_LABELS[profile?.comprehensionLevel ?? 'A1']}</strong>
            {profile?.speakingLevel ? (
              <>
                {' '}
                · Expresión oral: <strong className="text-emerald-200">{profile.speakingLevel}</strong>
              </>
            ) : (
              <>
                {' '}
                · Expresión oral: <span className="text-amber-300">pendiente</span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-col items-center rounded-2xl border border-orange-400/20 bg-orange-400/10 px-4 py-3">
          <Flame className="text-orange-400" size={22} />
          <span className="mt-1 text-2xl font-black text-orange-300">{profile?.streak ?? 0}</span>
          <span className="text-[10px] uppercase tracking-wide text-orange-200/70">racha</span>
        </div>
      </section>

      {(missingCloudVars.length > 0 || tutorConfigured === false) && (
        <section className="rounded-2xl border border-amber-400/25 bg-amber-400/10 p-4 text-xs text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">Modo local / práctica guiada activa</p>
              {missingCloudVars.length > 0 && (
                <p>
                  Nube (cuentas y sincronización): faltan{' '}
                  {missingCloudVars.map((v) => (
                    <code key={v.key} className="mx-1 rounded bg-black/30 px-1">
                      {v.key}
                    </code>
                  ))}
                  para activar Supabase.
                </p>
              )}
              {tutorConfigured === false && (
                <p>
                  Tutor con IA en la nube: falta{' '}
                  {missingTutorVars.map((v) => (
                    <code key={v.key} className="mx-1 rounded bg-black/30 px-1">
                      {v.key}
                    </code>
                  ))}
                  en el backend. Mientras tanto usarás el tutor local de 4 fases y los juegos funcionan sin
                  IA.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="card">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Sparkles size={18} className="text-brand-300" /> Qué te toca hoy
          </h2>
          <span className="chip">
            <Clock size={12} /> {todayMinutes} min
          </span>
        </div>

        {tasks.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">Aún no hay tareas para hoy. Genera tu plan semanal.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {tasks.map((task) => (
              <li
                key={task.id}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 ${
                  task.status === 'done'
                    ? 'border-emerald-400/20 bg-emerald-400/5'
                    : 'border-white/10 bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center gap-3">
                  <TaskIcon type={task.type} />
                  <div>
                    <p
                      className={`text-sm font-semibold ${task.status === 'done' ? 'text-emerald-200 line-through' : ''}`}
                    >
                      {task.title}
                    </p>
                    <p className="text-xs text-slate-400">{task.description}</p>
                  </div>
                </div>
                <span className="chip shrink-0">{task.durationMin} min</span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={pending.length === 0 && tasks.length > 0}
            onClick={() => {
              const next = pending[0];
              if (!next) {
                navigate('/tutor');
                return;
              }
              if (next.type === 'tutor') navigate(`/tutor?task=${encodeURIComponent(next.id)}`);
              else if (next.type === 'game') navigate(`/juegos?task=${encodeURIComponent(next.id)}`);
              else if (next.type === 'test') navigate('/test');
              else navigate('/juegos?review=1');
            }}
          >
            <Play size={16} />{' '}
            {pending.length > 0
              ? 'Empezar'
              : doneCount === tasks.length && tasks.length > 0
                ? 'Practicar más'
                : 'Empezar'}
          </button>
          <button type="button" className="btn-secondary" onClick={() => void regeneratePlan()}>
            <RefreshCw size={15} /> Actualizar plan
          </button>
        </div>
        {tasks.length > 0 && (
          <p className="mt-2 text-[11px] text-slate-500">
            {doneCount}/{tasks.length} tareas completadas hoy. El plan se actualiza con tus resultados reales.
          </p>
        )}
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <QuickCard
          to="/tutor"
          icon={<MessageCircle size={20} />}
          title="Hablar con el tutor"
          subtitle="Conversación con voz y gestos"
        />
        <QuickCard
          to="/juegos"
          icon={<Gamepad2 size={20} />}
          title="Juegos"
          subtitle={`${errorsToReview} error(es) para repasar`}
        />
        <QuickCard
          to="/test"
          icon={<ClipboardCheck size={20} />}
          title="Test de nivel"
          subtitle={lastTest ? `Último: ${lastTest.estimatedLevel}` : 'Haz tu primer test'}
        />
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span>Estado de sincronización:</span>
        <SyncBadge />
      </div>
    </div>
  );
}

function TaskIcon({ type }: { type: FolderTaskType }) {
  if (type === 'tutor') return <MessageCircle size={18} className="text-brand-300" />;
  if (type === 'game') return <Gamepad2 size={18} className="text-purple-300" />;
  if (type === 'test') return <ClipboardCheck size={18} className="text-emerald-300" />;
  return <RefreshCw size={18} className="text-amber-300" />;
}

function QuickCard({
  to,
  icon,
  title,
  subtitle,
}: { to: string; icon: React.ReactNode; title: string; subtitle: string }) {
  return (
    <Link to={to} className="card flex items-center gap-3 transition hover:bg-white/[0.07]">
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500/15 text-brand-200">
        {icon}
      </span>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-slate-400">{subtitle}</p>
      </div>
    </Link>
  );
}
