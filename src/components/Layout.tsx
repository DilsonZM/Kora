import {
  Cloud,
  Gamepad2,
  HardDrive,
  Home,
  MessageCircle,
  TrendingUp,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAppStore } from '../store/useAppStore';

const navItems = [
  { to: '/', label: 'Inicio', icon: Home },
  { to: '/tutor', label: 'Tutor', icon: MessageCircle },
  { to: '/juegos', label: 'Juegos', icon: Gamepad2 },
  { to: '/progreso', label: 'Mi progreso', icon: TrendingUp },
  { to: '/perfil', label: 'Perfil', icon: User },
];

export function SyncBadge() {
  const { syncStatus, pendingCount, isOnline } = useAppStore();
  if (syncStatus === 'local') {
    return (
      <span className="chip border-amber-400/30 bg-amber-400/10 text-amber-300">
        <HardDrive size={12} /> Modo local
      </span>
    );
  }
  if (syncStatus === 'pending' || !isOnline) {
    return (
      <span className="chip border-amber-400/30 bg-amber-400/10 text-amber-300">
        {isOnline ? <Cloud size={12} /> : <WifiOff size={12} />} Pendiente
        {pendingCount > 0 ? ` (${pendingCount})` : ''}
      </span>
    );
  }
  return (
    <span className="chip border-emerald-400/30 bg-emerald-400/10 text-emerald-300">
      <Wifi size={12} /> En línea
    </span>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { profile, user } = useAppStore();
  const location = useLocation();
  const isTutor = location.pathname === '/tutor';

  return (
    <div className="flex min-h-screen flex-col bg-ink-900">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-ink-900/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <NavLink to="/" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-brand-400 to-brand-700 text-sm font-black text-white">
              K
            </span>
            <span className="text-base font-bold tracking-tight">Kora</span>
          </NavLink>

          {/* Navegación de escritorio */}
          <nav className="hidden items-center gap-1 md:flex" aria-label="Navegación principal">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                      isActive
                        ? 'bg-white/10 text-brand-200'
                        : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'
                    }`
                  }
                >
                  <Icon size={16} />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <SyncBadge />
            <span className="hidden text-xs text-slate-400 sm:inline">
              {profile?.displayName ?? user?.displayName} · {profile?.comprehensionLevel ?? 'A1'}
            </span>
          </div>
        </div>
      </header>

      <main className={`mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-4 md:pb-8 ${isTutor ? '' : ''}`}>
        {children}
      </main>

      {/* Navegación inferior (móvil) */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-ink-900/95 backdrop-blur md:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-around px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-1 rounded-lg px-2 py-1 text-[11px] transition ${
                    isActive ? 'text-brand-300' : 'text-slate-400 hover:text-slate-200'
                  }`
                }
              >
                <Icon size={20} />
                {item.label}
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
