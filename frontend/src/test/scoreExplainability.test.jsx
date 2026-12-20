import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StatusTracker } from '../components/StatusTracker';

/**
 * Score explainability (C1/C2), retention media handling (G) and
 * improvement-plan consistency (C) regressions.
 */

function jsonRes(payload, ok = true, status = 200) {
  return { ok, status, json: () => Promise.resolve(payload) };
}

const statusPayload = {
  session_id: 'sess-x',
  status: 'fusion_complete',
  original_filename: 'talk.mp4',
  upload_timestamp: '2026-10-01T10:00:00Z',
  file_size: 1048576,
  content_type: 'video/mp4',
  has_speech_analysis: true,
  has_visual_analysis: true,
  has_fusion_report: true,
  audio_path: 'processed/sess-x/audio.wav',
  frame_count: 30,
};

const scoreBreakdown = {
  note: 'Sub-scores are rounded for display; the reported scores and index are computed from the unrounded values.',
  verbal: {
    available: true,
    weight: 0.4,
    value: 80.0,
    aggregation: 'Verbal = 0.40×Filler + 0.30×WPM + 0.30×Pause',
    sub_scores: [
      {
        key: 'filler', label: 'Filler ratio', weight: 0.4, score: 85.0,
        inputs: { filler_word_count: 5, total_words: 100, filler_ratio: 0.05 },
        formula: 'max(0, 100 − filler_ratio × 300), filler_ratio = filler_count / total_words',
      },
      {
        key: 'wpm', label: 'WPM pacing', weight: 0.3, score: 100.0,
        inputs: { overall_wpm: 145, target_band: [130, 160] },
        formula: '100 when 130 ≤ WPM ≤ 160; otherwise max(0, 100 − 1.5 × WPM distance outside the band)',
      },
      {
        key: 'pause', label: 'Pause & repetition', weight: 0.3, score: 60.0,
        inputs: { pause_deduction: 15, repetition_penalty: 10 },
        formula: '100 − Σ pause deductions (5s→5, 4–6s→10, ≥6s→15) − 5 × repetition_count',
      },
    ],
  },
  non_verbal: {
    available: true,
    weight: 0.4,
    value: 78.0,
    aggregation: 'Non-Verbal = 0.35×Eye + 0.30×Posture + 0.20×Gesture + 0.15×Head',
    sub_scores: [
      { key: 'eye_contact', label: 'Eye contact', weight: 0.35, score: 78.0, inputs: { eye_contact_percentage: 78 }, formula: 'eye_contact_percentage clipped to [0, 100]' },
      { key: 'posture', label: 'Posture', weight: 0.3, score: 82.0, inputs: { posture_score: 82, mode: 'standard' }, formula: 'posture_score from analyzed frames, clipped to [0, 100]' },
      { key: 'gesture', label: 'Gesture usage', weight: 0.2, score: 100.0, inputs: { classification: 'average' }, formula: 'average → 100, too_few → 60, too_many → 65 (else 80)' },
      { key: 'head_movement', label: 'Head movement', weight: 0.15, score: 90.0, inputs: { head_movement_score: 90 }, formula: 'head_movement_score clipped to [0, 100]' },
    ],
  },
  confidence: {
    available: true,
    included: true,
    weight: 0.2,
    value: 82.0,
    raw_score: 84.0,
    status: 'included',
    reliable: true,
    reason: 'Framing reliability within criteria (mean wrist visibility ≥ 0.60 and ≥ 70% of frames with both wrists > 0.3).',
    gating_criteria: 'Exclude confidence when mean wrist visibility < 0.60 or fewer than 70% of frames show both wrists above 0.3; its 20% weight is proportionally re-weighted across the remaining components.',
    formula: 'score = clip(trained classifier confidence_score, 0, 100)',
    inputs: {
      confidence_score: 84.0,
      label_distribution: '70% frames Confident, 20% Neutral, 10% Low',
      frames_analyzed: 50,
      wrist_visibility_mean: 0.9,
      wrist_visible_frame_pct: 95.0,
      hip_visibility_mean: 0.95,
    },
  },
  fusion: {
    components: [
      { key: 'verbal', label: 'Verbal Score', weight: 0.4, included: true, score: 80.0, effective_weight: 0.4 },
      { key: 'non_verbal', label: 'Non-Verbal Score', weight: 0.4, included: true, score: 78.0, effective_weight: 0.4 },
      { key: 'ml_confidence', label: 'ML Confidence Score', weight: 0.2, included: true, score: 82.0, effective_weight: 0.2 },
    ],
    total_weight: 1.0,
    formula: 'SmartSpeak Index = Σ(weight_i × score_i) / Σ(weight_i)',
    reweighted: false,
    value: 79.6,
  },
  grade: {
    value: 79.6,
    grade: 'Polished',
    thresholds: [
      { grade: 'Executive', min: 85.0 },
      { grade: 'Polished', min: 70.0 },
      { grade: 'Competent', min: 50.0 },
      { grade: 'Needs Practice', min: 0.0 },
    ],
    mapping: 'grade = first threshold whose minimum the index meets or exceeds',
  },
};

