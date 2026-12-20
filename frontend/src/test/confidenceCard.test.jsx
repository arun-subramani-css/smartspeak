import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ConfidenceCard } from '../components/report/ConfidenceCard';

const measure = (key, label, score, value, unit) => ({ key, label, score, value, unit, weight: 0.25, points_lost: 0 });
const report = {
  score: 61.6,
  level: 'mostly_confident',
  parts: [
    { key: 'eyes', label: 'Eyes', score: 30, measures: [measure('eye_contact', 'Eye contact', 30, 38, '%')] },
    { key: 'voice', label: 'Voice', score: 95, measures: [measure('calm_voice', 'Calm voice', 95, 13, ' tension')] },
    { key: 'words', label: 'Words', score: 90, measures: [measure('fillers', 'Few fillers', 90, 2, ' fillers')] },
  ],
  helped: ['calm_voice'],
  lowered: ['eye_contact'],
  next_step: { measure: 'eye_contact', text: 'Keep your eyes on the camera.', drill_id: 'eye_hold' },
  not_measured: ['Upright posture'],
};
const show = (r) => render(<MemoryRouter><ConfidenceCard report={r} /></MemoryRouter>);

describe('ConfidenceCard', () => {
  it('shows the score, parts, reasons, next step and what was not measured', () => {
    show(report);
    const card = screen.getByTestId('confidence-card');
    expect(within(card).getByTestId('confidence-score')).toHaveTextContent('62');
    expect(within(card).getByTestId('confidence-part-eyes')).toHaveTextContent('30');
    expect(within(card).getByText('Eye contact').closest('li')).toHaveTextContent('38%');
    expect(within(card).getByRole('link')).toHaveAttribute('href', '/practice');
    expect(card).toHaveTextContent('left out: upright posture.');
    expect(card).toHaveTextContent('An estimate of how confident you come across');
  });

  it('renders nothing for reports made before the score existed', () => {
    show({});
    expect(screen.queryByTestId('confidence-card')).not.toBeInTheDocument();
  });
});
