import { test, expect } from '@playwright/test';
import { mockApi, labelState, trackRecording, waitForRecording } from './mockApi.js';

test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
  permissions: ['camera', 'microphone'],
});

function liveSocket(page, { finalDrill }) {
  const seen = { start: null };
  return page.routeWebSocket('**/api/v1/live/ws', (ws) => {
    let frames = 0;
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'start') { seen.start = msg; ws.send(JSON.stringify({ type: 'ready' })); }
      if (msg.type === 'frame' && ++frames === 2) {
        ws.send(JSON.stringify({ type: 'update', elapsed: 1, metrics: {}, nudges: [], mistakes: [], transcript_tail: [],
          drill: { ...finalDrill, elapsed: 1, score: 40, passed: false } }));
      }
      if (msg.type === 'stop') {
        ws.send(JSON.stringify({ type: 'final', elapsed: 4, metrics: {}, nudges: [], mistakes: [], transcript_tail: [], drill: finalDrill }));
      }
    });
  }).then(() => seen);
}

test('no-filler drill: live readout, finish, saved result with a first personal best', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const state = labelState();
  await mockApi(page, { state });
  const seen = await liveSocket(page, { finalDrill: {
    id: 'no_filler', title: 'No-filler minute', duration: 60, elapsed: 60, clean_seconds: 60, fillers: 0, words: 140, filler_words: [], score: 100, passed: true,
  } });

  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Practice' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Practice drills' })).toBeVisible();
  await page.getByRole('button', { name: 'Start No-filler minute' }).click();
  await page.getByRole('button', { name: 'Start the drill' }).click();

  await expect(page.getByTestId('drill-figure')).toBeVisible();
  await expect(page.getByText(/left/)).toBeVisible();          // countdown badge
  await expect(page.getByRole('button', { name: 'Finish early' })).toBeEnabled();
  await page.getByRole('button', { name: 'Finish early' }).click();

  await expect(page.getByTestId('drill-score')).toHaveText('100');
  await expect(page.getByRole('heading', { name: 'Passed' })).toBeVisible();
  await expect(page.getByText('First attempt recorded.')).toBeVisible();
  expect(seen.start.drill).toEqual({ id: 'no_filler' });
  expect(state.drills[0]).toMatchObject({ profile_id: 'p-alice', drill_id: 'no_filler', score: 100, passed: true });
  expect(state.drills[0].local_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

  await page.getByRole('button', { name: 'All drills' }).last().click();
  await expect(page.getByRole('region', { name: 'Recent results' })).toContainText('No-filler minute');
  expect(errors).toEqual([]);
});

test('impromptu: question, prep, answer, then the full report', async ({ page }) => {
  test.setTimeout(45000);
  const state = labelState();
  await trackRecording(page);
  await mockApi(page, { state });
  let uploaded = false;
  await page.route('**/api/v1/upload', (route) => {
    uploaded = true;
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ session_id: 's-3' }) });
  });
  const seen = await liveSocket(page, { finalDrill: {
    id: 'impromptu', title: 'Impromptu answer', duration: 90, elapsed: 75, spoke_seconds: 72, live_index: 74, fillers: 2, wpm: 141, score: 74, passed: true,
    question: 'Convince us to read your favourite book.',
  } });

  await page.goto('/practice');
  await page.getByRole('button', { name: 'Start Impromptu answer' }).click();
  await page.getByRole('button', { name: 'Get my question' }).click();
  await expect(page.getByTestId('impromptu-question')).toHaveText('Convince us to read your favourite book.');
  await expect(page.getByText(/Think it over/)).toBeVisible();
  await page.getByRole('button', { name: "I'm ready, start now" }).click();

  await expect(page.getByTestId('drill-figure')).toBeVisible();
  await expect.poll(() => seen.start?.drill).toEqual({ id: 'impromptu', question: 'Convince us to read your favourite book.' });
  await expect(page.getByRole('button', { name: 'Finish early' })).toBeEnabled();
  await waitForRecording(page);
  await page.getByRole('button', { name: 'Finish early' }).click();
  await expect(page.getByTestId('drill-score')).toHaveText('74');
  expect(state.drills[0]).toMatchObject({ drill_id: 'impromptu', question: 'Convince us to read your favourite book.' });

  await page.getByRole('button', { name: 'Get the full report' }).click();
  await expect(page).toHaveURL(/\/analysis\/s-3/);
  expect(uploaded).toBe(true);
});
