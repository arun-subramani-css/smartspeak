import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VocalTensionCard } from '../components/VocalTensionCard';
import { ImprovementPlan } from '../components/ImprovementPlan';

const stress = {
  vocal_tension_score: 62.4,
  level: 'elevated',
  included_in_index: false,
  features: { voiced_seconds: 48.2, median_pitch_hz: 182.5 },
  breakdown: {
    formula: 'score = 100 * sum(points) / sum(max_points of available cues)',
    raw_points: 62.4,
    available_max_points: 100,
    levels: { calm: '< 30', moderate: '30 - 54.9', elevated: '>= 55' },
    contributions: [
      { cue: 'jitter', input: 'jitter_pct', value: 7.5, calm_at: 3, tense_at: 9, max_points: 30, points: 22.5 },
      { cue: 'shimmer', input: 'shimmer_pct', value: 20, calm_at: 12, tense_at: 30, max_points: 20, points: 8.9 },
      { cue: 'pitch_rise', input: 'pitch_rise_semitones', value: 3.2, calm_at: 0.5, tense_at: 3, max_points: 20, points: 20 },
      { cue: 'narrow_range', input: 'pitch_range_semitones', value: 2.5, calm_at: 2, tense_at: 0.8, max_points: 15, points: 0 },
      { cue: 'pace_swings', input: 'pace_variation_cv', value: null, calm_at: 0.25, tense_at: 0.6, max_points: 15, points: null },
    ],
  },
  visual_cues: [{ cue: 'fidgety_hands', label: 'Busy, fidgety hands', value: null }],
};

describe('VocalTensionCard', () => {
  it('renders score, level, every cue and the not-in-index note', () => {
    render(<VocalTensionCard stress={stress} />);
    expect(screen.getByRole('heading', { name: /Vocal Tension/ })).toBeInTheDocument();
    expect(screen.getByText('62')).toBeInTheDocument();
    expect(screen.getByText('Tense')).toBeInTheDocument();
    expect(screen.getByText(/not part of the SmartSpeak Index/i)).toBeInTheDocument();
    for (const c of stress.breakdown.contributions) {
      expect(screen.getByTestId(`tension-cue-${c.cue}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('tension-cue-jitter')).toHaveTextContent('22.5 / 30');
    expect(screen.getByTestId('tension-cue-pace_swings')).toHaveTextContent('n/a');
    expect(screen.getByText('Busy, fidgety hands')).toBeInTheDocument();
  });

  it('labels every info tip button', () => {
    render(<VocalTensionCard stress={stress} />);
    const tips = screen.getAllByRole('button', { name: /^How is .* measured\?$/ });
    // One for the card title plus one per cue.
    expect(tips).toHaveLength(1 + stress.breakdown.contributions.length);
    expect(screen.getByRole('button', { name: 'How is Pitch steadiness measured?' })).toBeInTheDocument();
  });

  it('reveals the calculation from the payload', async () => {
    render(<VocalTensionCard stress={stress} />);
    await userEvent.click(screen.getByRole('button', { name: /How is this calculated/ }));
    expect(screen.getByText(/48.2s of voiced speech/)).toBeInTheDocument();
    expect(screen.getByText(/calm at 3, tense at 9, max 30 pts/)).toBeInTheDocument();
  });

  it.each([[undefined], [null], [{}]])('renders nothing for legacy sessions (%s)', (value) => {
    const { container } = render(<VocalTensionCard stress={value} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ImprovementPlan vocal tension drill', () => {
  it('labels and formats the vocal_tension metric', () => {
    const fusionReport = {
      improvement_plan: [{
        metric: 'vocal_tension', title: 'Settle your voice with paced breathing',
        drill: 'Vocal tension scored 62/100', severity: 62.4, current_value: 62.4, target_value: 30,
      }],
      focus_goal: 'wpm',
    };
    render(<ImprovementPlan fusionReport={fusionReport} />);
    expect(screen.getByText('Settle your voice with paced breathing')).toBeInTheDocument();
    expect(screen.getAllByText(/62\/100/).length).toBeGreaterThan(0);
  });
});
