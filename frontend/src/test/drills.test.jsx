import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { DrillReadout } from '../components/drills/DrillReadout';
import { localDate } from '../components/drills/DrillRunner';
import { PracticePage } from '../pages/PracticePage';
import { ProfileProvider } from '../ProfileContext';

const ok = (body) => ({ ok: true, status: 200, json: async () => body });

const DRILLS = [
  { id: 'no_filler', title: 'No-filler minute', duration: 60, summary: 'Talk for a minute without fillers.', how: 'Pause instead.', pass_rule: 'No fillers.' },
  { id: 'impromptu', title: 'Impromptu answer', duration: 90, prep_seconds: 30, summary: 'Answer a random question.', how: 'One point, one example.', pass_rule: 'Score 70+.' },
];

describe('DrillReadout', () => {
  it('shows clean time and the last filler for the no-filler drill', () => {
    render(<DrillReadout drillId="no_filler" progress={{ clean_seconds: 21.4, fillers: 1, words: 50, filler_words: [{ word: 'um', timestamp: 21.4 }] }} />);
    expect(screen.getByTestId('drill-figure')).toHaveTextContent('21');
    expect(screen.getByText('“um” at 0:21')).toBeInTheDocument();
  });

  it('shows the pace ladder with the current stage highlighted', () => {
    const { container } = render(<DrillReadout drillId="pace_ladder" progress={{
      current_stage: 1, target: 145, current_wpm: 151.2,
      stages: [{ target: 130, wpm: 128, in_band: true }, { target: 145, wpm: 151.2, in_band: true }, { target: 160, wpm: null }],
    }} />);
    expect(screen.getByTestId('drill-figure')).toHaveTextContent('151');
    expect(screen.getByText('Aim for 145 WPM')).toBeInTheDocument();
    expect(container.querySelector('.ladder-step.is-current')).toHaveTextContent('145 WPM');
  });

  it('shows the current and longest hold for eye contact', () => {
    render(<DrillReadout drillId="eye_hold" progress={{ current_hold: 7.9, longest_hold: 12.2, eye_contact: 84 }} />);
    expect(screen.getByTestId('drill-figure')).toHaveTextContent('7');
    expect(screen.getByText('12s')).toBeInTheDocument();
  });
});

describe('localDate', () => {
  it('formats the local calendar date', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });
});

describe('PracticePage', () => {
  it('lists drills with personal bests, the streak and recent results', async () => {
    localStorage.setItem('smartspeak.activeProfile', 'p-1');
    global.fetch = vi.fn(async (url) => {
      const path = String(url);
      if (path === '/api/v1/profiles') return ok({ profiles: [{ profile_id: 'p-1', name: 'Alice' }] });
      if (path === '/api/v1/drills') return ok({ drills: DRILLS });
      if (path.startsWith('/api/v1/drills/summary')) {
        return ok({
          streak_days: 3, today_count: 1, total_attempts: 5,
          drills: { no_filler: { attempts: 4, passes: 2, best: 88 }, impromptu: { attempts: 1, passes: 0, best: null } },
          recent: [{ result_id: 'r1', drill_id: 'no_filler', score: 88, passed: true, local_date: '2026-12-13' }],
        });
      }
      return ok({});
    });
    const user = userEvent.setup();
    render(<MemoryRouter><ProfileProvider><PracticePage /></ProfileProvider></MemoryRouter>);

    expect(await screen.findByText('Best 88')).toBeInTheDocument();
    expect(screen.getByText('Not tried')).toBeInTheDocument();
    const recent = screen.getByRole('region', { name: 'Recent results' });
    expect(within(recent).getByText('Passed')).toBeInTheDocument();
    expect(screen.getByText('Days in a row with a drill').previousSibling).toHaveTextContent('3');
    expect(global.fetch.mock.calls.some(([u]) => String(u).includes('profile_id=p-1'))).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Start Impromptu answer' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Impromptu answer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Get my question/ })).toBeEnabled();
  });
});
