import { expect, test } from '@playwright/test';

/**
 * The demo "View as" control signs in for real: the session, the screens and the
 * permissions all follow the chosen person. Read-only, so it never changes demo data.
 */
test('View as switches the signed-in person and their interface', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('test@gmail.com');
  await page.getByLabel('Password').fill('password');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.getByRole('link', { name: /Acme CRM Implementation/ }).first().click();
  await expect(page).toHaveURL(/\/p\/[^/]+\/dashboard/);

  const viewAs = page.getByLabel('View as');
  await expect(viewAs).toHaveValue('test@gmail.com');
  await expect(page.locator('.role-chip')).toHaveText('Project Manager');

  await viewAs.selectOption('test+priya@gmail.com');
  await expect(page).toHaveURL(/\/p\/[^/]+\/dashboard/);
  await expect(page.getByLabel('View as')).toHaveValue('test+priya@gmail.com');
  await expect(page.locator('.role-chip')).toHaveText('Client Stakeholder');
  const me = await page.request.get('/api/auth/me').then((r) => r.json());
  expect(me.user.email).toBe('test+priya@gmail.com');
  await expect(page.getByRole('link', { name: 'Client Approvals' })).toBeVisible();

  await page.getByLabel('View as').selectOption('test+specialist@gmail.com');
  await expect(page.locator('.role-chip')).toHaveText('Implementation Specialist');
  await page.getByLabel('View as').selectOption('test@gmail.com');
  await expect(page.locator('.role-chip')).toHaveText('Project Manager');
});
