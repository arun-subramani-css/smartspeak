import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TakeRating } from '../components/report/TakeRating';
import { LabelPage } from '../pages/LabelPage';

const ok = (body) => ({ ok: true, status: 200, json: async () => body });

const STATS = {
  rated_takes: { items: 3, people: 2, target: { items: 40, people: 8 } },
  posture_frames: { items: 120, people: 6, target: { items: 500, people: 15 } },
  confidence_clips: { items: 0, people: 0, target: { items: 300, people: 15 } },
};

describe('TakeRating', () => {
  let posted;
  beforeEach(() => {
    posted = [];
    global.fetch = vi.fn(async (url, init) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(init.body);
        posted.push(body);
        return ok({ session_id: 's1', ratings: [{ ...body, rater: body.rater, created_at: 'now' }] });
      }
      return ok({ session_id: 's1', ratings: [] });
    });
  });

  it('saves a self rating on the 1-5 scales', async () => {
    const user = userEvent.setup();
    render(<TakeRating sessionId="s1" />);
    const save = screen.getByRole('button', { name: 'Save my rating' });
    expect(save).toBeDisabled();
    await user.click(screen.getAllByRole('radio', { name: '4' })[0]);
    await user.click(screen.getAllByRole('radio', { name: '2' })[1]);
    await user.click(save);
    await waitFor(() => expect(posted).toEqual([{ felt_tension: 4, felt_confidence: 2, rater: 'self' }]));
    expect(await screen.findByText('Your rating is saved')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update my rating' })).toBeInTheDocument();
  });

  it('lets someone watching add their own rating with a name', async () => {
    const user = userEvent.setup();
    render(<TakeRating sessionId="s1" />);
    await user.click(screen.getByRole('button', { name: 'Someone watching' }));
    expect(screen.getByRole('radiogroup', { name: 'How tense did they sound?' })).toBeInTheDocument();
    await user.click(screen.getAllByRole('radio', { name: '3' })[0]);
    await user.type(screen.getByLabelText(/Their name/), 'Ben');
    await user.click(screen.getByRole('button', { name: 'Save their rating' }));
    await waitFor(() => expect(posted[0]).toEqual({ felt_tension: 3, rater: 'observer', rater_name: 'Ben' }));
  });
});

describe('LabelPage', () => {
  it('labels posture frames from the keyboard and shows progress toward the targets', async () => {
    const saved = [];
    global.fetch = vi.fn(async (url, init) => {
      const path = String(url);
      if (path.includes('/labeling/stats')) return ok(STATS);
      if (path.includes('/labeling/posture/next')) {
        return ok({ items: [
          { session_id: 'a1', frame: 'frame_0001.jpg', url: '/data/processed/a1/frames/frame_0001.jpg' },
          { session_id: 'b1', frame: 'frame_0004.jpg', url: '/data/processed/b1/frames/frame_0004.jpg' },
        ] });
      }
      if (init?.method === 'POST') { saved.push(JSON.parse(init.body)); return ok({ ok: true }); }
      return ok({});
    });
    const user = userEvent.setup();
    render(<LabelPage />);
    expect(await screen.findByRole('img', { name: 'Frame to label for posture' })).toHaveAttribute('src', '/data/processed/a1/frames/frame_0001.jpg');
    expect(screen.getByTestId('label-progress')).toHaveTextContent('120 / 500');

    await user.keyboard('g');
    await waitFor(() => expect(saved[0]).toEqual({ session_id: 'a1', frame: 'frame_0001.jpg', label: 'good' }));
    expect(await screen.findByRole('img', { name: 'Frame to label for posture' })).toHaveAttribute('src', '/data/processed/b1/frames/frame_0004.jpg');
    await user.click(screen.getByRole('button', { name: /Poor posture/ }));
    await waitFor(() => expect(saved[1].label).toBe('poor'));
  });

  it('explains when there is nothing left to label', async () => {
    global.fetch = vi.fn(async (url) => {
      const path = String(url);
      if (path.includes('/labeling/stats')) return ok(STATS);
      if (path.includes('/labeling/confidence/next')) return ok({ item: null });
      return ok({ items: [] });
    });
    const user = userEvent.setup();
    render(<LabelPage />);
    expect(await screen.findByText(/No unlabeled frames left/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confidence clips' }));
    expect(await screen.findByText(/No unlabeled clips left/)).toBeInTheDocument();
  });
});
