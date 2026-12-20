/**
 * Deterministic API for the end-to-end suite: two profiles, three analyzed
 * sessions for Alice, one report with real-shaped speech, visual and fusion
 * data. Every /api/v1 request is answered here; nothing reaches a backend.
 */

export const ALICE = { profile_id: 'p-alice', name: 'Alice', created_at: '2026-09-01T00:00:00Z' };
export const BEN = { profile_id: 'p-ben', name: 'Ben', created_at: '2026-09-02T00:00:00Z' };

const sessions = [
  { session_id: 's-3', original_filename: 'pitch-final.mp4', upload_timestamp: '2026-10-12T09:30:00Z', status: 'fusion_complete', file_size: 18350080, smartspeak_index: 81.4, grade: 'Polished', eye_contact_rate: 84, posture_score: 92, focus_goal: 'fillers' },
  { session_id: 's-2', original_filename: 'pitch-draft-2.mp4', upload_timestamp: '2026-10-08T18:10:00Z', status: 'fusion_complete', file_size: 16252928, smartspeak_index: 72.9, grade: 'Polished', eye_contact_rate: 71, posture_score: 88, focus_goal: 'eye_contact' },
  { session_id: 's-1', original_filename: 'pitch-draft-1.mp4', upload_timestamp: '2026-10-03T08:45:00Z', status: 'fusion_complete', file_size: 15204352, smartspeak_index: 61.2, grade: 'Competent', eye_contact_rate: 58, posture_score: 80, focus_goal: 'eye_contact' },
];

const words = 'Good morning everyone um today I want to show you how we cut onboarding time in half and why it matters for every new customer'
  .split(' ')
  .map((w, i) => ({ word: w, start: 1 + i * 0.42, end: 1.35 + i * 0.42, probability: 0.93 }));

const speech = {
  transcript_text: words.map((w) => w.word).join(' '),
  words,
  filler_words: [{ word: 'um', timestamp: 2.68 }],
  filler_word_count: 1,
  wpm_data: {
    total_words: words.length,
    overall_wpm: 142.6,
    total_speaking_duration_seconds: 11.8,
    windowed_wpm: [
      { window_start: 0, window_end: 15, wpm: 138 },
      { window_start: 5, window_end: 20, wpm: 147 },
    ],
  },
  long_pauses: [{ start_time: 6.2, end_time: 8.6, duration: 2.4 }],
  repetitions: [{ phrase: 'how we', timestamp: 5.4, count: 2 }],
  analyzed_at: '2026-10-12T09:32:00Z',
  average_transcription_confidence: 0.93,
  long_pause_threshold_seconds: 2,
  wpm_window_seconds: 15,
  wpm_window_step_seconds: 5,
  filler_vocabulary: ['um', 'uh', 'like', 'you know', 'actually', 'basically'],
  whisper_model: 'base',
};

const visual = {
  eye_contact: { eye_contact_percentage: 84, looking_away_count: 1, looking_away_ranges: [{ start_time: 9.0, end_time: 10.4, duration: 1.4, category: 'looking_down' }], average_detection_confidence: 0.92 },
  posture: { posture_score: 92, total_frames_analyzed: 20, good_posture_count: 18, poor_posture_ranges: [], average_detection_confidence: 0.81 },
  gesture: { gesture_usage_classification: 'average', active_hand_percentage: 38, gesture_frequency_count: 8, gesture_active_ranges: [{ start_time: 3, end_time: 6, duration: 3 }], session_duration_seconds: 20, average_detection_confidence: 0.77 },
  head_movement: { head_movement_score: 93, excessive_movement_count: 1, excessive_movement_timestamps: [11.2], measurement_source: 'landmarks', landmark_frame_count: 40, pose_coverage_pct: 100 },
  face_sampling_fps: 2.5,
  body_sampling_fps: 1,
};

const breakdown = {
  verbal: { available: true, weight: 0.4, value: 84, aggregation: 'Verbal = 0.40×Filler + 0.30×WPM + 0.30×Pause', sub_scores: [] },
  non_verbal: { available: true, weight: 0.4, value: 86.1, aggregation: 'Non-Verbal = 0.35×Eye + 0.30×Posture + 0.20×Gesture + 0.15×Head', sub_scores: [] },
  confidence: { available: true, included: true, weight: 0.2, value: 67, status: 'included', reason: 'Framing reliability within criteria.' },
  fusion: {
    components: [
      { key: 'verbal', label: 'Verbal Score', weight: 0.4, included: true, score: 84, effective_weight: 0.4 },
      { key: 'non_verbal', label: 'Non-Verbal Score', weight: 0.4, included: true, score: 86.1, effective_weight: 0.4 },
      { key: 'ml_confidence', label: 'ML Confidence Score', weight: 0.2, included: true, score: 67, effective_weight: 0.2 },
    ],
    total_weight: 1,
    formula: 'SmartSpeak Index = Σ(weight_i × score_i) / Σ(weight_i)',
    reweighted: false,
    value: 81.4,
  },
  grade: { value: 81.4, grade: 'Polished', thresholds: [{ grade: 'Executive', min: 85 }, { grade: 'Polished', min: 70 }, { grade: 'Competent', min: 50 }, { grade: 'Needs Practice', min: 0 }], mapping: 'grade = first threshold whose minimum the index meets or exceeds' },
};

