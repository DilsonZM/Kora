import {
  AlertTriangle,
  Brain,
  ClipboardCheck,
  Mic,
  Minus,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { LEVEL_DESCRIPTIONS_ES, LEVEL_LABELS } from '../lib/cefr';
import { normalizeAnswer } from '../lib/corrections';
import { dueErrors, errorMastery } from '../lib/srs';
import { useAppStore } from '../store/useAppStore';

export function ProgressPage() {
  const { profile, tests, errors, attempts } = useAppStore();

  const sortedTests = useMemo(
    () => [...tests].sort((a, b) => new Date(a.takenAt).getTime() - new Date(b.takenAt).getTime()),
    [tests],
  );
  const latest = sortedTests[sortedTests.length - 1];
  const previous = sortedTests.length > 1 ? sortedTests[sortedTests.length - 2] : null;

  const recognitionAccuracy = useMemo(() => {
    if (attempts.length === 0) return null;
    const correct = attempts.filter((a) => a.isCorrect).length;
    return Math.round((correct / attempts.length) * 100);
  }, [attempts]);

  const recurring = useMemo(() => {
    const counts = new Map<string, { wrong: string; right: string; count: number; ruleEs: string }>();
    for (const e of errors) {
      const key = e.errorKey;
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { wrong: e.wrong, right: e.right, count: e.occurrenceCount, ruleEs: e.ruleEs });
    }
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [errors]);

  const reviewDue = dueErrors(errors, new Date(), 'recognition', 5);
  const productionDue = dueErrors(errors, new Date(), 'production', 5);

  const skillComparison = useMemo(() => {
    if (!latest) return [];
    return [
      {
        label: 'Escucha',
        key: 'listening' as const,
        now: latest.scores.listening,
        before: previous?.scores.listening ?? null,
      },
      {
        label: 'Vocabulario',
        key: 'vocabulary' as const,
        now: latest.scores.vocabulary,
        before: previous?.scores.vocabulary ?? null,
      },
      {
        label: 'Gramática',
        key: 'grammar' as const,
        now: latest.scores.grammar,
        before: previous?.scores.grammar ?? null,
      },
      {
        label: 'Expresión oral',
        key: 'speaking' as const,
        now: latest.scores.speaking,
        before: previous?.scores.speaking ?? null,
      },
    ];
  }, [latest, previous]);

  const improved = skillComparison.filter((s) => s.now !== null && s.before !== null && s.now > s.before + 3);
  const worsened = skillComparison.filter((s) => s.now !== null && s.before !== null && s.now < s.before - 3);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Mi progreso</h1>
          <p className="mt-1 text-sm text-slate-400">Compara tus intentos y descubre qué practicar.</p>
        </div>
        <Link to="/test" className="btn-primary text-xs">
          <ClipboardCheck size={15} /> Hacer test
        </Link>
      </div>

      {/* Niveles actuales */}
      <section className="grid gap-3 sm:grid-cols-2">
        <div className="card">
          <p className="text-xs uppercase tracking-wide text-slate-400">Nivel de comprensión</p>
          <p className="mt-1 text-2xl font-bold text-brand-200">
            {LEVEL_LABELS[profile?.comprehensionLevel ?? 'A1']}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {LEVEL_DESCRIPTIONS_ES[profile?.comprehensionLevel ?? 'A1']}
          </p>
        </div>
        <div className="card">
          <p className="text-xs uppercase tracking-wide text-slate-400">Nivel de expresión oral</p>
          <p
            className={`mt-1 text-2xl font-bold ${profile?.speakingLevel ? 'text-emerald-200' : 'text-amber-300'}`}
          >
            {profile?.speakingLevel ? LEVEL_LABELS[profile.speakingLevel] : 'Pendiente'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {profile?.speakingLevel
              ? LEVEL_DESCRIPTIONS_ES[profile.speakingLevel]
              : 'Se evalúa cuando hablas con audio real (tutor o diagnóstico).'}
          </p>
        </div>
      </section>

      {/* Distinción reconocimiento vs producción */}
      <section className="card">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <Target size={18} className="text-brand-300" /> Reconocer vs. usar al hablar
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Reconocer una palabra en un juego no es lo mismo que saber usarla al hablar. Por eso llevamos dos
          estados de repetición espaciada por error.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-purple-400/20 bg-purple-400/5 p-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-purple-200">
              <Brain size={16} /> Reconocimiento (juegos)
            </p>
            <p className="mt-1 text-2xl font-bold">
              {recognitionAccuracy !== null ? `${recognitionAccuracy}%` : '—'}
            </p>
            <p className="text-[11px] text-slate-400">
              {attempts.length} intento(s) registrado(s). Precisión en juegos.
            </p>
          </div>
          <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-emerald-200">
              <Mic size={16} /> Producción oral (tutor)
            </p>
            <p className="mt-1 text-2xl font-bold">{profile?.speakingLevel ?? '—'}</p>
            <p className="text-[11px] text-slate-400">
              {productionDue.length > 0
                ? `${productionDue.length} error(es) de producción para practicar hablando.`
                : 'Sin errores pendientes de producción ahora mismo.'}
            </p>
          </div>
        </div>
      </section>

      {/* Comparación de tests */}
      <section className="card">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <TrendingUp size={18} className="text-brand-300" /> Comparación de intentos
        </h2>
        {sortedTests.length === 0 ? (
          <p className="mt-2 text-sm text-slate-400">
            Aún no hay tests. Haz uno cuando quieras para comparar tus resultados.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="chip">Intentos: {sortedTests.length}</span>
              {latest && (
                <span className="chip">
                  Último: {new Date(latest.takenAt).toLocaleDateString('es')} · {latest.estimatedLevel}
                </span>
              )}
              {previous && <span className="chip">Anterior: {previous.estimatedLevel}</span>}
            </div>

            {skillComparison.map((skill) => {
              const delta = skill.now !== null && skill.before !== null ? skill.now - skill.before : null;
              return (
                <div key={skill.key} className="rounded-xl bg-white/5 px-3 py-2.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{skill.label}</span>
                    <span className="flex items-center gap-2">
                      {skill.before !== null && (
                        <span className="text-xs text-slate-400">antes {Math.round(skill.before)}%</span>
                      )}
                      <span className="font-bold">
                        {skill.now !== null ? `${Math.round(skill.now)}%` : '—'}
                      </span>
                      {delta !== null && (
                        <span
                          className={`flex items-center gap-0.5 text-xs ${delta > 0 ? 'text-emerald-300' : delta < 0 ? 'text-red-300' : 'text-slate-400'}`}
                        >
                          {delta > 0 ? (
                            <TrendingUp size={13} />
                          ) : delta < 0 ? (
                            <TrendingDown size={13} />
                          ) : (
                            <Minus size={13} />
                          )}
                          {delta > 0 ? '+' : ''}
                          {Math.round(delta)}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full ${delta !== null && delta > 0 ? 'bg-emerald-400' : 'bg-brand-400'}`}
                      style={{ width: `${Math.max(0, Math.min(100, skill.now ?? 0))}%` }}
                    />
                  </div>
                </div>
              );
            })}

            <div className="rounded-xl bg-white/5 px-3 py-2.5 text-sm">
              {improved.length > 0 ? (
                <p>
                  <span className="font-semibold text-emerald-300">Mejoraste en:</span>{' '}
                  {improved
                    .map((s) => `${s.label} (+${Math.round((s.now ?? 0) - (s.before ?? 0))})`)
                    .join(', ')}
                  .
                </p>
              ) : (
                <p className="text-slate-400">
                  Todavía no hay una mejora clara entre tus dos últimos intentos.
                </p>
              )}
              {worsened.length > 0 && (
                <p className="mt-1">
                  <span className="font-semibold text-red-300">A repasar:</span>{' '}
                  {worsened.map((s) => s.label).join(', ')}.
                </p>
              )}
            </div>

            {latest?.recurringErrors && latest.recurringErrors.length > 0 && (
              <div className="rounded-xl bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                <p className="font-semibold">Errores recurrentes del último test:</p>
                <p className="mt-1">{latest.recurringErrors.slice(0, 6).join(' · ')}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Errores y qué practicar */}
      <section className="card">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <AlertTriangle size={18} className="text-amber-300" /> Errores que se repiten y qué practicar
        </h2>
        {recurring.length === 0 ? (
          <p className="mt-2 text-sm text-slate-400">Sin errores registrados todavía. ¡Sigue practicando!</p>
        ) : (
          <div className="mt-3 space-y-2">
            {errors
              .slice()
              .sort((a, b) => b.occurrenceCount - a.occurrenceCount)
              .slice(0, 6)
              .map((e) => (
                <div key={e.errorKey} className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold">
                      <span className="text-red-300 line-through">{e.wrong}</span> →{' '}
                      <span className="text-emerald-300">{e.right}</span>
                    </p>
                    <div className="flex items-center gap-1.5">
                      <span className="chip text-[10px]">
                        reconocimiento {Math.round(errorMastery(e.recognition) * 100)}%
                      </span>
                      <span className="chip text-[10px]">
                        producción {Math.round(errorMastery(e.production) * 100)}%
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{e.ruleEs}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Repeticiones: {e.occurrenceCount} · Próximo repaso reconocimiento:{' '}
                    {e.recognition.next_review_at
                      ? new Date(e.recognition.next_review_at).toLocaleDateString('es')
                      : 'ahora'}
                  </p>
                </div>
              ))}
          </div>
        )}

        <div className="mt-4 rounded-xl bg-brand-500/10 px-3 py-3 text-sm">
          <p className="font-semibold text-brand-200">Conviene practicar hoy</p>
          <ul className="mt-1.5 list-inside list-disc space-y-1 text-xs text-slate-300">
            {reviewDue.length > 0 && (
              <li>Juego de repaso: {reviewDue.map((e) => `${e.wrong} → ${e.right}`).join(', ')}</li>
            )}
            {productionDue.length > 0 && (
              <li>Conversación con el tutor usando: {productionDue.map((e) => e.right).join(', ')}</li>
            )}
            {reviewDue.length === 0 && productionDue.length === 0 && (
              <li>Una sesión de tutor de 5 minutos y una ronda de trivia de tu nivel.</li>
            )}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/juegos?review=1" className="btn-primary px-3 py-2 text-xs">
              Practicar en juegos
            </Link>
            <Link to="/tutor" className="btn-secondary px-3 py-2 text-xs">
              Practicar hablando
            </Link>
          </div>
        </div>
      </section>

      {errors.some((e) => normalizeAnswer(e.right) === '') && null}
    </div>
  );
}
