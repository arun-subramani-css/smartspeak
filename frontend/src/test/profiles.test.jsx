import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Header } from '../components/Header';
import { ProfileProvider } from '../ProfileContext';
import { RecentReports } from '../components/RecentReports';
import { ScoreTrendChart } from '../components/ScoreTrendChart';
import { VideoUploader } from '../components/VideoUploader';
import { PhonePairPanel } from '../components/PhonePairPanel';
import { Scoreboard } from '../components/Scoreboard';
import { ProfileProgress } from '../components/ProfileProgress';
import { PreviousSessionStrip } from '../components/PreviousSessionStrip';

/**
 * Person-profile regressions (Phase D/E/H):
 *  - picker lists/switches/creates/renames/deletes (delete moves sessions to
 *    Unassigned — approved policy B)
 *  - invalid persisted profile ids recover gracefully (never reassigned to an
 *    arbitrary profile)
 *  - person-data views are scoped by the active profile and never show the
 *    previous profile's rows while switching
 *  - uploads and phone pairing carry the active profile to the backend
 */

const ALICE = { profile_id: 'p-alice', name: 'Alice', created_at: '2026-09-01T00:00:00Z' };
const BOB = { profile_id: 'p-bob', name: 'Bob', created_at: '2026-09-02T00:00:00Z' };
const UNASSIGNED = { profile_id: 'p-un', name: 'Unassigned', created_at: '2026-09-01T00:00:00Z' };

function ok(payload, status = 200) {
  return { ok: true, status, json: async () => payload };
}

