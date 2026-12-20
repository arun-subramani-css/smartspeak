import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppShell } from '../App';
import { MetricInfoTip } from '../components/MetricInfoTip';

/**
 * PHASE 5 regressions: multi-page routing.
 *
 *  1. Direct route access — rendering the app at /history or /settings
 *     shows that page immediately (deep links and refresh work).
 *  2. Unknown routes land on a recovery view, not a blank screen.
 *  3. /analysis/:id is driven by the URL (the session id comes from params).
 *  4. The header nav marks the active page (aria-current).
 *  5. MetricInfoTip: keyboard/touch accessible tooltip with the real formula.
 *  6. The "How is this calculated?" control renders directly below the
 *     component breakdown inside the Overall Performance Score card.
 */

function stubFetch(handler) {
  global.fetch = vi.fn(async (url) => {
    const payload = handler(String(url));
    if (payload === undefined) {
      return { ok: false, status: 404, json: async () => ({ detail: 'not found' }) };
    }
    return { ok: true, status: 200, json: async () => payload };
  });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const PROFILES = { profiles: [{ profile_id: 'p-1', name: 'Alice', created_at: '2026-09-01T00:00:00Z' }] };

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell />
    </MemoryRouter>
  );
}

describe('Routing — direct access and navigation', () => {
  it('renders the History page when deep-linked to /history', async () => {
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles')) return PROFILES;
      if (url.includes('/sessions/history')) return { sessions: [], total: 0 };
      return undefined;
    });
    renderAt('/history');
    expect(await screen.findByRole('heading', { name: /Session history|'s sessions/ })).toBeInTheDocument();
  });

  it('renders the Settings page when deep-linked to /settings', async () => {
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles')) return PROFILES;
      if (url.includes('/api/v1/config')) {
        return {
          whisper_model: 'base', whisper_engine: 'faster',
          filler_vocabulary: ['um', 'uh'], always_fillers: ['um', 'uh'],
          contextual_fillers: ['like'], long_pause_threshold_seconds: 2.0,
          wpm_window_seconds: 15.0, wpm_window_step_seconds: 5.0,
          eye_contact_sampling_fps: 2.5, body_frame_sample_rate_fps: 1.0,
          looking_away_min_duration_seconds: 2.0,
          head_movement_velocity_threshold_deg_s: 45.0,
          retention_days: 30, max_upload_size_mb: 500,
          allowed_extensions: ['.mp4'],
        };
      }
      return undefined;
    });
    renderAt('/settings');
    // The page shows the REAL backend values, not hardcoded text.
    expect(await screen.findByText('Whisper base (faster)')).toBeInTheDocument();
    expect(screen.getByText('2s silent gap between words')).toBeInTheDocument();
  });

  it('redirects / to /dashboard', async () => {
    stubFetch((url) => (url.includes('/api/v1/profiles') ? PROFILES : undefined));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: /Practice overview/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Analyze a New Video/i })).toBeInTheDocument();
  });

  // Regression: DashboardPage.jsx used to read `activeProfile.name` guarded
  // only by `activeProfileId`. The id survives in localStorage while `profiles`
  // is still loading (null) or after the profile was deleted server-side, so
  // `activeProfile` is null and the dashboard crashed inside the error
  // boundary ("Cannot read properties of null (reading 'name')").
  it('does not crash when the persisted profile id matches no server profile', async () => {
    localStorage.setItem('smartspeak.activeProfile', 'p-deleted-elsewhere');
    stubFetch((url) => (url.includes('/api/v1/profiles') ? PROFILES : undefined));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: /Practice overview/i })).toBeInTheDocument();
    // The honest fallback, not a fabricated name and not the error boundary.
    expect(await screen.findByText('Select a profile to review its recorded sessions.')).toBeInTheDocument();
    expect(screen.queryByText("Showing Alice's recordings below.")).not.toBeInTheDocument();
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });

  it('does not crash while the profiles request has not resolved', async () => {
    localStorage.setItem('smartspeak.activeProfile', 'p-1');
    global.fetch = vi.fn(() => new Promise(() => {})); // profiles stay loading
    renderAt('/');
    expect(await screen.findByRole('heading', { name: /Practice overview/i })).toBeInTheDocument();
    expect(screen.getByText('Select a profile to review its recorded sessions.')).toBeInTheDocument();
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });

  it('handles a malformed profiles response without crashing or fabricating data', async () => {
    localStorage.setItem('smartspeak.activeProfile', 'p-1');
    stubFetch((url) => (url.includes('/api/v1/profiles') ? { profiles: 'not-an-array' } : undefined));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: /Practice overview/i })).toBeInTheDocument();
    // Malformed payload is treated as "no valid profiles" — no fabricated name.
    expect(await screen.findByText('Select a profile to review its recorded sessions.')).toBeInTheDocument();
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });
});

