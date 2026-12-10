import { expect, test } from '@playwright/test';
import path from 'node:path';

test.use({ baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000', storageState: path.resolve('.auth/admin.json') });
const widths = [320, 375, 390, 768, 1440];

for (const width of widths) {
  test(`Admin overview has no horizontal overflow at ${width}px`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/admin');
    await expect(page.getByTestId('admin-workspace-overview')).toBeVisible({ timeout: 30_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow, `horizontal overflow at ${width}px`).toBe(false);
  });
}

test('mobile Admin sidebar opens, closes with Escape, and restores focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await expect(page.getByTestId('admin-workspace-overview')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#admin-workspace-sidebar')).toBeHidden();
  const trigger = page.locator('#admin-mobile-menu-trigger');
  await expect(trigger).toBeVisible();
  const controls = await trigger.getAttribute('aria-controls');
  expect(controls).toBeTruthy();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.focus();
  await trigger.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const drawer = page.getByRole('dialog', { name: 'Administrator navigation' });
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText('User Directory');
  await expect(drawer.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Tab');
  const firstTab = await page.evaluate(() => document.activeElement?.closest('[role=dialog]') !== null);
  expect(firstTab).toBe(true);
  await page.keyboard.press('Shift+Tab');
  const reverseTab = await page.evaluate(() => document.activeElement?.closest('[role=dialog]') !== null);
  expect(reverseTab).toBe(true);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('closed mobile navigation is skipped and selecting a link closes drawer', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/admin');
  await expect(page.getByTestId('admin-workspace-overview')).toBeVisible({ timeout: 30_000 });
  const trigger = page.locator('#admin-mobile-menu-trigger');
  await trigger.focus();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.closest('#admin-workspace-sidebar') === null)).toBe(true);
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: 'Administrator navigation' });
  const usersLink = drawer.getByRole('link', { name: 'User Directory', exact: true });
  await usersLink.click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(drawer).toBeHidden();
});

test('desktop Admin sidebar can collapse and expand', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin');
  await expect(page.getByTestId('admin-workspace-overview')).toBeVisible({ timeout: 30_000 });
  const sidebar = page.locator('#admin-workspace-sidebar');
  const collapse = sidebar.getByRole('button', { name: 'Collapse sidebar' });
  await expect(collapse).toBeVisible();
  await collapse.click();
  const expand = sidebar.getByRole('button', { name: 'Expand sidebar' });
  await expect(expand).toBeVisible();
  await expand.click({ force: true });
  await expect(sidebar.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible();
});

