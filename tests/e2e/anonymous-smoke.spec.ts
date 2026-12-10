import { expect, test } from '@playwright/test';

test('login page is reachable and presents the sign-in form', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: /sign in|log in/i })).toBeVisible();
  await expect(page.getByLabel(/email/i)).toBeVisible();
  await expect(page.getByLabel(/password/i)).toBeVisible();
  await page.screenshot({ path: 'test-results/login-anonymous.png', fullPage: true });
});

test('anonymous identity endpoint does not return an employee identity', async ({ request }) => {
  const response = await request.get('/api/me');
  expect(response.status()).toBe(401);
  const body = await response.json();
  expect(body).not.toHaveProperty('employee');
});

test('protected employee page requires an authenticated session', async ({ page }) => {
  await page.goto('/employees');
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  await expect(page.getByLabel(/email/i)).toBeVisible();
});

test('anonymous direct access to the Administrator route returns to login', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  expect(new URL(page.url()).searchParams.get('next')).toBe('/admin');
  await expect(page.getByRole('heading', { name: /administrator overview/i })).toHaveCount(0);
});

for (const route of ['/admin/users', '/admin/roles', '/admin/audit']) {
  test(`anonymous access to ${route} preserves its login return path`, async ({ page }) => {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login(?:\?|$)/);
    expect(new URL(page.url()).searchParams.get('next')).toBe(route);
  });
}
