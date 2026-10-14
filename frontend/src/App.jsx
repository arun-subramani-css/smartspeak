import React, { useEffect, useRef } from 'react';
import {
  BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation,
} from 'react-router-dom';
import { Header } from './components/Header';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProfileProvider, useProfiles } from './ProfileContext';
import { DashboardPage } from './pages/DashboardPage';
import { AnalyzePage } from './pages/AnalyzePage';
import { SessionPage } from './pages/SessionPage';
import { ComparePage } from './pages/ComparePage';
import { HistoryPage } from './pages/HistoryPage';
import { ScoreboardPage } from './pages/ScoreboardPage';
import { SettingsPage } from './pages/SettingsPage';

/**
 * App — router shell.
 *
 * Routes (PHASE 5):
 *   /                         → /dashboard (preserves the old landing URL)
 *   /dashboard                → overall performance + recent analyses
 *   /analyze                  → upload / record / pair a phone
 *   /analysis/:sessionId      → session overview & processing status
 *   /analysis/:sessionId/report → detailed analysis report (same view; the
 *                                 report renders when the pipeline is done)
 *   /history                  → previous sessions for the active profile
 *   /settings                 → supported preferences (live backend config)
 *   /compare?newer=&older=    → side-by-side session comparison
 *   /pair/:token              → handled in main.jsx (standalone phone view)
 *
 * Session state is the URL. Deep links and refreshes recover the session
 * from the backend; switching profiles bounces to /dashboard so a report
 * belonging to the previous profile is never left on screen (H1).
 */
export default function App() {
  return (
    <ProfileProvider>
      <BrowserRouter>
        <AppInner />
      </BrowserRouter>
    </ProfileProvider>
  );
}

/**
 * AppShell — the app without its own BrowserRouter, so tests can mount it
 * inside a MemoryRouter with a chosen initial entry (deep-link tests).
 */
export function AppShell() {
  return (
    <ProfileProvider>
      <AppInner />
    </ProfileProvider>
  );
}

function AppInner() {
  const { activeProfileId } = useProfiles();
  const navigate = useNavigate();
  const location = useLocation();

  // Switching profiles invalidates everything session-scoped: any open
  // report or comparison belongs to the previous profile (H1). Go home so
  // no stale session view remains reachable.
  const prevProfileRef = useRef(activeProfileId);
  useEffect(() => {
    if (prevProfileRef.current === activeProfileId) return;
    prevProfileRef.current = activeProfileId;
    if (location.pathname.startsWith('/analysis') || location.pathname.startsWith('/compare')) {
      navigate('/dashboard', { replace: true });
    }
  }, [activeProfileId, location.pathname, navigate]);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <a href="#main-content" className="skip-link">Skip to content</a>
      <Header />

      <main id="main-content" className="max-w-container" style={{ flex: 1, padding: '48px 24px 64px', width: '100%' }}>
        <ErrorBoundary>
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/analyze" element={<AnalyzePage />} />
            <Route path="/analysis/:sessionId" element={<SessionPage />} />
            <Route path="/analysis/:sessionId/report" element={<SessionPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/scoreboard" element={<ScoreboardPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/compare" element={<ComparePage />} />
            {/* Unknown paths land on the dashboard rather than a blank page. */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </ErrorBoundary>
      </main>

      {/* Footer */}
      <footer className="app-footer" style={{
        background: '#ffffff',
        borderTop: '1px solid var(--border-subtle)',
        padding: '24px 0',
        color: 'var(--text-muted)',
        fontSize: '0.8125rem'
      }}>
        <div className="max-w-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
            <span>© 2026 SmartSpeak Platform</span>
            <a href="#" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>Terms</a>
            <a href="#" style={{ color: 'var(--text-muted)', textDecoration: 'none' }}>Privacy</a>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'var(--green)' }}></span>
            <span>System Status: Operational</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function NotFound() {
  const navigate = useNavigate();
  return (
    <div style={{ textAlign: 'center', padding: '56px 0' }}>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '8px' }}>
        Page not found
      </h1>
      <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '18px' }}>
        That URL doesn't match any SmartSpeak view.
      </p>
      <button type="button" className="btn-primary" onClick={() => navigate('/dashboard')}>
        Back to dashboard
      </button>
    </div>
  );
}
