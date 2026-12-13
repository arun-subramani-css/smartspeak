import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TimelineChart } from '../components/TimelineChart';

const speech = {
  wpm_data: {
    total_speaking_duration_seconds: 30,
    windowed_wpm: [{ window_start: 0, window_end: 15, wpm: 140 }, { window_start: 15, window_end: 30, wpm: 150 }],
  },
  filler_words: [{ word: 'um', timestamp: 12 }],
  repetitions: [],
  long_pauses: [],
};
const visual = { eye_contact: { looking_away_ranges: [] }, posture: { poor_posture_ranges: [] }, gesture: { gesture_active_ranges: [] }, head_movement: { excessive_movement_timestamps: [] } };

describe('TimelineChart keyboard access', () => {
  it('makes seekable marks focusable buttons that seek on Enter and Space', () => {
    const onSeek = vi.fn();
    render(<TimelineChart speechAnalysis={speech} visualAnalysis={visual} fusionReport={{}} onSeek={onSeek} />);
    const mark = screen.getByRole('button', { name: /Filler "um"/ });
    expect(mark).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(mark, { key: 'Enter' });
    fireEvent.keyDown(mark, { key: ' ' });
    expect(onSeek).toHaveBeenCalledTimes(2);
    expect(onSeek).toHaveBeenCalledWith(12);
  });

  it('leaves marks inert when there is no video to seek', () => {
    render(<TimelineChart speechAnalysis={speech} visualAnalysis={visual} fusionReport={{}} />);
    expect(screen.queryByRole('button', { name: /Filler "um"/ })).not.toBeInTheDocument();
  });
});
