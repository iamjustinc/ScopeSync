import { expect, test } from '@playwright/test';
import { P, PEOPLE, signIn } from './helpers';

test('unauthenticated visitors are sent to sign in', async ({ browser }) => {
  const anon = await (await browser.newContext()).newPage();
  await anon.goto(`${P}/dashboard`);
  await expect(anon).toHaveURL(/\/login$/);
});

test('a member of another project cannot open Acme records', async ({ browser }) => {
  const ravi = await signIn(browser, PEOPLE.ravi);
  for (const path of ['/dashboard', '/requests/CR-005', '/requirements/REQ-005', '/report']) {
    await ravi.goto(`${P}${path}`);
    await expect(ravi.getByText('This record does not exist or you do not have access to it.')).toBeVisible();
  }
});

test('the account manager has a read-only view', async ({ browser }) => {
  const tom = await signIn(browser, PEOPLE.tom);
  await tom.goto(`${P}/dashboard`);
  await expect(tom.getByText('Unresolved risks (3)')).toBeVisible();
  await expect(tom.getByRole('button', { name: 'Add risk' })).toHaveCount(0);
  await expect(tom.getByRole('link', { name: 'Submit Request' })).toHaveCount(0);
  await tom.goto(`${P}/requests/CR-005`);
  await expect(tom.getByText('Specialist input')).toBeVisible(); // internal notes: proposed Yes for account managers
  await expect(tom.getByRole('button', { name: 'Post Message' })).toHaveCount(0);
});
