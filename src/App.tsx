import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthPage } from './pages/AuthPage';
import { DiagnosticPage } from './pages/DiagnosticPage';
import { GamesPage } from './pages/GamesPage';
import { HomePage } from './pages/HomePage';
import { ProfilePage } from './pages/ProfilePage';
import { ProgressPage } from './pages/ProgressPage';
import { TestPage } from './pages/TestPage';
import { TutorPage } from './pages/TutorPage';
import { useAppStore } from './store/useAppStore';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-ink-900">
      <div className="h-12 w-12 animate-spin rounded-full border-4 border-brand-500/30 border-t-brand-400" />
      <p className="text-sm text-slate-400">Cargando Kora…</p>
    </div>
  );
}

export default function App() {
  const { ready, user, profile, init, checkConnectivity } = useAppStore();

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    const onOnline = () => {
      void checkConnectivity();
    };
    const onOffline = () => {
      void checkConnectivity();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [checkConnectivity]);

  if (!ready) return <LoadingScreen />;

  if (!user) {
    return (
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route path="*" element={<Navigate to="/auth" replace />} />
      </Routes>
    );
  }

  const needsOnboarding = !profile?.diagnosticCompleted;

  return (
    <Routes>
      <Route path="/auth" element={<Navigate to="/" replace />} />
      <Route path="/onboarding" element={<DiagnosticPage />} />
      <Route
        path="/"
        element={
          <RequireOnboarding needsOnboarding={needsOnboarding}>
            <Layout>
              <HomePage />
            </Layout>
          </RequireOnboarding>
        }
      />
      <Route
        path="/tutor"
        element={
          <RequireOnboarding needsOnboarding={needsOnboarding}>
            <Layout>
              <TutorPage />
            </Layout>
          </RequireOnboarding>
        }
      />
      <Route
        path="/juegos"
        element={
          <RequireOnboarding needsOnboarding={needsOnboarding}>
            <Layout>
              <GamesPage />
            </Layout>
          </RequireOnboarding>
        }
      />
      <Route
        path="/progreso"
        element={
          <RequireOnboarding needsOnboarding={needsOnboarding}>
            <Layout>
              <ProgressPage />
            </Layout>
          </RequireOnboarding>
        }
      />
      <Route
        path="/perfil"
        element={
          <Layout>
            <ProfilePage />
          </Layout>
        }
      />
      <Route
        path="/test"
        element={
          <RequireOnboarding needsOnboarding={needsOnboarding}>
            <TestPage />
          </RequireOnboarding>
        }
      />
      <Route path="/diagnostico" element={<DiagnosticPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function RequireOnboarding({
  needsOnboarding,
  children,
}: { needsOnboarding: boolean; children: React.ReactNode }) {
  const location = useLocation();
  if (needsOnboarding) {
    return <Navigate to="/onboarding" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
