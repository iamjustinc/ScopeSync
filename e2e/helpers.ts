import { expect, type Browser, type Page } from '@playwright/test';

export const P = '/p/PRJ-001';
export const PASSWORD = 'scopesync-demo';

export const PEOPLE = {
  maya: 'maya.chen@northbridge.example',
  daniel: 'daniel.ortiz@northbridge.example',
  priya: 'priya.nair@acme.example',
  laura: 'laura.kim@acme.example',
  marcus: 'marcus.lee@acme.example',
  tom: 'tom.becker@northbridge.example',
  ravi: 'ravi.patel@kestrel.example',
} as const;

/** Each person gets their own browser context, i.e. a separate authenticated session. */
export async function signIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  return page;
}

/** The "Current approved version" heading on a requirement page, e.g. "Current approved version: v1.0". */
export async function currentVersion(page: Page, req: string) {
  await page.goto(`${P}/requirements/${req}`);
  return page.locator('.card-green h2').innerText();
}