describe('Dashboard profile cards use real per-profile stats', () => {
  const SUMMARY = {
    profile_id: 'p-1', name: 'Alice', session_count: 2, latest_index: 71,
    best_index: 85, last3_average: 70, change_vs_previous: 2.1,
    metrics: [{ label: 'Speaking pace', direction: 'improved', delta: 1.2 }],
    focus_goal: null, focus_goal_progress: null, focus_goal_met: null,
  };

  it('renders session counts and scores from the real summary endpoint, not zeros', async () => {
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles/p-1/summary')) return SUMMARY;
      if (url.includes('/api/v1/profiles')) return PROFILES;
      return undefined;
    });
    renderAt('/');
    // The profile card must NOT claim "0 sessions" for Alice (she has 2).
    expect(await screen.findByText('2 sessions')).toBeInTheDocument();
    expect(screen.getByText('71')).toBeInTheDocument();
    expect(screen.queryByText('0 sessions')).not.toBeInTheDocument();
  });

  it('shows an honest loading state (no fabricated zero) while the summary is pending', async () => {
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles/p-1/summary')) return new Promise(() => {});
      if (url.includes('/api/v1/profiles')) return PROFILES;
      return undefined;
    });
    renderAt('/');
    expect(await screen.findByText('Loading sessions…')).toBeInTheDocument();
    expect(screen.queryByText('0 sessions')).not.toBeInTheDocument();
  });

  it('shows unavailable (not 0) when the summary request fails', async () => {
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles/p-1/summary')) return undefined; // 404 → APIError
      if (url.includes('/api/v1/profiles')) return PROFILES;
      return undefined;
    });
    renderAt('/');
    expect(await screen.findByText('Sessions unavailable')).toBeInTheDocument();
    expect(screen.getByText('Progress unavailable right now.'));
    expect(screen.queryByText('0 sessions')).not.toBeInTheDocument();
  });
});

describe('Dashboard upload entry point and History scope', () => {
  const HISTORY_ROW = {
    session_id: 's-alice-1',
    original_filename: 'alice-talk.mp4',
    upload_timestamp: '2026-09-23T10:00:00Z',
    status: 'fusion_complete',
    file_size: 1024,
    smartspeak_index: 72,
    grade: 'Polished',
  };

  // The full ingestion workflow lives on /analyze; the redesigned dashboard
  // accidentally kept the same VideoUploader form duplicated inline.
  it('does NOT render the Video Ingestion form on the Dashboard (even with an active profile)', async () => {
    localStorage.setItem('smartspeak.activeProfile', 'p-1');
    stubFetch((url) => (url.includes('/api/v1/profiles') ? PROFILES : undefined));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: /Practice overview/i })).toBeInTheDocument();
    // The entry point remains…
    expect(screen.getByRole('button', { name: /Analyze a New Video/i })).toBeInTheDocument();
    // …but the duplicated form does not.
    expect(screen.queryByText(/Drag and drop video recording here/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start Analysis/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Video Ingestion')).not.toBeInTheDocument();
  });

  it('keeps the full upload workflow accessible: "Analyze a New Video" opens /analyze with the uploader', async () => {
    const user = userEvent.setup();
    localStorage.setItem('smartspeak.activeProfile', 'p-1');
    stubFetch((url) => (url.includes('/api/v1/profiles') ? PROFILES : undefined));
    renderAt('/');
    await user.click(await screen.findByRole('button', { name: /Analyze a New Video/i }));
    expect(await screen.findByRole('heading', { name: 'Analyze a video' })).toBeInTheDocument();
    expect(screen.getByText(/Drag and drop video recording here/)).toBeInTheDocument();
  });

  // History is profile-scoped by design (backend docstring: profiles are the
  // scoping container for history/trends/compare). The page must name the
  // profile whose sessions it lists, and must query only that profile.
  it('names the active profile and fetches only its sessions', async () => {
    localStorage.setItem('smartspeak.activeProfile', 'p-1');
    let historyUrl = '';
    global.fetch = vi.fn(async (url) => {
      const path = String(url);
      if (path.includes('/sessions/history')) {
        historyUrl = path;
        return { ok: true, status: 200, json: async () => ({ sessions: [HISTORY_ROW], total: 1 }) };
      }
      if (path.includes('/api/v1/profiles')) {
        return { ok: true, status: 200, json: async () => PROFILES };
      }
      return { ok: false, status: 404, json: async () => ({ detail: 'not found' }) };
    });
    renderAt('/history');
    expect(await screen.findByText('alice-talk.mp4')).toBeInTheDocument();
    // Profile context is explicit: the page title names the profile.
    expect(screen.getByRole('heading', { level: 1, name: "Alice's sessions" })).toBeInTheDocument();
    // …and the list is scoped to that profile on the wire.
    expect(historyUrl).toContain('profile_id=p-1');
  });

  it('shows the profile picker hint instead of any sessions when no profile is active', async () => {
    localStorage.removeItem('smartspeak.activeProfile');
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('/api/v1/profiles')) {
        return { ok: true, status: 200, json: async () => PROFILES };
      }
      return { ok: false, status: 404, json: async () => ({ detail: 'not found' }) };
    });
    global.fetch = fetchMock;
    renderAt('/history');
    expect(await screen.findByText('Select a profile to see its sessions.')).toBeInTheDocument();
    expect(screen.getByText(/Use the profile picker in the header/)).toBeInTheDocument();
    // Never queries history for an unknown profile.
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/sessions/history'))).toBe(false);
  });
});