/** In-memory profile "server" with call capture. */
function makeProfileServer(initial) {
  const state = { profiles: [...initial] };
  const calls = [];
  const fetchMock = vi.fn(async (url, init = {}) => {
    const path = String(url);
    const method = (init.method || 'GET').toUpperCase();
    calls.push({ path, method, body: init.body });
    if (path === '/api/v1/profiles' && method === 'GET') {
      return ok({ profiles: state.profiles, total: state.profiles.length });
    }
    if (path === '/api/v1/profiles' && method === 'POST') {
      const { name } = JSON.parse(init.body);
      const created = { profile_id: `p-${name.toLowerCase()}`, name, created_at: new Date().toISOString() };
      state.profiles.push(created);
      return ok(created, 201);
    }
    const m = path.match(/^\/api\/v1\/profiles\/(.+)$/);
    if (m && method === 'PATCH') {
      const { name } = JSON.parse(init.body);
      const prof = state.profiles.find((p) => p.profile_id === m[1]);
      prof.name = name;
      return ok(prof);
    }
    if (m && method === 'DELETE') {
      state.profiles = state.profiles.filter((p) => p.profile_id !== m[1]);
      return ok({
        profile_id: m[1],
        status: 'deleted',
        reassigned_sessions: 2,
        unassigned_profile_id: UNASSIGNED.profile_id,
      });
    }
    return { ok: false, status: 404, json: async () => ({ detail: 'no route' }) };
  });
  return { fetchMock, state, calls };
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

function renderHeader(initialProfiles) {
  const server = makeProfileServer(initialProfiles);
  global.fetch = server.fetchMock;
  // Header now uses react-router NavLink/Link (PHASE 5), so it needs a
  // router context in tests.
  render(<MemoryRouter><ProfileProvider><Header /></ProfileProvider></MemoryRouter>);
  return server;
}

const openPicker = async (user) => {
  await user.click(await screen.findByRole('button', { name: 'Switch profile' }));
  return screen.getByRole('menu', { name: 'Profiles' });
};

// --------------------------------------------------------------------------- //
// H — profile picker
// --------------------------------------------------------------------------- //

describe('Profile picker', () => {
  it('lists profiles and switches the active profile', async () => {
    localStorage.setItem('smartspeak.activeProfile', ALICE.profile_id);
    renderHeader([ALICE, BOB]);
    const user = userEvent.setup();

    expect(await screen.findByRole('button', { name: 'Switch profile' })).toHaveTextContent('Alice');
    const menu = await openPicker(user);
    const bobItem = within(menu).getByRole('menuitemradio', { name: 'Bob' });
    expect(within(menu).getByRole('menuitemradio', { name: 'Alice' })).toBeInTheDocument();

    await user.click(bobItem);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Switch profile' })).toHaveTextContent('Bob'));
    expect(localStorage.getItem('smartspeak.activeProfile')).toBe(BOB.profile_id);
  });

  it('creates a profile with the typed name and activates it', async () => {
    const server = renderHeader([]);
    const user = userEvent.setup();

    const menu = await openPicker(user);
    expect(within(menu).getByText(/No profiles yet/)).toBeInTheDocument();

    await user.click(within(menu).getByRole('button', { name: 'New profile' }));
    await user.type(screen.getByPlaceholderText('e.g. Priya'), 'Priya');
    await user.click(screen.getByRole('button', { name: 'Create profile' }));

    await waitFor(() => {
      const post = server.calls.find((c) => c.method === 'POST' && c.path === '/api/v1/profiles');
      expect(post).toBeDefined();
      expect(JSON.parse(post.body)).toEqual({ name: 'Priya' });
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Switch profile' })).toHaveTextContent('Priya'));
    expect(localStorage.getItem('smartspeak.activeProfile')).toBe('p-priya');
  });

  it('rejects a duplicate name with the server message instead of closing', async () => {
    localStorage.setItem('smartspeak.activeProfile', ALICE.profile_id);
    const server = makeProfileServer([ALICE]);
    server.fetchMock = vi.fn(async (url, init = {}) => {
      const path = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (path === '/api/v1/profiles' && method === 'GET') {
        return ok({ profiles: server.state.profiles, total: 1 });
      }
      if (path === '/api/v1/profiles' && method === 'POST') {
        return { ok: false, status: 409, json: async () => ({ detail: 'A profile named "Alice" already exists. Choose a different name.' }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    global.fetch = server.fetchMock;
    render(<MemoryRouter><ProfileProvider><Header /></ProfileProvider></MemoryRouter>);
    const user = userEvent.setup();

    const menu = await openPicker(user);
    await user.click(within(menu).getByRole('button', { name: 'New profile' }));
    await user.type(screen.getByPlaceholderText('e.g. Priya'), 'Alice');
    await user.click(screen.getByRole('button', { name: 'Create profile' }));

    expect(await screen.findByText(/already exists/)).toBeInTheDocument();
    // Panel stays open for correction; the active profile is unchanged.
    expect(screen.getByRole('menu', { name: 'Profiles' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch profile' })).toHaveTextContent('Alice');
  });

  it('renames the active profile through PATCH', async () => {
    localStorage.setItem('smartspeak.activeProfile', ALICE.profile_id);
    const server = renderHeader([ALICE]);
    const user = userEvent.setup();

    const menu = await openPicker(user);
    await user.click(within(menu).getByRole('button', { name: 'Rename profile' }));
    const input = screen.getByDisplayValue('Alice');
    await user.clear(input);
    await user.type(input, 'Alicia');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() => {
      const patch = server.calls.find((c) => c.method === 'PATCH' && c.path === `/api/v1/profiles/${ALICE.profile_id}`);
      expect(patch).toBeDefined();
      expect(JSON.parse(patch.body)).toEqual({ name: 'Alicia' });
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Switch profile' })).toHaveTextContent('Alicia'));
  });

  it('deletes with confirmation and lands on Unassigned (sessions preserved)', async () => {
    localStorage.setItem('smartspeak.activeProfile', ALICE.profile_id);
    const server = renderHeader([ALICE, UNASSIGNED]);
    const user = userEvent.setup();

    const menu = await openPicker(user);
    await user.click(within(menu).getByRole('button', { name: 'Delete profile' }));

    // Confirmation spells out the approved policy before anything happens.
    const confirmText = screen.getByText(/Its sessions move to/);
    expect(confirmText).toHaveTextContent('Unassigned');

    await user.click(screen.getByRole('button', { name: 'Delete anyway' }));

    await waitFor(() => {
      const del = server.calls.find((c) => c.method === 'DELETE' && c.path === `/api/v1/profiles/${ALICE.profile_id}`);
      expect(del).toBeDefined();
    });
    // The active profile follows its (preserved) sessions into Unassigned.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Switch profile' })).toHaveTextContent('Unassigned'));
    expect(localStorage.getItem('smartspeak.activeProfile')).toBe(UNASSIGNED.profile_id);
  });

  it('recovers gracefully from a stale persisted profile id', async () => {
    localStorage.setItem('smartspeak.activeProfile', 'ghost-profile');
    renderHeader([ALICE, BOB]);

    // Cleared, never silently reassigned to an arbitrary profile.
    await waitFor(() => expect(localStorage.getItem('smartspeak.activeProfile')).toBeNull());
    expect(await screen.findByRole('button', { name: 'Switch profile' }))
      .toHaveTextContent('Select profile');
  });

  it('blocks rename/delete for the reserved Unassigned profile', async () => {
    localStorage.setItem('smartspeak.activeProfile', UNASSIGNED.profile_id);
    renderHeader([UNASSIGNED]);
    const user = userEvent.setup();

    const menu = await openPicker(user);
    expect(within(menu).getByRole('button', { name: 'Rename profile' })).toBeDisabled();
    expect(within(menu).getByRole('button', { name: 'Delete profile' })).toBeDisabled();
  });
});

// --------------------------------------------------------------------------- //
// E/H — profile-scoped person-data views
// --------------------------------------------------------------------------- //

describe('Profile-scoped views', () => {
  const row = (id, name) => ({
    session_id: id,
    original_filename: name,
    upload_timestamp: '2026-09-23T10:00:00Z',
    status: 'fusion_complete',
    file_size: 1024,
    smartspeak_index: 72,
    grade: 'Polished',
  });

  it('scopes Recent Reports to the active profile', async () => {
    const fetchMock = vi.fn(async (url) => {
      const path = String(url);
      if (path.includes('/history')) {
        return ok({ sessions: [row('s-alice', 'alice-talk.mp4')], total: 1 });
      }
      return ok({});
    });
    global.fetch = fetchMock;
    render(<RecentReports profileId="p-alice" onOpenSession={() => {}} />);

    expect(await screen.findByText('alice-talk.mp4')).toBeInTheDocument();
    const historyCall = fetchMock.mock.calls.find(([u]) => String(u).includes('/history'));
    expect(String(historyCall[0])).toContain('profile_id=p-alice');
  });

  it('renders nothing and never queries when no profile is active', async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock;
    const { container } = render(<RecentReports profileId={null} onOpenSession={() => {}} />);
    await waitFor(() => expect(container.firstChild).toBeNull());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never shows the previous profile rows while switching profiles', async () => {
    const pendingBob = {};
    const fetchMock = vi.fn((url) => {
      const path = String(url);
      if (path.includes('profile_id=p-alice')) {
        return Promise.resolve(ok({ sessions: [row('s-alice', 'alice-talk.mp4')], total: 1 }));
      }
      if (path.includes('profile_id=p-bob')) {
        return new Promise((resolve) => { pendingBob.resolve = resolve; });
      }
      return Promise.resolve(ok({ sessions: [], total: 0 }));
    });
    global.fetch = fetchMock;

    const { rerender } = render(<RecentReports profileId="p-alice" onOpenSession={() => {}} />);
    expect(await screen.findByText('alice-talk.mp4')).toBeInTheDocument();

    // Switch: old rows disappear immediately while the new list loads.
    rerender(<RecentReports profileId="p-bob" onOpenSession={() => {}} />);
    expect(screen.queryByText('alice-talk.mp4')).not.toBeInTheDocument();

    pendingBob.resolve(ok({ sessions: [row('s-bob', 'bob-talk.mov')], total: 1 }));
    expect(await screen.findByText('bob-talk.mov')).toBeInTheDocument();
    expect(screen.queryByText('alice-talk.mp4')).not.toBeInTheDocument();
  });

  it('scopes the progress trend to the active profile', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('/history')) return ok({ sessions: [], total: 0 });
      return ok({});
    });
    global.fetch = fetchMock;
    render(<ScoreTrendChart profileId="p-alice" />);
    await waitFor(() => {
      const historyCall = fetchMock.mock.calls.find(([u]) => String(u).includes('/history'));
      expect(historyCall).toBeDefined();
      expect(String(historyCall[0])).toContain('profile_id=p-alice');
    });
  });
});

// --------------------------------------------------------------------------- //
// Uploads & pairing carry the profile
// --------------------------------------------------------------------------- //

describe('Profile assignment on ingest', () => {
  it('attaches profile_id to the upload form data', async () => {
    let capturedBody = null;
    class MockXHR {
      constructor() { this.upload = {}; }
      open() {}
      send(body) {
        capturedBody = body;
        this.status = 201;
        this.responseText = JSON.stringify({ session_id: 's-profile-1' });
        this.onload?.();
      }
    }
    const originalXHR = global.XMLHttpRequest;
    global.XMLHttpRequest = MockXHR;
    try {
      render(<VideoUploader onUploadSuccess={() => {}} profileId="p-alice" />);
      const file = new File([new Uint8Array(64)], 'take.mp4', { type: 'video/mp4' });
      fireEvent.drop(screen.getByRole('button', { name: /drag and drop/i }), { dataTransfer: { files: [file] } });
      await userEvent.click(screen.getByRole('button', { name: /start analysis/i }));
      await waitFor(() => expect(capturedBody).toBeTruthy());
      expect(capturedBody.get('profile_id')).toBe('p-alice');
      expect(capturedBody.get('video')).toBeTruthy();
    } finally {
      global.XMLHttpRequest = originalXHR;
    }
  });

  it('blocks the upload when no profile is chosen (Part 1: profile required)', async () => {
    // PART 1 makes the profile selector required, so the frontend no longer
    // sends profile-less uploads at all. The server-side Unassigned fallback
    // for old clients is covered by the backend test
    // test_upload_without_profile_lands_in_unassigned.
    let xhrSent = false;
    class MockXHR {
      constructor() { this.upload = {}; }
      open() {}
      send() { xhrSent = true; }
    }
    const originalXHR = global.XMLHttpRequest;
    global.XMLHttpRequest = MockXHR;
    try {
      render(<VideoUploader onUploadSuccess={() => {}} />);
      const file = new File([new Uint8Array(64)], 'take.mp4', { type: 'video/mp4' });
      fireEvent.drop(screen.getByRole('button', { name: /drag and drop/i }), { dataTransfer: { files: [file] } });
      const cta = screen.getByRole('button', { name: /start analysis/i });
      expect(cta).toBeDisabled();
      fireEvent.click(cta);
      await new Promise((r) => setTimeout(r, 0));
      expect(xhrSent).toBe(false);
    } finally {
      global.XMLHttpRequest = originalXHR;
    }
  });

  it('creates the pairing token scoped to the active profile', async () => {
    const fetchMock = vi.fn(async (url, init = {}) => {
      const path = String(url);
      if (path === '/api/v1/pairing' && init.method === 'POST') {
        return ok({ token: 'tok-p', phone_url: 'http://192.168.1.7:5173/pair/tok-p', expires_in: 600, status: 'waiting' }, 201);
      }
      if (path.startsWith('/api/v1/pairing/tok-p')) return ok({ status: 'waiting' });
      return { ok: false, status: 404, json: async () => ({}) };
    });
    global.fetch = fetchMock;
    render(<PhonePairPanel onSessionReady={() => {}} profileId="p-alice" pollIntervalMs={100000} />);

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(([u, init]) => String(u) === '/api/v1/pairing' && init?.method === 'POST');
      expect(post).toBeDefined();
      expect(JSON.parse(post[1].body)).toEqual({ profile_id: 'p-alice' });
    });
  });
});

// --------------------------------------------------------------------------- //
// PART 1 — required profile selector on every ingest flow
// --------------------------------------------------------------------------- //

describe('Required profile selector', () => {
  it('defaults to the last-used profile and never offers Unassigned', async () => {
    localStorage.setItem('smartspeak.activeProfile', BOB.profile_id);
    const server = makeProfileServer([ALICE, BOB, UNASSIGNED]);
    global.fetch = server.fetchMock;
    render(<ProfileProvider><VideoUploader onUploadSuccess={() => {}} /></ProfileProvider>);

    const select = await screen.findByLabelText('Profile for this recording');
    expect(select).toHaveValue(BOB.profile_id); // last-used default
    expect(screen.queryByRole('option', { name: 'Unassigned' })).not.toBeInTheDocument();
  });

  it('blocks Start Analysis until a profile is selected, then enables it', async () => {
    const server = makeProfileServer([ALICE]);
    global.fetch = server.fetchMock;
    render(<ProfileProvider><VideoUploader onUploadSuccess={() => {}} /></ProfileProvider>);

    const select = await screen.findByLabelText('Profile for this recording');
    expect(select).toHaveValue('');

    const file = new File([new Uint8Array(64)], 'take.mp4', { type: 'video/mp4' });
    fireEvent.drop(screen.getByRole('button', { name: /drag and drop/i }), { dataTransfer: { files: [file] } });
    expect(screen.getByRole('button', { name: /start analysis/i })).toBeDisabled();

    fireEvent.change(select, { target: { value: ALICE.profile_id } });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /start analysis/i })).toBeEnabled());
    expect(localStorage.getItem('smartspeak.activeProfile')).toBe(ALICE.profile_id);
  });

  it('creates a profile inline and makes it the active choice', async () => {
    const server = makeProfileServer([ALICE]);
    global.fetch = server.fetchMock;
    render(<ProfileProvider><VideoUploader onUploadSuccess={() => {}} /></ProfileProvider>);
    const user = userEvent.setup();

    await screen.findByLabelText('Profile for this recording');
    await user.click(screen.getByRole('button', { name: 'Create new profile' }));
    await user.type(screen.getByLabelText('New profile name'), 'Cara');
    await user.click(screen.getByRole('button', { name: 'Create profile' }));

    await waitFor(() => {
      const post = server.calls.find((c) => c.method === 'POST' && c.path === '/api/v1/profiles');
      expect(post).toBeDefined();
      expect(JSON.parse(post.body)).toEqual({ name: 'Cara' });
    });
    await waitFor(() =>
      expect(screen.getByLabelText('Profile for this recording')).toHaveValue('p-cara'));
    expect(localStorage.getItem('smartspeak.activeProfile')).toBe('p-cara');
  });

  it('refuses to mint a pairing token without a chosen profile', async () => {
    const server = makeProfileServer([ALICE]);
    global.fetch = server.fetchMock;
    render(<ProfileProvider><VideoUploader onUploadSuccess={() => {}} /></ProfileProvider>);
    const user = userEvent.setup();

    await screen.findByLabelText('Profile for this recording');
    await user.click(screen.getByRole('button', { name: /practice now/i }));

    // jsdom has no mediaDevices, so practice auto-switches to the phone
    // panel — without a profile it must show the hint instead of pairing.
    expect(await screen.findByText(/Choose a profile above to practice/)).toBeInTheDocument();
    expect(server.calls.filter((c) => c.path === '/api/v1/pairing')).toHaveLength(0);
  });

  it('pairs the phone into the selected profile', async () => {
    localStorage.setItem('smartspeak.activeProfile', ALICE.profile_id);
    const server = makeProfileServer([ALICE, UNASSIGNED]);
    global.fetch = server.fetchMock;
    render(<ProfileProvider><VideoUploader onUploadSuccess={() => {}} /></ProfileProvider>);
    const user = userEvent.setup();

    await screen.findByLabelText('Profile for this recording');
    await user.click(screen.getByRole('button', { name: /practice now/i }));

    await waitFor(() => {
      const post = server.calls.find((c) => c.method === 'POST' && c.path === '/api/v1/pairing');
      expect(post).toBeDefined();
      expect(JSON.parse(post.body)).toEqual({ profile_id: ALICE.profile_id });
    });
  });
});

// --------------------------------------------------------------------------- //
// PART 3 — Scoreboard tab
// --------------------------------------------------------------------------- //

describe('Scoreboard', () => {
  const BOARD = {
    rows: [
      { rank: 1, profile_id: 'p-ben', name: 'Ben', sessions_counted: 3, sessions_excluded: 0,
        latest: 75, best: 78, last3_average: 74.3, change_vs_previous: 2.5, pre_fix_sessions: 3 },
      { rank: 2, profile_id: 'p-amy', name: 'Amy', sessions_counted: 2, sessions_excluded: 1,
        latest: 60, best: 62, last3_average: 61, change_vs_previous: -1.5, pre_fix_sessions: 0 },
    ],
    min_sessions: 2,
    profiles_considered: 3,
    profiles_below_minimum: 1,
  };

  it('renders ranked profiles with counts, aggregates and exclusion notes', async () => {
    global.fetch = vi.fn(async (url) => {
      if (String(url) === '/api/v1/scoreboard') return ok(BOARD);
      return ok({});
    });
    render(<Scoreboard />);

    expect(await screen.findByText('Ben')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Ben')).toBeInTheDocument();
    expect(within(table).getByText('Amy')).toBeInTheDocument();
    expect(within(table).getByText('74.3')).toBeInTheDocument();
    expect(within(table).getByText('61')).toBeInTheDocument();
    // Rank order: Ben (rank 1) renders before Amy (rank 2).
    const benCell = screen.getByText('Ben');
    const amyCell = screen.getByText('Amy');
    expect(benCell.compareDocumentPosition(amyCell) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Visible reliability + pre-fix notes.
    expect(screen.getByText('1 session excluded (low reliability)')).toBeInTheDocument();
    expect(screen.getByText(/3 scores from before the head-movement fix/)).toBeInTheDocument();
    expect(screen.getByText(/1 profile is still below that threshold/)).toBeInTheDocument();
  });

  it('explains the minimum when no profile qualifies yet', async () => {
    global.fetch = vi.fn(async () =>
      ok({ rows: [], min_sessions: 2, profiles_considered: 2, profiles_below_minimum: 2 }));
    render(<Scoreboard />);
    expect(await screen.findByText(/at least 2 sessions with reliable visual analysis/))
      .toBeInTheDocument();
  });
});

// --------------------------------------------------------------------------- //
// PART 2 — profile progress card + report strip
// --------------------------------------------------------------------------- //

const SUMMARY_FIXTURE = {
  profile_id: 'p-alice',
  name: 'Alice',
  session_count: 3,
  latest: { session_id: 's3', original_filename: 'c.mp4', smartspeak_index: 82 },
  previous: { session_id: 's2', original_filename: 'b.mp4', smartspeak_index: 70 },
  latest_index: 82,
  best_index: 85,
  last3_average: 72.3,
  change_vs_previous: 12,
  metrics: [
    { metric: 'wpm', label: 'Speaking pace', unit: ' WPM', latest: 142, previous: 110,
      delta: 32, direction: 'improved', verdict: 'now in the ideal 130–160 range' },
    { metric: 'filler_ratio', label: 'Filler words', unit: '%', latest: 1, previous: 5,
      delta: -4, direction: 'improved', verdict: '-4% vs before' },
  ],
  focus_goal: 'posture',
  focus_goal_progress: {
    goal_metric: 'fillers', goal_label: 'Filler words', older_value: 5, newer_value: 1,
    improved: true, summary: 'Filler words improved from 5 to 1',
  },
  focus_goal_met: true,
};

describe('Profile progress card', () => {
  it('renders the summary values and metric chips', async () => {
    global.fetch = vi.fn(async (url) => {
      if (String(url).includes('/api/v1/profiles/p-alice/summary')) return ok(SUMMARY_FIXTURE);
      return ok({});
    });
    render(<ProfileProgress profileId="p-alice" />);

    expect(await screen.findByText('Progress — Alice')).toBeInTheDocument();
    expect(screen.getByText('82')).toBeInTheDocument();  // latest
    expect(screen.getByText('85')).toBeInTheDocument();  // best
    expect(screen.getByText('72.3')).toBeInTheDocument(); // last-3 average
    expect(screen.getByText('+12.0')).toBeInTheDocument(); // change vs previous

    const chip = screen.getByText('Speaking pace').closest('[data-direction]');
    expect(chip).toHaveAttribute('data-direction', 'improved');
    expect(screen.getByText(/previous goal met/)).toBeInTheDocument();
  });

  it('clears the previous profile immediately on switch (no stale data)', async () => {
    const pending = {};
    global.fetch = vi.fn((url) => {
      const path = String(url);
      if (path.includes('p-alice/summary')) return Promise.resolve(ok(SUMMARY_FIXTURE));
      if (path.includes('p-bob/summary')) {
        return new Promise((resolve) => {
          pending.bob = () => resolve(ok({
            ...SUMMARY_FIXTURE, profile_id: 'p-bob', name: 'Bob', session_count: 1,
            latest_index: 40, best_index: 40, last3_average: 40, change_vs_previous: null,
            metrics: [], focus_goal: null, focus_goal_progress: null, focus_goal_met: null,
          }));
        });
      }
      return Promise.resolve(ok({}));
    });

    const { rerender } = render(<ProfileProgress profileId="p-alice" />);
    expect(await screen.findByText('Progress — Alice')).toBeInTheDocument();

    rerender(<ProfileProgress profileId="p-bob" />);
    expect(screen.queryByText('Progress — Alice')).not.toBeInTheDocument();
    expect(screen.queryByText('82')).not.toBeInTheDocument();

    pending.bob();
    expect(await screen.findByText('Progress — Bob')).toBeInTheDocument();
    expect(screen.queryByText('Progress — Alice')).not.toBeInTheDocument();
  });
});

describe('"vs your previous session" strip on the report page', () => {
  it('shows profile-scoped compare deltas against the predecessor', async () => {
    localStorage.setItem('smartspeak.activeProfile', ALICE.profile_id);
    const fetchMock = vi.fn(async (url) => {
      const path = String(url);
      if (path === '/api/v1/profiles') return ok({ profiles: [ALICE], total: 1 });
      if (path.includes('/sessions/history')) {
        return ok({ sessions: [
          { session_id: 's2', original_filename: 'second.mp4' },
          { session_id: 's1', original_filename: 'first.mp4' },
        ], total: 2 });
      }
      if (path.includes('/sessions/compare')) {
        return ok({
          older: { session_id: 's1' }, newer: { session_id: 's2' },
          score_delta: 5.2,
          score_direction: 'improved',
          deltas: [
            { metric: 'smartspeak_index', label: 'SmartSpeak score', unit: '',
              older: 70, newer: 75.2, delta: 5.2, direction: 'improved', verdict: '+5.2 vs before' },
            { metric: 'wpm', label: 'Speaking pace', unit: ' WPM',
              older: 120, newer: 140, delta: 20, direction: 'improved', verdict: 'closer to the ideal 130–160 band (off by 20)' },
          ],
          focus_goal_progress: null,
        });
      }
      return ok({});
    });
    global.fetch = fetchMock;
    render(<ProfileProvider><PreviousSessionStrip sessionId="s2" /></ProfileProvider>);

    expect(await screen.findByTestId('vs-previous-strip')).toBeInTheDocument();
    // The strip names the predecessor: session s2 ("second.mp4") is compared
    // against s1 ("first.mp4").
    expect(screen.getByText(/first\.mp4/)).toBeInTheDocument();
    expect(screen.getByText(/SmartSpeak \+5\.2/)).toBeInTheDocument();
    expect(screen.getByText('Speaking pace')).toBeInTheDocument();

    const historyCall = fetchMock.mock.calls.find(([u]) => String(u).includes('/history'));
    expect(String(historyCall[0])).toContain('profile_id=p-alice');
    const compareCall = fetchMock.mock.calls.find(([u]) => String(u).includes('/compare'));
    expect(String(compareCall[0])).toContain('older=s1');
    expect(String(compareCall[0])).toContain('newer=s2');
  });
});
