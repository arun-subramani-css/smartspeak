import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { LiveVsFinal, buildRows, summaryLine } from '../components/report/LiveVsFinal';

const estimate = {
  smartspeak_index: 74.4,
  grade: 'Polished',
  elapsed: 61,
  metrics: { wpm: 151, fillers: 3, eye_contact: 81.2, posture: 88 },
};
const fusionReport = { smartspeak_index: 68.6, grade: 'Competent' };
const speechAnalysis = { wpm_data: { overall_wpm: 144 }, filler_word_count: 5 };
const visualAnalysis = {
  eye_contact: { eye_contact_percentage: 76 },
  posture: { posture_score: 90, total_frames_analyzed: 240 },
};

describe('LiveVsFinal', () => {
  it('shows each measure live, final and the difference', () => {
    render(
      <LiveVsFinal estimate={estimate} fusionReport={fusionReport} speechAnalysis={speechAnalysis} visualAnalysis={visualAnalysis} />,
    );
    const card = screen.getByTestId('live-vs-final');
    expect(within(card).getByText('The live estimate was 5 points higher than the final score.', { exact: false })).toBeInTheDocument();

    const index = within(card).getByRole('row', { name: /SmartSpeak Index/ });
    expect(within(index).getAllByRole('cell').map((c) => c.textContent)).toEqual(['74', '69', '+5']);

    const fillers = within(card).getByRole('row', { name: /Filler words/ });
    expect(within(fillers).getAllByRole('cell').map((c) => c.textContent)).toEqual(['3', '5', '−2']);

    const pace = within(card).getByRole('row', { name: /Pace/ });
    expect(within(pace).getAllByRole('cell').map((c) => c.textContent)).toEqual(['151 wpm', '144 wpm', '+7 wpm']);
  });

  it('renders nothing for an ordinary upload', () => {
    const { container } = render(<LiveVsFinal estimate={null} fusionReport={fusionReport} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('skips measures the full analysis does not have', () => {
    const rows = buildRows(estimate, fusionReport, speechAnalysis, { posture: { posture_score: 0, total_frames_analyzed: 0 } });
    expect(rows.map((r) => r.key)).toEqual(['index', 'wpm', 'fillers']);
  });

  it('words a small gap as "within"', () => {
    expect(summaryLine(70, 70)).toBe('The live estimate was within 0 points of the final score.');
    expect(summaryLine(71, 70)).toBe('The live estimate was within 1 point of the final score.');
    expect(summaryLine(60, 70)).toBe('The live estimate was 10 points lower than the final score.');
  });
});