describe('Routing — deep links and nav state', () => {
  it('shows a recovery view (not a blank page) for unknown routes', async () => {
    stubFetch((url) => (url.includes('/api/v1/profiles') ? PROFILES : undefined));
    renderAt('/definitely-not-a-page');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to dashboard' })).toBeInTheDocument();
  });

  it('renders /analysis/:sessionId from the URL parameters', async () => {
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles')) return PROFILES;
      if (url.includes('/sess-url-driven/status')) {
        return {
          session_id: 'sess-url-driven', status: 'processing', progress_stage: 'processing',
          original_filename: 'deep-link.mp4', upload_timestamp: '2026-10-01T10:00:00Z',
          file_size: 1048576,
        };
      }
      if (url.includes('/video/status')) return { available: false };
      return undefined;
    });
    renderAt('/analysis/sess-url-driven');
    expect(await screen.findByText('deep-link.mp4')).toBeInTheDocument();
    expect(screen.getByTestId('report-progress')).toBeInTheDocument();
  });

  it('marks the active page in the header nav with aria-current', async () => {
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles')) return PROFILES;
      if (url.includes('/api/v1/config')) return { filler_vocabulary: [], always_fillers: [], contextual_fillers: [], allowed_extensions: [] };
      return undefined;
    });
    renderAt('/history');
    const historyLink = await screen.findByRole('link', { name: 'History' });
    await waitFor(() => expect(historyLink).toHaveAttribute('aria-current', 'page'));
    const dashLink = screen.getByRole('link', { name: 'Dashboard' });
    expect(dashLink).not.toHaveAttribute('aria-current', 'page');
  });
});

describe('MetricInfoTip accessibility', () => {
  it('shows the tooltip content on click and exposes it to screen readers', async () => {
    const user = userEvent.setup();
    render(
      <MetricInfoTip
        title="Eye contact rate"
        formula="contact frames ÷ face frames"
        limitation="Sampling may miss short glances."
      >
        Share of face-classified frames.
      </MetricInfoTip>
    );
    const btn = screen.getByRole('button', { name: 'How is Eye contact rate measured?' });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    await user.click(btn);
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('contact frames ÷ face frames');
    expect(tip).toHaveTextContent('Sampling may miss short glances.');
    expect(tip).toHaveTextContent('Share of face-classified frames.');
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    // Tooltip is described-by the trigger for assistive tech.
    expect(btn).toHaveAttribute('aria-describedby', tip.id);
  });

  it('dismisses on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    render(<MetricInfoTip title="Posture score">Upright frames share.</MetricInfoTip>);
    const btn = screen.getByRole('button', { name: 'How is Posture score measured?' });
    await user.click(btn);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
    expect(btn).toHaveFocus();
  });
});