function fusionPayload(overrides = {}) {
  return {
    session_id: 'sess-x',
    status: 'fusion_complete',
    fusion_report: {
      smartspeak_index: 79.6,
      grade: 'Polished',
      verbal_score: 80,
      non_verbal_score: 78,
      ml_confidence_score: 82,
      mistakes: [],
      speech_gesture_correlation: [],
      rewrites: [],
      score_breakdown: scoreBreakdown,
      ...overrides,
    },
    rewrites_pending: false,
  };
}

function installFetch({ status = statusPayload, fusion = fusionPayload(), speech } = {}) {
  global.fetch = vi.fn((url) => {
    const path = String(url);
    if (path.includes('/fusion-report')) return Promise.resolve(jsonRes(fusion));
    if (path.includes('/speech-analysis')) {
      return Promise.resolve(jsonRes({ session_id: 'sess-x', status: 'fusion_complete', speech_analysis: speech || {} }));
    }
    if (path.includes('/visual-analysis')) {
      return Promise.resolve(jsonRes({ session_id: 'sess-x', status: 'fusion_complete', visual_analysis: {} }));
    }
    if (path.includes('/video/status')) return Promise.resolve(jsonRes({ available: false }));
    if (path.includes('/status')) return Promise.resolve(jsonRes(status));
    return new Promise(() => {});
  });
  return global.fetch;
}

afterEach(() => {
  vi.restoreAllMocks();
});

// --------------------------------------------------------------------------- //
// C1 — "How is this calculated?" panel
// --------------------------------------------------------------------------- //