const fusionReport = {
  smartspeak_index: 81.4,
  grade: 'Polished',
  verbal_score: 84,
  non_verbal_score: 86.1,
  ml_confidence_score: 67,
  mistakes: [
    { timestamp: 2.68, category: 'speech', description: "Said 'um' as a filler", severity: 'minor', events: ['filler_word: um'] },
    { timestamp: 6.2, category: 'speech', description: 'Brief pause (2.4s)', severity: 'minor', events: ['long_pause: 2.4s'] },
    { timestamp: 9.0, category: 'compound', description: "Repeated 'how we' while looking down.", severity: 'medium', events: ['repetition: how we', 'looking_down'] },
  ],
  speech_gesture_correlation: [
    { timestamp: 4.5, category: 'compound', description: 'Good gestures with fluent speech', severity: 'minor', events: ['gesture_active', 'fluent'] },
  ],
  improvement_plan: [
    { metric: 'fillers', title: 'Cut filler words with silent pauses', drill: "You used 1 filler in 26 words. Pause silently instead of saying 'um'.", severity: 11.5, current_value: 1, target_value: 0 },
  ],
  focus_goal: 'fillers',
  previous_focus_goal: 'eye_contact',
  rewrites: [],
  confidence_report: {
    score: 78.4, level: 'mostly_confident', estimate: true, included_in_index: false,
    parts: [
      { key: 'eyes', label: 'Eyes', weight: 0.3, score: 98, measures: [
        { key: 'eye_contact', label: 'Eye contact', score: 100, value: 84, unit: '%', weight: 0.225, points_lost: 0 },
        { key: 'head_steadiness', label: 'Head steadiness', score: 92, value: 91, unit: '%', weight: 0.075, points_lost: 0.6 }] },
      { key: 'voice', label: 'Voice', weight: 0.25, score: 60, measures: [
        { key: 'calm_voice', label: 'Voice tension', score: 100, value: 10, unit: '/100', weight: 0.15, points_lost: 0 },
        { key: 'pace', label: 'Pace', score: 0, value: 228, unit: ' WPM', weight: 0.1, points_lost: 10 }] },
      { key: 'words', label: 'Words', weight: 0.25, score: 91, measures: [
        { key: 'fillers', label: 'Filler words', score: 88, value: 1, unit: '', weight: 0.125, points_lost: 1.5 },
        { key: 'fluency', label: 'Long pauses and repeats', score: 95, value: 1, unit: '', weight: 0.125, points_lost: 0.6 }] },
      { key: 'body', label: 'Body', weight: 0.2, score: 56, measures: [
        { key: 'posture', label: 'Posture', score: 56, value: 59, unit: '%', weight: 0.2, points_lost: 8.8 }] },
    ],
    helped: ['eye_contact', 'calm_voice', 'fluency'], lowered: ['pace', 'posture'],
    next_step: { measure: 'pace', text: 'Hold a steady 130 to 160 words per minute, and pause between points.', drill_id: 'pace_ladder' },
    not_measured: ['Body-language model'],
  },
  delivery_dynamics: {
    overall: 66.4,
    parts: [
      { name: 'Energy curve', score: 74, verdict: 'energy builds toward the end of the talk' },
      { name: 'Rhythm variety', score: 58, verdict: 'some variety in pace' },
      { name: 'Momentum recovery', score: 67, verdict: 'pace mostly recovers after pauses' },
    ],
    energy_curve: { curve: [0.55, 0.7, 1, 0.9], peak_fraction: 0.67 },
  },
  score_breakdown: breakdown,
  stress_analysis: {
    vocal_tension_score: 18.5,
    level: 'calm',
    included_in_index: false,
    features: { voiced_seconds: 11.2, median_pitch_hz: 168.4 },
    breakdown: {
      formula: 'score = 100 * sum(points) / sum(max_points of available cues)',
      raw_points: 18.5,
      available_max_points: 100,
      levels: { calm: '< 30', moderate: '30 - 54.9', elevated: '>= 55' },
      contributions: [
        { cue: 'jitter', value: 3.4, calm_at: 3, tense_at: 9, max_points: 30, points: 2 },
        { cue: 'shimmer', value: 13, calm_at: 12, tense_at: 30, max_points: 20, points: 1.1 },
        { cue: 'pitch_rise', value: 1.2, calm_at: 0.5, tense_at: 3, max_points: 20, points: 5.6 },
        { cue: 'narrow_range', value: 3.1, calm_at: 2, tense_at: 0.8, max_points: 15, points: 0 },
        { cue: 'pace_swings', value: 0.4, calm_at: 0.25, tense_at: 0.6, max_points: 15, points: 6.4 },
      ],
    },
    visual_cues: [],
  },
  analyzed_at: '2026-10-12T09:33:00Z',
};