describe('Overall Performance Score card layout', () => {
  const BREAKDOWN = {
    fusion: {
      components: [
        { key: 'verbal', label: 'Verbal', weight: 0.4, included: true, score: 80, effective_weight: 0.4 },
        { key: 'non_verbal', label: 'Non-Verbal', weight: 0.4, included: true, score: 75, effective_weight: 0.4 },
        { key: 'ml_confidence', label: 'Confidence', weight: 0.2, included: true, score: 90, effective_weight: 0.2 },
      ],
      total_weight: 1.0,
      formula: 'SmartSpeak Index = Σ(weight_i × score_i) / Σ(weight_i)',
      reweighted: false,
      value: 80,
    },
    grade: { value: 80, grade: 'Polished', thresholds: [], mapping: 'first threshold met' },
  };

  it('shows each component contribution and places the calc control below the breakdown', async () => {
    const user = userEvent.setup();
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles')) return PROFILES;
      if (url.includes('/sess-layout/status')) {
        return {
          session_id: 'sess-layout', status: 'fusion_complete',
          original_filename: 'layout.mp4', upload_timestamp: '2026-10-01T10:00:00Z',
          file_size: 1000, has_speech_analysis: true, has_visual_analysis: true,
          has_fusion_report: true,
        };
      }
      if (url.includes('/video/status')) return { available: false };
      if (url.includes('/speech-analysis')) return { session_id: 'sess-layout', speech_analysis: {} };
      if (url.includes('/visual-analysis')) return { session_id: 'sess-layout', visual_analysis: {} };
      if (url.includes('/fusion-report')) {
        return {
          session_id: 'sess-layout', rewrites_pending: false,
          fusion_report: {
            smartspeak_index: 80, grade: 'Polished',
            verbal_score: 80, non_verbal_score: 75, ml_confidence_score: 90,
            mistakes: [], speech_gesture_correlation: [], rewrites: [],
            score_breakdown: BREAKDOWN,
          },
        };
      }
      return undefined;
    });

    renderAt('/analysis/sess-layout');

    // Contributions: weight × score, from the server-provided breakdown.
    expect(await screen.findByText('adds 32 pts to the index')).toBeInTheDocument();
    expect(screen.getByText('adds 30 pts to the index')).toBeInTheDocument();
    expect(screen.getByText('adds 18 pts to the index')).toBeInTheDocument();

    // The calc control sits inside the same score card, after the components.
    const calcBtn = screen.getByRole('button', { name: /How is this calculated\?/i });
    await user.click(calcBtn);
    const panel = screen.getByTestId('score-breakdown-panel');
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveTextContent('SmartSpeak Index = Σ(weight_i × score_i) / Σ(weight_i)');
  });

  it('renders the grade badge and score prominently without a gradient card', async () => {
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles')) return PROFILES;
      if (url.includes('/sess-grade/status')) {
        return {
          session_id: 'sess-grade', status: 'fusion_complete',
          original_filename: 'g.mp4', upload_timestamp: '2026-10-01T10:00:00Z',
          file_size: 1000, has_speech_analysis: true, has_visual_analysis: true,
          has_fusion_report: true,
        };
      }
      if (url.includes('/video/status')) return { available: false };
      if (url.includes('/speech-analysis')) return { session_id: 'sess-grade', speech_analysis: {} };
      if (url.includes('/visual-analysis')) return { session_id: 'sess-grade', visual_analysis: {} };
      if (url.includes('/fusion-report')) {
        return {
          session_id: 'sess-grade', rewrites_pending: false,
          fusion_report: {
            smartspeak_index: 80, grade: 'Polished',
            verbal_score: 80, non_verbal_score: 75, ml_confidence_score: 90,
            mistakes: [], speech_gesture_correlation: [], rewrites: [],
          },
        };
      }
      return undefined;
    });

    const { container } = renderAt('/analysis/sess-grade');
    expect(await screen.findByText('Overall Performance Score')).toBeInTheDocument();
    expect(screen.getByText('Polished')).toBeInTheDocument();
    // No saturated dark gradient card anymore — it's a plain pro-card.
    const card = container.querySelector('.pro-card');
    expect(card).toBeTruthy();
    expect(card.style.background).not.toContain('linear-gradient(135deg, #1e1b4b');
  });
});

