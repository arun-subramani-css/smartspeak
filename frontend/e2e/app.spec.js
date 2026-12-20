import { test, expect } from '@playwright/test';
import { mockApi } from './mockApi.js';

/** Fails the test on any uncaught page error or console error. */
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  return errors;
}

async function noHorizontalOverflow(page) {
  const { doc, vw } = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: window.innerWidth }));
  expect(doc).toBeLessThanOrEqual(vw);
}

test('dashboard lists profiles and leads to analyze and the scoreboard', async ({ page }) => {
  const errors = watchErrors(page);
  await mockApi(page);
  await page.goto('/dashboard');

  await expect(page.getByRole('heading', { level: 1, name: 'Practice overview' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Alice' })).toBeVisible();
  await expect(page.getByText('3 sessions')).toBeVisible();

  await page.getByRole('button', { name: 'View scoreboard' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Scoreboard' })).toBeVisible();
  await expect(page.getByRole('table')).toContainText('Alice');

  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await page.getByRole('button', { name: /Analyze a new video/i }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Analyze a video' })).toBeVisible();
  await expect(page.getByText('Drag and drop video recording here')).toBeVisible();
  expect(errors).toEqual([]);
});

test('history shows progress, then opens a report', async ({ page }) => {
  const errors = watchErrors(page);
  await mockApi(page);
  await page.goto('/history');

  await expect(page.getByRole('heading', { level: 1, name: "Alice's sessions" })).toBeVisible();
  await expect(page.getByText('Progress — Alice')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Progress over time' })).toBeVisible();

  await page.getByRole('button', { name: /pitch-final\.mp4/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'pitch-final.mp4' })).toBeVisible();
  await expect(page.getByText('Overall Performance Score')).toBeVisible();
  await expect(page.locator('.score-figure').first()).toHaveText('81');
  expect(errors).toEqual([]);
});

test('report shows the confidence score, why, and the drill to practice', async ({ page }) => {
  await mockApi(page);
  await page.goto('/analysis/s-3/report');
  const card = page.getByTestId('confidence-card');
  await expect(card.getByTestId('confidence-score')).toHaveText('78');
  await expect(card.getByText('Mostly confident')).toBeVisible();
  await expect(card.getByText(/not yet checked against audience ratings/)).toBeVisible();
  await expect(card.getByText(/left out: body-language model/)).toBeVisible();
  await card.getByRole('button', { name: 'How confidence is calculated' }).click();
  await expect(card.getByRole('row', { name: /^Pace/ })).toContainText('228 WPM');
  await card.getByRole('link', { name: 'Practice with the pace ladder' }).click();
  await expect(page).toHaveURL(/\/practice/);
});

test('report shows timecoded notes, the timeline, vocal tension and the retention notice', async ({ page }) => {
  const errors = watchErrors(page);
  await mockApi(page);
  await page.goto('/analysis/s-3/report');

  await expect(page.getByRole('heading', { name: 'Notes on this take' })).toBeVisible();
  await expect(page.locator('.note-list .timecode').first()).toHaveText(/^\d+:\d{2}/);
  await expect(page.getByText('Session Timeline')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Vocal Tension/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Delivery over time' })).toBeVisible();
  await expect(page.getByText('Media removed after the 30-day retention period.')).toBeVisible();

  // No video in this session: the workspace collapses to one column.
  await expect(page.locator('.report-workspace.no-video')).toHaveCount(1);

  await page.getByRole('button', { name: /How is this calculated\?/ }).first().click();
  await expect(page.getByTestId('score-breakdown-panel')).toBeVisible();
  await noHorizontalOverflow(page);
  expect(errors).toEqual([]);
});

test('compare page shows the score change and metric table', async ({ page }) => {
  const errors = watchErrors(page);
  await mockApi(page);
  await page.goto('/compare?newer=s-3&older=s-2');

  await expect(page.getByRole('heading', { level: 1, name: 'Session Comparison' })).toBeVisible();
  await expect(page.getByText('+8.5', { exact: true })).toBeVisible();
  await expect(page.getByRole('table')).toContainText('Eye contact');
  expect(errors).toEqual([]);
});

test('settings reads the live configuration', async ({ page }) => {
  const errors = watchErrors(page);
  await mockApi(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByText('Whisper base (faster)')).toBeVisible();
  await expect(page.getByText('30 days (analytics preserved after cleanup)')).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('phone width', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of ['/dashboard', '/history', '/analysis/s-3/report', '/compare?newer=s-3&older=s-2', '/settings', '/analyze']) {
    test(`no horizontal overflow on ${path}`, async ({ page }) => {
      const errors = watchErrors(page);
      await mockApi(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await noHorizontalOverflow(page);
      expect(errors).toEqual([]);
    });
  }

  test('report puts the score before the session details', async ({ page }) => {
    await mockApi(page);
    await page.goto('/analysis/s-3/report');
    const score = await page.getByText('Overall Performance Score').boundingBox();
    const details = await page.getByRole('region', { name: 'Session details' }).boundingBox();
    expect(score.y).toBeLessThan(details.y);
  });
});

test.describe('dark theme', () => {
  for (const path of ['/dashboard', '/history', '/analysis/s-3/report', '/settings']) {
    test(`renders ${path} in dark without errors`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript(() => localStorage.setItem('smartspeak.theme', 'dark'));
      await mockApi(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const { theme, bg, text } = await page.evaluate(() => ({
        theme: document.documentElement.getAttribute('data-theme'),
        bg: getComputedStyle(document.body).backgroundColor,
        text: getComputedStyle(document.querySelector('h1')).color,
      }));
      expect(theme).toBe('dark');
      expect(bg).toBe('rgb(18, 19, 22)');
      expect(text).toBe('rgb(236, 238, 241)');
      expect(errors).toEqual([]);
    });
  }

  test('the Settings switch changes the theme live', async ({ page }) => {
    await mockApi(page);
    await page.goto('/settings');
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('radio', { name: 'Light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });
});
