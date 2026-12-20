import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, within } from '@testing-library/react';
import { StatusTracker } from '../components/StatusTracker';

/**
 * Session isolation + report-fetch policy regressions (A2/A4).
 *
 * These tests prove that:
 *  1. Switching from Session A to Session B never displays A's report —
 *     even when A's response lands after B's (keyed switch AND
 *     session-id guard for an unkeyed prop change).
 *  2. The fusion report is fetched only after fusion_complete (never
 *     computed/fetched by the client ahead of time).
 *  3. A session stuck at ready_for_fusion triggers exactly one POST /fuse
 *     background retry after a grace period.
 *  4. Completed report/analysis fetches are not duplicated across polls.
 *  5. Background rewrites flagged as pending are picked up by a bounded
 *     re-fetch, then polling stops.
 */

function jsonRes(payload, ok = true, status = 200) {
  return { ok, status, json: () => Promise.resolve(payload) };
}

const MINIMAL_STATUS = {
  status: 'fusion_complete',
  original_filename: 'take.mp4',
  upload_timestamp: '2026-10-01T10:00:00Z',
  file_size: 1048576,
  content_type: 'video/mp4',
  has_speech_analysis: true,
  has_visual_analysis: true,
  has_fusion_report: true,
};

function statusFor(sessionId, overrides = {}) {
  return { ...MINIMAL_STATUS, session_id: sessionId, ...overrides };
}

function reportFor(sessionId, index, grade) {
  return {
    session_id: sessionId,
    status: 'fusion_complete',
    fusion_report: {
      smartspeak_index: index,
      grade,
      verbal_score: index,
      non_verbal_score: index,
      ml_confidence_score: index,
      mistakes: [],
      speech_gesture_correlation: [],
      rewrites: [],
    },
    rewrites_pending: false,
  };
}