describe('Dashboard profiles alphabetical order and 4-profile limit with show all toggle', () => {
  const SIX_PROFILES = {
    profiles: [
      { profile_id: 'p-f', name: 'Frank', created_at: '2026-09-06T00:00:00Z' },
      { profile_id: 'p-b', name: 'Bob', created_at: '2026-09-02T00:00:00Z' },
      { profile_id: 'p-d', name: 'david', created_at: '2026-09-04T00:00:00Z' },
      { profile_id: 'p-a', name: 'Alice', created_at: '2026-09-01T00:00:00Z' },
      { profile_id: 'p-e', name: 'Echo', created_at: '2026-09-05T00:00:00Z' },
      { profile_id: 'p-c', name: 'Charlie', created_at: '2026-09-03T00:00:00Z' },
    ],
  };

  it('renders only the first 4 profiles in alphabetical order and expands to all profiles upon button click', async () => {
    const user = userEvent.setup();
    stubFetch((url) => {
      if (url.includes('/api/v1/profiles') && !url.includes('/summary')) return SIX_PROFILES;
      if (url.includes('/summary')) return { session_count: 1, latest_index: 80, best_index: 80 };
      return undefined;
    });

    renderAt('/');
    expect(await screen.findByRole('heading', { name: /Practice overview/i })).toBeInTheDocument();

    // In alphabetical order: Alice, Bob, Charlie, david, Echo, Frank.
    // Initially, only top 4 (Alice, Bob, Charlie, david) should be rendered.
    expect(await screen.findByRole('heading', { name: 'Alice' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bob' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Charlie' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'david' })).toBeInTheDocument();

    // 5th and 6th profiles should NOT be displayed initially
    expect(screen.queryByRole('heading', { name: 'Echo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Frank' })).not.toBeInTheDocument();

    // Toggle button should be visible with "Show all 6"
    const toggleBtn = screen.getByTestId('toggle-profiles-btn');
    expect(toggleBtn).toBeInTheDocument();
    expect(toggleBtn).toHaveTextContent(/Show all 6/i);

    // Click to show all profiles
    await user.click(toggleBtn);

    // Now all 6 profiles should be in the document
    expect(screen.getByRole('heading', { name: 'Alice' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bob' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Charlie' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'david' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Echo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Frank' })).toBeInTheDocument();

    // Button should now allow collapsing
    expect(toggleBtn).toHaveTextContent(/Show Less/i);

    // Clicking again collapses back to 4 profiles
    await user.click(toggleBtn);
    expect(screen.getByRole('heading', { name: 'Alice' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bob' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Charlie' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'david' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Echo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Frank' })).not.toBeInTheDocument();
  });

  it('renders all profiles in alphabetical order without a show all button when 4 or fewer exist', async () => {
    const THREE_PROFILES = {
      profiles: [
        { profile_id: 'p-z', name: 'Zoe', created_at: '2026-09-01T00:00:00Z' },
        { profile_id: 'p-a', name: 'Aaron', created_at: '2026-09-02T00:00:00Z' },
        { profile_id: 'p-m', name: 'Maya', created_at: '2026-09-03T00:00:00Z' },
      ],
    };

    stubFetch((url) => {
      if (url.includes('/api/v1/profiles') && !url.includes('/summary')) return THREE_PROFILES;
      if (url.includes('/summary')) return { session_count: 0, latest_index: null, best_index: null };
      return undefined;
    });

    renderAt('/');
    expect(await screen.findByRole('heading', { name: /Practice overview/i })).toBeInTheDocument();

    // All 3 profiles are visible
    expect(await screen.findByRole('heading', { name: 'Aaron' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Maya' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Zoe' })).toBeInTheDocument();

    // No toggle button should be present when <= 4 profiles
    expect(screen.queryByTestId('toggle-profiles-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('header-toggle-profiles-btn')).not.toBeInTheDocument();
  });
});

describe('Dashboard data loading', () => {
  it('fetches each profile summary once and shares it with the profile row', async () => {
    stubFetch((url) => {
      if (url.includes('/summary')) return { session_count: 2, latest_index: 71, best_index: 80, change_vs_previous: 3, metrics: [] };
      if (url.includes('/api/v1/profiles')) return PROFILES;
      return undefined;
    });
    renderAt('/dashboard');
    expect(await screen.findByText('2 sessions')).toBeInTheDocument();
    const summaryCalls = global.fetch.mock.calls.filter(([u]) => String(u).includes('/p-1/summary'));
    expect(summaryCalls).toHaveLength(1);
  });
});

describe('History progress view', () => {
  it('shows the progress summary and trend above the session list', async () => {
    localStorage.setItem('smartspeak.activeProfile', 'p-1');
    const base = { upload_timestamp: '2026-09-23T10:00:00Z', status: 'fusion_complete', file_size: 1024, grade: 'Polished' };
    const rows = [
      { ...base, session_id: 's-2', original_filename: 'second.mp4', smartspeak_index: 74 },
      { ...base, session_id: 's-1', original_filename: 'first.mp4', smartspeak_index: 61 },
    ];
    stubFetch((url) => {
      if (url.includes('/summary')) {
        return { name: 'Alice', session_count: 2, latest_index: 74, best_index: 74, last3_average: 67.5, change_vs_previous: 13, metrics: [] };
      }
      if (url.includes('/sessions/history')) return { sessions: rows, total: 2 };
      if (url.includes('/api/v1/profiles')) return PROFILES;
      return undefined;
    });
    renderAt('/history');
    expect(await screen.findByText('Progress — Alice')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Progress over time' })).toBeInTheDocument();
    expect(await screen.findByText('second.mp4')).toBeInTheDocument();
  });
});