describe('Score breakdown panel (How is this calculated?)', () => {
  // This test mounts the full StatusTracker (a large render tree) and types
  // through user-event across several interactions; under full-suite worker
  // contention it can exceed vitest's default 5s, so it gets an explicit
  // generous timeout here.
  it('exposes real weights, inputs, formulas, fusion and grade mapping', { timeout: 30000 }, async () => {
    installFetch();
    const user = userEvent.setup();
    render(<StatusTracker sessionId="sess-x" onReset={() => {}} />);

    await screen.findByText('Overall Performance Score');
    // Panel exists and starts collapsed.
    const toggle = screen.getByRole('button', { name: /How is this calculated\?/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('score-breakdown-panel')).not.toBeInTheDocument();

    await user.click(toggle);
    const panel = screen.getByTestId('score-breakdown-panel');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    // Component sections + values traceable to the report. (Titles repeat in
    // the fusion table — section heading + table row.)
    expect(within(panel).getAllByText('Verbal Score').length).toBeGreaterThanOrEqual(2);
    expect(within(panel).getAllByText('Non-Verbal Score').length).toBeGreaterThanOrEqual(2);
    expect(within(panel).getAllByText('ML Confidence Score').length).toBeGreaterThanOrEqual(2);
    expect(within(panel).getByText('80 / 100')).toBeInTheDocument();
    expect(within(panel).getByText('78 / 100')).toBeInTheDocument();
    expect(within(panel).getByText('82 / 100')).toBeInTheDocument();

    // Verbal sub-scores with weights, inputs and formulas.
    expect(within(panel).getByText('Filler ratio')).toBeInTheDocument();
    expect(within(panel).getByText('WPM pacing')).toBeInTheDocument();
    expect(within(panel).getByText('Pause & repetition')).toBeInTheDocument();
    expect(within(panel).getByText('filler word count: 5')).toBeInTheDocument();
    expect(within(panel).getByText('total words: 100')).toBeInTheDocument();
    expect(within(panel).getByText('filler ratio: 0.05')).toBeInTheDocument();
    expect(within(panel).getByText('overall wpm: 145')).toBeInTheDocument();
    expect(within(panel).getByText('target band: 130 to 160')).toBeInTheDocument();
    expect(within(panel).getByText(/max\(0, 100 − filler_ratio × 300\)/)).toBeInTheDocument();
    expect(within(panel).getByText('Verbal = 0.40×Filler + 0.30×WPM + 0.30×Pause')).toBeInTheDocument();

    // Non-verbal sub-scores.
    expect(within(panel).getByText('Eye contact')).toBeInTheDocument();
    expect(within(panel).getByText('Posture')).toBeInTheDocument();
    expect(within(panel).getByText('Gesture usage')).toBeInTheDocument();
    expect(within(panel).getByText('Head movement')).toBeInTheDocument();
    expect(within(panel).getByText('Non-Verbal = 0.35×Eye + 0.30×Posture + 0.20×Gesture + 0.15×Head')).toBeInTheDocument();

    // Confidence inputs (actual features/components) + formula + criteria.
    expect(within(panel).getByText(/label distribution: 70% frames Confident, 20% Neutral, 10% Low/)).toBeInTheDocument();
    expect(within(panel).getByText('wrist visibility mean: 0.9')).toBeInTheDocument();
    expect(within(panel).getByText('wrist visible frame pct: 95')).toBeInTheDocument();
    expect(within(panel).getByText('score = clip(trained classifier confidence_score, 0, 100)')).toBeInTheDocument();

    // Final fusion formula + per-component effective weights + reweight note.
    expect(within(panel).getByText(/SmartSpeak Index = Σ\(weight_i × score_i\) \/ Σ\(weight_i\) = 79\.6/)).toBeInTheDocument();
    const table = panel.querySelector('table');
    expect(table).not.toBeNull();
    expect(table.textContent).toContain('Verbal Score');
    expect(table.textContent).toContain('ML Confidence Score');
    expect(table.textContent).toContain('40%');
    expect(table.textContent).toContain('20%');
    expect(within(panel).getByText(/Total included weight: 1/)).toBeInTheDocument();

    // Grade mapping with thresholds.
    expect(within(panel).getByText('Executive: ≥ 85')).toBeInTheDocument();
    expect(within(panel).getByText('Polished: ≥ 70')).toBeInTheDocument();
    expect(within(panel).getByText('Competent: ≥ 50')).toBeInTheDocument();
    expect(within(panel).getByText(/grade = first threshold whose minimum/)).toBeInTheDocument();

    // Rounding disclosure.
    expect(within(panel).getByText(/rounded for display/)).toBeInTheDocument();
  });

  it('renders no panel when a legacy report has no breakdown', async () => {
    installFetch({ fusion: fusionPayload({ score_breakdown: undefined }) });
    render(<StatusTracker sessionId="sess-x" onReset={() => {}} />);
    await screen.findByText('Overall Performance Score');
    expect(screen.queryByRole('button', { name: /How is this calculated\?/i })).not.toBeInTheDocument();
  });

  it('shows effective (re-weighted) badge weights when a component is excluded', async () => {
    const gated = JSON.parse(JSON.stringify(scoreBreakdown));
    gated.confidence.status = 'gated';
    gated.confidence.included = false;
    gated.confidence.reliable = false;
    gated.confidence.value = null;
    gated.confidence.reason = 'Confidence not reliable for this framing: mean wrist visibility 0.42 is below 0.60.';
    gated.fusion.components = [
      { key: 'verbal', label: 'Verbal Score', weight: 0.4, included: true, score: 80.0, effective_weight: 0.5 },
      { key: 'non_verbal', label: 'Non-Verbal Score', weight: 0.4, included: true, score: 78.0, effective_weight: 0.5 },
      { key: 'ml_confidence', label: 'ML Confidence Score', weight: 0.2, included: false, score: null, effective_weight: 0, excluded_reason: 'Gated out: mean wrist visibility 0.42 is below 0.60.' },
    ];
    gated.fusion.total_weight = 0.8;
    gated.fusion.reweighted = true;

    installFetch({ fusion: fusionPayload({ score_breakdown: gated }) });
    render(<StatusTracker sessionId="sess-x" onReset={() => {}} />);
    await screen.findByText('Overall Performance Score');

    // Badges show effective weights and the excluded state.
    expect(screen.getByText('Verbal (50%)')).toBeInTheDocument();
    expect(screen.getByText('Non-Verbal (50%)')).toBeInTheDocument();
    expect(screen.getByText('Body language (Excluded)')).toBeInTheDocument();
    expect(screen.getByText('Excluded')).toBeInTheDocument();

    // The approved gating message appears verbatim on the score card.
    expect(screen.getByText('Confidence not reliable for this framing.')).toBeInTheDocument();
  });
});

// --------------------------------------------------------------------------- //
// G — retention-safe media rendering
// --------------------------------------------------------------------------- //

describe('Retention media handling', () => {
  it('never renders broken audio/frames after media deletion', async () => {
    installFetch({
      status: { ...statusPayload, media_deleted: true, audio_path: null, retention_days: 30 },
    });
    const { container } = render(<StatusTracker sessionId="sess-x" onReset={() => {}} />);
    await screen.findByText('Overall Performance Score');

    // No <audio> element, no frame thumbnails, no frames card.
    expect(container.querySelector('audio')).toBeNull();
    expect(container.querySelectorAll('img[alt^="Frame "]')).toHaveLength(0);
    expect(screen.queryByText('Video Frames Extracted')).not.toBeInTheDocument();
    // Instead, an explicit retention notice; analytics are preserved.
    expect(screen.getByText(/Media removed after the 30-day retention period/)).toBeInTheDocument();
    expect(screen.getByText('Overall Performance Score')).toBeInTheDocument();
  });

  it('hides only the audio player when the audio file is gone but frames exist', async () => {
    installFetch({ status: { ...statusPayload, audio_path: null, media_deleted: false } });
    const { container } = render(<StatusTracker sessionId="sess-x" onReset={() => {}} />);
    await screen.findByText('Overall Performance Score');
    expect(container.querySelector('audio')).toBeNull();
    expect(screen.getByText('Video Frames Extracted')).toBeInTheDocument();
    expect(screen.queryByText(/Media removed after the 30-day retention period/)).not.toBeInTheDocument();
  });
});

// --------------------------------------------------------------------------- //
// C — Improvement Plan repetition count matches the event chips
// --------------------------------------------------------------------------- //

describe('Improvement plan consistency', () => {
  it('plan repetition count equals the repetition chips shown in the report', async () => {
    const speech = {
      transcript_text: 'the cat sat on the cat sat today',
      words: [
        { word: 'the', start: 0.0, end: 0.3 },
        { word: 'cat', start: 0.4, end: 0.7 },
        { word: 'sat', start: 0.8, end: 1.1 },
        { word: 'on', start: 1.2, end: 1.4 },
        { word: 'the', start: 1.5, end: 1.7 },
        { word: 'cat', start: 1.8, end: 2.1 },
        { word: 'sat', start: 2.2, end: 2.5 },
        { word: 'today', start: 2.6, end: 3.0 },
      ],
      filler_words: [],
      long_pauses: [],
      repetitions: [
        { phrase: 'the cat sat', timestamp: 0, count: 2 },
        { phrase: 'i agree', timestamp: 4.5, count: 2 },
      ],
      wpm_data: { overall_wpm: 145, total_words: 8, total_speaking_duration_seconds: 4, windowed_wpm: [] },
    };
    installFetch({
      speech,
      fusion: fusionPayload({
        improvement_plan: [
          {
            metric: 'repetitions',
            title: 'Vary repeated phrases',
            drill: "'the cat sat' came out 2 times — repeated phrases give a draft feel.",
            severity: 16,
            current_value: speech.repetitions.length,
            target_value: 0,
          },
        ],
        focus_goal: 'repetitions',
      }),
    });

    render(<StatusTracker sessionId="sess-x" onReset={() => {}} />);

    // The chips card: one chip per repetition event, header count = list length.
    // (Other metric cards show '0 Detected'; the repetition card is the only
    // one with a non-zero count for this fixture.)
    const detected = await screen.findByText(`${speech.repetitions.length} Detected`);
    const chipCount = Number.parseInt(detected.textContent, 10);
    expect(chipCount).toBe(speech.repetitions.length);
    // Chips render the phrase in quotes.
    expect(screen.getByText('"the cat sat"')).toBeInTheDocument();
    expect(screen.getByText('"i agree"')).toBeInTheDocument();

    // The plan row for repetitions must report the same count.
    const badge = screen.getByText('Repeated phrases');
    const middle = badge.closest('div').parentElement; // title row -> content column
    const row = middle.parentElement;                  // plan action row
    const planValue = row.lastElementChild.querySelector('strong').textContent;
    expect(Number(planValue)).toBe(chipCount);
  });
});

describe('Report layout and retention wording', () => {
  it('names the configured retention window, and stays generic without one', async () => {
    installFetch({ status: { ...statusPayload, media_deleted: true, audio_path: null, retention_days: 14 } });
    const first = render(<StatusTracker sessionId="sess-x" onReset={() => {}} />);
    expect(await screen.findByText(/Media removed after the 14-day retention period/)).toBeInTheDocument();
    first.unmount();

    installFetch({ status: { ...statusPayload, media_deleted: true, audio_path: null } });
    render(<StatusTracker sessionId="sess-x" onReset={() => {}} />);
    expect(await screen.findByText('Media removed after the retention period.')).toBeInTheDocument();
  });

  it('collapses to one column when the session has no video', async () => {
    installFetch();
    const { container } = render(<StatusTracker sessionId="sess-x" onReset={() => {}} />);
    await screen.findByText('Overall Performance Score');
    await vi.waitFor(() => expect(container.querySelector('.report-workspace.no-video')).not.toBeNull());
  });
});