const summary = {
  profile_id: 'p-alice', name: 'Alice', session_count: 3,
  latest_index: 81.4, best_index: 81.4, last3_average: 71.8, change_vs_previous: 8.5,
  metrics: [
    { metric: 'eye_contact', label: 'Eye contact', latest: 84, previous: 71, unit: '%', direction: 'improved', verdict: '+13% vs before' },
    { metric: 'wpm', label: 'Speaking pace', latest: 142.6, previous: 171, unit: ' WPM', direction: 'improved', verdict: 'now in range' },
  ],
  focus_goal: 'fillers', focus_goal_met: true,
};

const compare = {
  older: sessions[1], newer: sessions[0], score_delta: 8.5, score_direction: 'improved',
  deltas: [
    { metric: 'smartspeak_index', label: 'SmartSpeak score', older: 72.9, newer: 81.4, unit: '', direction: 'improved', verdict: '+8.5 vs before' },
    { metric: 'eye_contact', label: 'Eye contact', older: 71, newer: 84, unit: '%', direction: 'improved', verdict: '+13% vs before' },
    { metric: 'posture', label: 'Posture', older: 88, newer: 92, unit: '%', direction: 'improved', verdict: '+4% vs before' },
  ],
  focus_goal_progress: { goal: 'eye_contact', goal_label: 'Eye contact', improved: true, summary: 'Eye contact improved from 71% to 84%' },
};

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

/** Installs the mocked API on a Playwright page. */
export const labelState = () => ({ ratings: [], posture: [], confidence: [], drills: [] });

/** Counts the bytes the page's recorder delivers. Call before page.goto. */
export async function trackRecording(page) {
  await page.addInitScript(() => {
    const Recorder = window.MediaRecorder;
    window.MediaRecorder = class extends Recorder {
      constructor(...args) {
        super(...args);
        window.e2eRecorded = 0;
        this.addEventListener('dataavailable', (e) => { window.e2eRecorded += e.data.size; });
      }
    };
  });
}

/** A loaded machine can need seconds before the recorder delivers anything. */
export const waitForRecording = (page) =>
  page.waitForFunction(() => window.e2eRecorded > 1000, null, { timeout: 20000 });

