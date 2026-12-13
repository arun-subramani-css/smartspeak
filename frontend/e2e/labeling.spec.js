import { test, expect } from '@playwright/test';
import { mockApi, labelState } from './mockApi.js';

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('the report asks how the take felt and saves the rating', async ({ page }) => {
  const state = labelState();
  await mockApi(page, { state });
  await page.goto('/analysis/s-3/report');
  const card = page.getByTestId('take-rating');
  await expect(card.getByRole('heading', { name: 'How did this take feel?' })).toBeVisible();
  await card.getByRole('radiogroup', { name: 'How tense did it feel?' }).getByRole('radio', { name: '4' }).check();
  await card.getByRole('button', { name: 'Save my rating' }).click();
  await expect(card.getByText('Your rating is saved')).toBeVisible();
  expect(state.ratings).toEqual([expect.objectContaining({ felt_tension: 4, rater: 'self' })]);
});

test('posture frames are labeled from the keyboard with progress', async ({ page }) => {
  const state = labelState();
  await page.route('**/e2e-frames/*', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }));
  await mockApi(page, { state });
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Open the labeling page' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Label data' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Frame to label for posture' })).toHaveAttribute('src', '/e2e-frames/frame_0001.jpg');

  await page.keyboard.press('g');
  await expect(page.getByRole('img', { name: 'Frame to label for posture' })).toHaveAttribute('src', '/e2e-frames/frame_0005.jpg');
  await page.keyboard.press('p');
  await expect(page.getByTestId('label-progress')).toContainText('2 / 500');
  expect(state.posture.map((p) => p.label)).toEqual(['good', 'poor']);
});
