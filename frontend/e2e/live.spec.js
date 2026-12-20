import { test, expect } from '@playwright/test';
import { mockApi, labelState, trackRecording, waitForRecording } from './mockApi.js';

// Fake camera + microphone so the live flow runs headless.
test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
  permissions: ['camera', 'microphone'],
});

test('live practice streams frames and audio, shows the running score, then uploads the take', async ({ page }) => {
  test.setTimeout(45000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const state = labelState();
  await mockApi(page, { state });

  await trackRecording(page);
  // Measure the recording in the page: Chrome does not always hand a Blob's
  // bytes to the request interceptor, so the captured body can lack the video.
  await page.addInitScript(() => {
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      if (body instanceof FormData && body.get('video')) window.sessionStorage.setItem('e2e.videoSize', String(body.get('video').size));
      return send.call(this, body);
    };
  });

  let liveEstimate = null;
  await page.route('**/api/v1/upload', async (route) => {
    const body = route.request().postDataBuffer() || Buffer.alloc(0);
    // The multipart body carries the last live snapshot as a JSON field.
    const match = body.toString('latin1').match(/name="live_estimate"\r\n\r\n([^\r]*)\r\n/);
    liveEstimate = match ? JSON.parse(match[1]) : null;
    state.liveEstimates = { 's-3': liveEstimate };
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ session_id: 's-3', status: 'uploaded' }) });
  });

  const seen = { frame: 0, audio: 0, stop: 0 };
  await page.routeWebSocket('**/api/v1/live/ws', (ws) => {
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'start') ws.send(JSON.stringify({ type: 'ready' }));
      if (msg.type === 'frame') {
        seen.frame += 1;
        if (seen.frame === 3) {
          ws.send(JSON.stringify({
            type: 'update', elapsed: 1, smartspeak_index: 68.2, grade: 'Competent',
            metrics: { current_wpm: 152, fillers: 1, long_pauses: 0, eye_contact: 74, posture: 90, head_stability: 95 },
            transcript_tail: [{ word: 'Good', start: 0.2 }, { word: 'morning', start: 0.5 }],
            filler_times: [], mistakes: [], nudges: [{ key: 'eye', text: 'Look back at the camera' }],
          }));
        }
      }
      if (msg.type === 'audio') seen.audio += 1;
      if (msg.type === 'stop') {
        seen.stop += 1;
        ws.send(JSON.stringify({
          type: 'final', elapsed: 4, smartspeak_index: 70.1, grade: 'Polished',
          metrics: { wpm: 150, fillers: 1, eye_contact: 74, posture: 90 }, transcript_tail: [], mistakes: [], nudges: [],
        }));
      }
    });
  });

  await page.goto('/analyze');
  await page.getByRole('button', { name: 'Live practice' }).click();
  await page.getByRole('button', { name: 'Start live practice' }).click();

  await expect(page.getByTestId('live-score')).toHaveText('68');
  await expect(page.getByText('Competent so far')).toBeVisible();
  await expect(page.getByText('152 WPM')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Look back at the camera' })).toBeVisible();

  // Let at least one 3-second audio chunk go out.
  await expect.poll(() => seen.audio, { timeout: 8000 }).toBeGreaterThan(0);
  await waitForRecording(page);
  await page.getByRole('button', { name: /Stop and get the full report/ }).click();

  await expect(page).toHaveURL(/\/analysis\/s-3/, { timeout: 15000 });
  expect(seen.frame).toBeGreaterThan(5);
  expect(seen.stop).toBe(1);
  const videoSize = Number(await page.evaluate(() => window.sessionStorage.getItem('e2e.videoSize')));
  expect(videoSize).toBeGreaterThan(1000);
  expect(liveEstimate).toEqual({
    smartspeak_index: 70.1, grade: 'Polished', elapsed: 4,
    metrics: { wpm: 150, fillers: 1, eye_contact: 74, posture: 90 },
  });

  // The report compares the live estimate with the final score.
  const card = page.getByTestId('live-vs-final');
  await expect(card).toBeVisible();
  await expect(card.getByRole('row', { name: /SmartSpeak Index/ }).getByRole('cell').first()).toHaveText('70');
  expect(errors).toEqual([]);
});
