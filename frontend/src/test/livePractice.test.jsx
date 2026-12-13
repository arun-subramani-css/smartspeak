import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LivePanel, LivePractice, liveSocketUrl } from '../components/LivePractice';

const snapshot = {
  smartspeak_index: 71.6,
  grade: 'Polished',
  metrics: { current_wpm: 148, fillers: 2, long_pauses: 1, eye_contact: 78.4, posture: 91, head_stability: 88 },
  transcript_tail: [{ word: 'so', start: 1.0 }, { word: 'um', start: 1.4 }, { word: 'today', start: 1.8 }],
  filler_times: [1.4],
  mistakes: [{ timestamp: 64.2, category: 'speech', description: "Said 'um' as a filler", severity: 'minor' }],
  nudges: [],
};

describe('LivePanel', () => {
  it('shows the running score, metrics, transcript with fillers and timecoded notes', () => {
    render(<LivePanel snapshot={snapshot} phase="live" />);
    expect(screen.getByTestId('live-score')).toHaveTextContent('72');
    expect(screen.getByText('Polished so far')).toBeInTheDocument();
    expect(screen.getByText('148 WPM')).toBeInTheDocument();
    expect(screen.getByText('78%')).toBeInTheDocument();
    const fillerWord = [...document.querySelectorAll('.live-transcript span')].find((el) => el.textContent.trim() === 'um');
    expect(fillerWord.getAttribute('style')).toContain('var(--warn)');
    expect(screen.getByText('1:04')).toBeInTheDocument();
    expect(screen.getByText("Said 'um' as a filler")).toBeInTheDocument();
  });

  it('has sensible empty states before any data', () => {
    render(<LivePanel snapshot={null} phase="live" />);
    expect(screen.getByTestId('live-score')).toHaveTextContent('–');
    expect(screen.getByText(/appear here a few seconds after/)).toBeInTheDocument();
    expect(screen.getByText('Nothing flagged yet.')).toBeInTheDocument();
  });
});

describe('LivePractice', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('builds the socket URL from the page origin', () => {
    expect(liveSocketUrl({ protocol: 'http:', host: 'localhost:5173' })).toBe('ws://localhost:5173/api/v1/live/ws');
    expect(liveSocketUrl({ protocol: 'https:', host: 'speak.test' })).toBe('wss://speak.test/api/v1/live/ws');
  });

  it('explains when the browser cannot do live practice', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const onCameraUnavailable = vi.fn();
    render(<LivePractice onCameraUnavailable={onCameraUnavailable} />);
    await userEvent.click(screen.getByRole('button', { name: /Start live practice/ }));
    expect(screen.getByRole('alert')).toHaveTextContent(/needs a browser with camera/);
    expect(onCameraUnavailable).toHaveBeenCalled();
  });
});
