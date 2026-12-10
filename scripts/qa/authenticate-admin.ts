import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

// Use localhost consistently: origin validation compares scheme, hostname and port.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000';
const statePath = path.resolve('.auth', 'admin.json');

async function main(): Promise<void> {
  const browser = await chromium.launch({ headless: false });
  try {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(new URL('/login', baseURL).toString());
      await page.getByLabel('Email').fill('admin@awfishub.test');
      console.log('Enter the existing account password in the browser, then submit the sign-in form.');
      await page.getByLabel('Password').waitFor();
      await page.getByRole('button', { name: 'Sign in' }).waitFor();
      await page.waitForURL((url) => url.pathname !== '/login', { timeout: 5 * 60 * 1000 });
      await page.goto(new URL('/admin', baseURL).toString());
      await page.getByTestId('admin-workspace-overview').waitFor({ state: 'visible', timeout: 30_000 });
      await page.getByRole('link', {
  name: 'User Directory',
  exact: true,
}).waitFor({ state: 'visible' });
      await mkdir(path.dirname(statePath), { recursive: true });
      await context.storageState({ path: statePath });
      console.log('Verified operational Administrator access. Local Playwright state saved under .auth/admin.json (gitignored).');
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error('Administrator authentication setup failed:', error);
  process.exitCode = 1;
});