export async function mockApi(page, { activeProfile = 'p-alice', state = labelState() } = {}) {
  if (activeProfile) {
    await page.addInitScript((id) => localStorage.setItem('smartspeak.activeProfile', id), activeProfile);
  }
  // Web fonts come from the internet; a dropped connection must not fail a test.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (path === '/api/v1/profiles') return json(route, { profiles: [ALICE, BEN], total: 2 });
    if (path.startsWith('/api/v1/profiles/') && path.endsWith('/summary')) {
      return path.includes('p-alice') ? json(route, summary) : json(route, { ...summary, profile_id: 'p-ben', name: 'Ben', session_count: 0, metrics: [] });
    }
    if (path === '/api/v1/sessions/history') {
      const pid = url.searchParams.get('profile_id');
      const list = pid === 'p-ben' ? [] : sessions;
      return json(route, { sessions: list, total: list.length });
    }
    if (path === '/api/v1/sessions/compare') return json(route, compare);
    if (path.endsWith('/ratings')) {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        state.ratings = [...state.ratings.filter((r) => !(r.rater === 'self' && body.rater === 'self')), { ...body, created_at: 'now' }];
      }
      return json(route, { session_id: 's-3', ratings: state.ratings }, route.request().method() === 'POST' ? 201 : 200);
    }
    if (path === '/api/v1/labeling/stats') {
      return json(route, {
        rated_takes: { items: state.ratings.length, people: state.ratings.length ? 1 : 0, target: { items: 40, people: 8 } },
        posture_frames: { items: state.posture.length, people: state.posture.length ? 1 : 0, target: { items: 500, people: 15 } },
        confidence_clips: { items: state.confidence.length, people: 0, target: { items: 300, people: 15 } },
      });
    }
    if (path === '/api/v1/labeling/posture/next') {
      const all = ['frame_0001.jpg', 'frame_0005.jpg', 'frame_0009.jpg'].map((f) => ({ session_id: 's-1', frame: f, url: `/e2e-frames/${f}` }));
      return json(route, { items: all.filter((i) => !state.posture.some((p) => p.frame === i.frame)) });
    }
    if (path === '/api/v1/labeling/posture') {
      state.posture.push(route.request().postDataJSON());
      return json(route, { ok: true }, 201);
    }
    if (path === '/api/v1/labeling/confidence/next') return json(route, { item: null });
    if (path === '/api/v1/drills') {
      return json(route, { drills: [
        { id: 'no_filler', title: 'No-filler minute', duration: 60, summary: 'Talk for a minute without fillers.', how: 'Pause instead.', pass_rule: 'No fillers for 60 seconds.' },
        { id: 'pace_ladder', title: 'Pace ladder', duration: 90, summary: 'Hold three speeds.', how: 'Watch the readout.', pass_rule: 'Each stage on target.' },
        { id: 'eye_hold', title: 'Eye-contact hold', duration: 45, summary: 'Look at the camera.', how: 'Talk to the lens.', pass_rule: '80% and a 10 s hold.' },
        { id: 'impromptu', title: 'Impromptu answer', duration: 90, prep_seconds: 30, summary: 'Answer a random question.', how: 'One point, one example.', pass_rule: 'Score 70+ over 60 s.' },
      ] });
    }
    if (path === '/api/v1/drills/question') return json(route, { id: 'q31', category: 'Persuade', text: 'Convince us to read your favourite book.' });
    if (path === '/api/v1/drills/results') {
      const body = route.request().postDataJSON();
      state.drills = [...(state.drills || []), body];
      return json(route, { result: body, personal_best: true, previous_best: null }, 201);
    }
    if (path === '/api/v1/drills/summary') {
      const done = state.drills || [];
      return json(route, {
        streak_days: done.length ? 1 : 0, today_count: done.length, total_attempts: done.length,
        drills: { no_filler: { attempts: 0, passes: 0, best: null }, pace_ladder: { attempts: 0, passes: 0, best: null },
          eye_hold: { attempts: 0, passes: 0, best: null }, impromptu: { attempts: 0, passes: 0, best: null } },
        recent: done.map((d, i) => ({ result_id: `r${i}`, drill_id: d.drill_id, score: d.score, passed: d.passed, local_date: d.local_date, question: d.question })),
      });
    }
    if (path === '/api/v1/scoreboard') {
      return json(route, {
        rows: [{ profile_id: 'p-alice', name: 'Alice', rank: 1, sessions_counted: 3, latest: 81.4, best: 81.4, last3_average: 71.8, change_vs_previous: 8.5, sessions_excluded: 0, pre_fix_sessions: 0 }],
        min_sessions: 1, profiles_below_minimum: 1,
      });
    }
    if (path === '/api/v1/config') {
      return json(route, {
        whisper_model: 'base', whisper_engine: 'faster', filler_vocabulary: ['um', 'uh'], always_fillers: ['um', 'uh'], contextual_fillers: ['like'],
        long_pause_threshold_seconds: 2, wpm_window_seconds: 15, wpm_window_step_seconds: 5, eye_contact_sampling_fps: 2.5,
        body_frame_sample_rate_fps: 1, looking_away_min_duration_seconds: 2, head_movement_velocity_threshold_deg_s: 45,
        retention_days: 30, max_upload_size_mb: 500, allowed_extensions: ['.mp4', '.mov', '.avi', '.webm'],
      });
    }
    const m = path.match(/^\/api\/v1\/sessions\/([^/]+)\/(.+)$/);
    if (m) {
      const [, id, rest] = m;
      const row = sessions.find((s) => s.session_id === id) || sessions[0];
      if (rest === 'status') {
        return json(route, {
          ...row, content_type: 'video/mp4', audio_path: null, frame_count: 20, has_speech_analysis: true,
          has_visual_analysis: true, has_fusion_report: true, media_deleted: true, retention_days: 30,
          live_estimate: (state.liveEstimates || {})[id] || null,
        });
      }
      if (rest === 'video/status') return json(route, { available: false });
      if (rest === 'speech-analysis') return json(route, { session_id: id, status: 'fusion_complete', speech_analysis: speech });
      if (rest === 'visual-analysis') return json(route, { session_id: id, status: 'fusion_complete', visual_analysis: visual });
      if (rest === 'fusion-report') return json(route, { session_id: id, status: 'fusion_complete', fusion_report: fusionReport, rewrites_pending: false });
    }
    return json(route, { detail: 'not mocked' }, 404);
  });
}
