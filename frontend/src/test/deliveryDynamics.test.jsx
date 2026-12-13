import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DeliveryDynamics } from '../components/report/DeliveryDynamics';

const dd = {
  overall: 64.2,
  parts: [
    { name: 'Energy curve', score: 78, verdict: 'energy peaks late — good recency emphasis' },
    { name: 'Rhythm variety', score: 55, verdict: 'some variety in pace' },
    { name: 'Momentum recovery', score: 60, verdict: 'pace recovers slowly after pauses' },
  ],
  energy_curve: { curve: [0.4, 0.6, 1, 0.8], peak_fraction: 0.67 },
};

describe('DeliveryDynamics', () => {
  it('shows the overall score, each part with its verdict and the energy curve', () => {
    render(<DeliveryDynamics fusionReport={{ delivery_dynamics: dd }} />);
    expect(screen.getByRole('heading', { name: 'Delivery over time' })).toBeInTheDocument();
    expect(screen.getByText('64')).toBeInTheDocument();
    expect(screen.getByText('Rhythm variety')).toBeInTheDocument();
    expect(screen.getByText('pace recovers slowly after pauses')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /peak 67% through, ideal around 70%/ })).toBeInTheDocument();
    expect(screen.getByText(/Not part of the SmartSpeak Index/)).toBeInTheDocument();
  });

  it.each([[undefined], [{}], [{ parts: [] }]])('renders nothing without data (%o)', (value) => {
    const { container } = render(<DeliveryDynamics fusionReport={{ delivery_dynamics: value }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