/** Holds selected responses until the test resolves them (slow request). */
function makeHeldFetch(heldKeys) {
  const pending = {}; // key -> resolver fn
  const fetchMock = vi.fn((url) => {
    const path = String(url);
    for (const key of heldKeys) {
      if (path.includes(key)) {
        return new Promise((resolve) => {
          pending[key] = (payload) => resolve(jsonRes(payload));
        });
      }
    }
    if (path.includes('/video/status')) return Promise.resolve(jsonRes({ available: false }));
    if (path.includes('/speech-analysis')) {
      return Promise.resolve(jsonRes({ session_id: 'x', status: 'fusion_complete', speech_analysis: {} }));
    }
    if (path.includes('/visual-analysis')) {
      return Promise.resolve(jsonRes({ session_id: 'x', status: 'fusion_complete', visual_analysis: {} }));
    }
    return new Promise(() => { /* intentionally never resolves */ });
  });
  return { fetchMock, pending };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Session switch race conditions', () => {
  it('keyed switch: never shows Session A data once Session B is active', async () => {
    const { fetchMock, pending } = makeHeldFetch(['/sess-A/status', '/sess-A/fusion-report']);
    // B responds immediately with its own report.
    fetchMock.mockImplementation((url) => {
      const path = String(url);
      if (path.includes('/sess-A/status')) {
        return new Promise((resolve) => { pending['/sess-A/status'] = (p) => resolve(jsonRes(p)); });
      }
      if (path.includes('/sess-A/fusion-report')) {
        return new Promise((resolve) => { pending['/sess-A/fusion-report'] = (p) => resolve(jsonRes(p)); });
      }
      if (path.includes('/sess-B/status')) return Promise.resolve(jsonRes(statusFor('sess-B')));
      if (path.includes('/sess-B/fusion-report')) return Promise.resolve(jsonRes(reportFor('sess-B', 91, 'Executive')));
      if (path.includes('/video/status')) return Promise.resolve(jsonRes({ available: false }));
      if (path.includes('/speech-analysis')) return Promise.resolve(jsonRes({ session_id: 'sess-B', status: 'fusion_complete', speech_analysis: {} }));
      if (path.includes('/visual-analysis')) return Promise.resolve(jsonRes({ session_id: 'sess-B', status: 'fusion_complete', visual_analysis: {} }));
      return new Promise(() => {});
    });
    global.fetch = fetchMock;

    // App renders <StatusTracker key={currentSessionId} sessionId={...} />.
    const { rerender } = render(<StatusTracker key="sess-A" sessionId="sess-A" onReset={() => {}} />);

    // A's status lands, which kicks off A's report fetch — now held.
    await act(async () => { pending['/sess-A/status'](statusFor('sess-A')); });

    // Switch to B (remount via key, exactly like App does).
    rerender(<StatusTracker key="sess-B" sessionId="sess-B" onReset={() => {}} />);
    expect(await screen.findByText('91')).toBeInTheDocument(); // B's score

    // A's slow report arrives late — it must never render.
    await act(async () => { pending['/sess-A/fusion-report'](reportFor('sess-A', 41, 'Competent')); });
    expect(screen.queryByText('41')).not.toBeInTheDocument();
    expect(screen.getByText('91')).toBeInTheDocument();
  });

  it('session-id guard: drops a stale response after an unkeyed prop change', async () => {
    const { fetchMock, pending } = makeHeldFetch(['/sess-A/fusion-report']);
    fetchMock.mockImplementation((url) => {
      const path = String(url);
      if (path.includes('/sess-A/status')) return Promise.resolve(jsonRes(statusFor('sess-A')));
      if (path.includes('/sess-A/fusion-report')) {
        return new Promise((resolve) => { pending['/sess-A/fusion-report'] = (p) => resolve(jsonRes(p)); });
      }
      if (path.includes('/sess-B/status')) return Promise.resolve(jsonRes(statusFor('sess-B')));
      if (path.includes('/sess-B/fusion-report')) return Promise.resolve(jsonRes(reportFor('sess-B', 91, 'Executive')));
      if (path.includes('/video/status')) return Promise.resolve(jsonRes({ available: false }));
      if (path.includes('/speech-analysis')) return Promise.resolve(jsonRes({ session_id: path.split('/')[4], status: 'fusion_complete', speech_analysis: {} }));
      if (path.includes('/visual-analysis')) return Promise.resolve(jsonRes({ session_id: path.split('/')[4], status: 'fusion_complete', visual_analysis: {} }));
      return new Promise(() => {});
    });
    global.fetch = fetchMock;

    // Same component instance, sessionId prop changes (no key).
    const { rerender } = render(<StatusTracker sessionId="sess-A" onReset={() => {}} />);
    await act(async () => {}); // flush A's status + held report fetch
    expect(pending['/sess-A/fusion-report']).toBeDefined();

    rerender(<StatusTracker sessionId="sess-B" onReset={() => {}} />);
    expect(await screen.findByText('91')).toBeInTheDocument();

    await act(async () => { pending['/sess-A/fusion-report'](reportFor('sess-A', 41, 'Competent')); });
    expect(screen.queryByText('41')).not.toBeInTheDocument();
  });

  it('reset: switching sessions clears the previous report immediately (loading state)', async () => {
    const { fetchMock, pending } = makeHeldFetch([]);
    fetchMock.mockImplementation((url) => {
      const path = String(url);
      if (path.includes('/sess-A/')) {
        return new Promise((resolve) => {
          pending[path] = (p) => resolve(jsonRes(p));
        });
      }
      return new Promise(() => {}); // B never answers — stays in loading state
    });
    global.fetch = fetchMock;

    const { rerender } = render(<StatusTracker key="sess-A" sessionId="sess-A" onReset={() => {}} />);
    await act(async () => {
      pending['/api/v1/sessions/sess-A/status'](statusFor('sess-A'));
    });
    await act(async () => {
      pending['/api/v1/sessions/sess-A/fusion-report'](reportFor('sess-A', 41, 'Competent'));
      pending['/api/v1/sessions/sess-A/speech-analysis']({ session_id: 'sess-A', speech_analysis: {} });
      pending['/api/v1/sessions/sess-A/visual-analysis']({ session_id: 'sess-A', visual_analysis: {} });
    });
    expect(screen.getByText('41')).toBeInTheDocument();

    // Switch: stale score must vanish instantly, replaced by the loader.
    rerender(<StatusTracker key="sess-B" sessionId="sess-B" onReset={() => {}} />);
    expect(screen.queryByText('41')).not.toBeInTheDocument();
    expect(screen.getByText(/Loading your report/)).toBeInTheDocument();
  });
});

describe('Report fetch policy (A4.5/4.6)', () => {
  let statusCall;

  function policyFetch(statusSequence) {
    statusCall = 0;
    return vi.fn((url) => {
      const path = String(url);
      if (path.includes('/fuse')) {
        return Promise.resolve(jsonRes({ session_id: 's1', status: 'processing' }));
      }
      if (path.includes('/status') && !path.includes('/video/status')) {
        const idx = Math.min(statusCall, statusSequence.length - 1);
        statusCall += 1;
        return Promise.resolve(jsonRes(statusSequence[idx]));
      }
      if (path.includes('/fusion-report')) return Promise.resolve(jsonRes(reportFor('s1', 75, 'Polished')));
      if (path.includes('/video/status')) return Promise.resolve(jsonRes({ available: false }));
      if (path.includes('/speech-analysis')) return Promise.resolve(jsonRes({ session_id: 's1', status: 'fusion_complete', speech_analysis: {} }));
      if (path.includes('/visual-analysis')) return Promise.resolve(jsonRes({ session_id: 's1', status: 'fusion_complete', visual_analysis: {} }));
      return new Promise(() => {});
    });
  }

  const readyStatus = statusFor('s1', {
    status: 'ready_for_fusion',
    has_fusion_report: false,
  });

  it('does not fetch the report while ready_for_fusion; retries fusion exactly once when stuck', async () => {
    vi.useFakeTimers();
    const fetchMock = policyFetch([readyStatus]); // stays ready forever
    global.fetch = fetchMock;

    render(<StatusTracker sessionId="s1" onReset={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    // Gating: no report fetch before completion.
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/fusion-report'))).toHaveLength(0);
    // Within the grace period the background auto-chain is still trusted.
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/fuse'))).toHaveLength(0);

    // Past the grace period with no completion → exactly one POST /fuse.
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    const fuseCalls = fetchMock.mock.calls.filter(([u, init]) =>
      String(u).includes('/fuse') && init?.method === 'POST');
    expect(fuseCalls).toHaveLength(1);

    // Still stuck → never stacks duplicate retries.
    await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
    expect(fetchMock.mock.calls.filter(([u, init]) =>
      String(u).includes('/fuse') && init?.method === 'POST')).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/fusion-report'))).toHaveLength(0);
  });

  it('says the score is still being calculated until the report exists', async () => {
    vi.useFakeTimers();
    global.fetch = policyFetch([readyStatus, statusFor('s1')]);

    render(<StatusTracker sessionId="s1" onReset={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByTestId('report-progress')).toHaveTextContent('Calculating your score and notes');

    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(screen.queryByTestId('report-progress')).not.toBeInTheDocument();
  });

  it('shows nothing but progress until the whole report, rewrites included, is ready', async () => {
    vi.useFakeTimers();
    const base = policyFetch([readyStatus, statusFor('s1')]);
    let pending = true;
    global.fetch = vi.fn((url, init) => (String(url).includes('/fusion-report')
      ? Promise.resolve(jsonRes({ ...reportFor('s1', 75, 'Polished'), rewrites_pending: pending }))
      : base(url, init)));

    render(<StatusTracker sessionId="s1" onReset={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    // Speech and video are done, but nothing is shown on its own.
    expect(screen.queryByLabelText('Session details')).not.toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(screen.getByTestId('report-progress')).toHaveTextContent('Writing suggested rewrites');
    expect(screen.queryByText('75')).not.toBeInTheDocument();

    pending = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(screen.queryByTestId('report-progress')).not.toBeInTheDocument();
    expect(screen.getByText('75')).toBeInTheDocument();
    expect(screen.getByLabelText('Session details')).toBeInTheDocument();
  });

  it('opens a finished report at once even if rewrites are still pending', async () => {
    vi.useFakeTimers();
    const base = policyFetch([statusFor('s1')]);
    global.fetch = vi.fn((url, init) => (String(url).includes('/fusion-report')
      ? Promise.resolve(jsonRes({ ...reportFor('s1', 75, 'Polished'), rewrites_pending: true }))
      : base(url, init)));

    render(<StatusTracker sessionId="s1" onReset={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(screen.getByText('75')).toBeInTheDocument();
  });

  it('shows a failure, not endless progress, when one analysis failed', async () => {
    vi.useFakeTimers();
    global.fetch = policyFetch([statusFor('s1', {
      status: 'visual_analysis_complete', has_fusion_report: false, error_reason: 'Speech Analysis Error: boom',
    })]);

    render(<StatusTracker sessionId="s1" onReset={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByText(/Speech Analysis Error: boom/)).toBeInTheDocument();
    expect(screen.queryByTestId('report-progress')).not.toBeInTheDocument();
  });

  it('fetches the report only after fusion_complete, exactly once', async () => {
    vi.useFakeTimers();
    const fetchMock = policyFetch([readyStatus, readyStatus, statusFor('s1')]);
    global.fetch = fetchMock;

    render(<StatusTracker sessionId="s1" onReset={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/fusion-report'))).toHaveLength(0);

    // t+2s: still ready
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/fusion-report'))).toHaveLength(0);

    // t+4s: complete → the single report fetch happens
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/fusion-report'))).toHaveLength(1);
    expect(screen.getByText('75')).toBeInTheDocument();

    // Further polling never duplicates the completed fetches.
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/fusion-report'))).toHaveLength(1);
    // Analysis fetches are deduped: exactly one successful fetch each.
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/speech-analysis'))).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/visual-analysis'))).toHaveLength(1);
  });

  it('re-fetches the report while rewrites are pending, then stops', async () => {
    vi.useFakeTimers();
    let fusionCalls = 0;
    const fetchMock = vi.fn((url) => {
      const path = String(url);
      if (path.includes('/status') && !path.includes('/video/status')) {
        return Promise.resolve(jsonRes(statusFor('s1')));
      }
      if (path.includes('/fusion-report')) {
        fusionCalls += 1;
        const first = fusionCalls === 1;
        return Promise.resolve({
          ...jsonRes({
            session_id: 's1',
            status: 'fusion_complete',
            fusion_report: {
              smartspeak_index: 75,
              grade: 'Polished',
              verbal_score: 75,
              non_verbal_score: 75,
              ml_confidence_score: 75,
              mistakes: [],
              rewrites: first ? [] : [{ original_segment: 'um hi', rewritten_segment: 'Hi.', mistake_type: 'filler_word', timestamp: 1 }],
            },
            rewrites_pending: first,
          }),
        });
      }
      if (path.includes('/video/status')) return Promise.resolve(jsonRes({ available: false }));
      if (path.includes('/speech-analysis')) return Promise.resolve(jsonRes({ session_id: 's1', status: 'fusion_complete', speech_analysis: {} }));
      if (path.includes('/visual-analysis')) return Promise.resolve(jsonRes({ session_id: 's1', status: 'fusion_complete', visual_analysis: {} }));
      return new Promise(() => {});
    });
    global.fetch = fetchMock;

    render(<StatusTracker sessionId="s1" onReset={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(fusionCalls).toBe(1); // served with rewrites_pending

    // One bounded re-fetch after the rewrite poll interval.
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(fusionCalls).toBe(2);

    // Pending flag cleared → no further report polling.
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(fusionCalls).toBe(2);
  });

  it('stops polling and offers a way out when the restored session is gone (404)', async () => {
    const fetchMock = vi.fn((url) => {
      const path = String(url);
      if (path.includes('/status')) {
        return Promise.resolve(jsonRes({ detail: "Session with ID 'gone' was not found." }, false, 404));
      }
      return new Promise(() => {});
    });
    global.fetch = fetchMock;

    render(<StatusTracker sessionId="gone" onReset={() => {}} />);
    expect(await screen.findByText('Session not found:')).toBeInTheDocument();
    // The alert (not the header button) offers the way out.
    const alertBox = screen.getByRole('alert');
    expect(within(alertBox).getByRole('button', { name: /Upload Another Video/i })).toBeInTheDocument();
    expect(screen.queryByText(/retrying automatically/)).not.toBeInTheDocument();

    const before = fetchMock.mock.calls.length;
    await new Promise((r) => setTimeout(r, 2300));
    expect(fetchMock.mock.calls.length).toBe(before); // polling stopped
  }, 10000);
});
