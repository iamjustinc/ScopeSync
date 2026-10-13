import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * PRD §10 end-to-end demonstration, driven through the browser with a separate
 * authenticated session per person.
 */
async function signIn(browser: Browser, email: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('scopesync-demo');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  return page;
}

const P = '/p/PRJ-001';
const NEW_TEXT = 'Seven pipeline stages, including Partner Review, with required fields and a win probability for each stage.';

async function currentVersionOf(page: Page, req: string) {
  await page.goto(`${P}/requirements/${req}`);
  return page.locator('.card-green h2').innerText();
}

test('client request → specialist input → assessment → two client approvals → one new version', async ({ browser }) => {
  const laura = await signIn(browser, 'laura.kim@acme.example');
  const priya = await signIn(browser, 'priya.nair@acme.example');
  const maya = await signIn(browser, 'maya.chen@northbridge.example');
  const daniel = await signIn(browser, 'daniel.ortiz@northbridge.example');

  // 1. Client submits a request with a reason.
  await laura.goto(`${P}/requests/new`);
  await laura.getByLabel('Summary').fill('Add a Partner Review pipeline stage');
  await laura.getByLabel('Requested change').fill('Add a Partner Review stage between Qualification and Proposal.');
  await laura.getByLabel('Reason for the change').fill('Partner-sourced deals need a review step.');
  await laura.getByLabel(/REQ-003 Sales pipeline/).check();
  await laura.getByRole('button', { name: 'Submit Request' }).click();
  await expect(laura).toHaveURL(/requests\/CR-007$/);
  await expect(laura.locator('.page-header').getByText('Pending')).toBeVisible();

  // 2. Specialist contributes internal input.
  await daniel.goto(`${P}/requests/CR-007`);
  await daniel.getByLabel('Technical input from the implementation team').fill('Stage can be added in configuration; 6 hours including probability updates.');
  await daniel.getByRole('button', { name: 'Add Input' }).click();
  await expect(daniel.getByText('6 hours including probability updates')).toBeVisible();

  // 3. Manager records the assessment with the exact proposed revision.
  await maya.goto(`${P}/requests/CR-007`);
  await maya.getByLabel('Scope impact').fill('Adds one pipeline stage to REQ-003.');
  await maya.getByLabel('Timeline impact').fill('No change to milestones.');
  await maya.getByLabel('Estimated effort (hours)').fill('6');
  await maya.getByRole('button', { name: 'Add proposed change' }).click();
  await maya.locator('.item-editor').getByRole('combobox', { name: /^Requirement/ }).selectOption({ label: 'REQ-003 Sales pipeline and opportunity tracking (v1.0)' });
  await maya.getByLabel('Proposed description').fill(NEW_TEXT);
  await maya.getByLabel('Change summary').fill('Added Partner Review stage');
  await maya.getByRole('button', { name: 'Save Assessment' }).click();
  await expect(maya.getByText(/revision 1/).first()).toBeVisible();
  expect(await currentVersionOf(maya, 'REQ-003')).toContain('v1.0');

  // 4. Manager accepts with two client approvers; approved content unchanged.
  await maya.goto(`${P}/requests/CR-007/decision`);
  await maya.getByLabel(/Accept Proposed Change/).check();
  await maya.getByLabel('Reason for the decision').fill('Small configuration change requested by Acme.');
  await maya.getByLabel(/Laura Kim/).check();
  await maya.getByLabel(/Priya Nair/).check();
  await expect(maya.getByText(/Approved scope stays as it is until/)).toBeVisible();
  await maya.getByRole('button', { name: 'Save Decision' }).click();
  await expect(maya.locator('.page-header').getByText('Awaiting Client Approval')).toBeVisible();
  expect(await currentVersionOf(maya, 'REQ-003')).toContain('v1.0');
  await expect(maya.locator('.card-amber h2')).toContainText('v1.1');

  // The client does not receive internal specialist notes.
  await priya.goto(`${P}/requests/CR-007`);
  await expect(priya.getByText('Clarification with the client')).toBeVisible();
  await expect(priya.getByText('6 hours including probability updates')).toHaveCount(0);

  // An unlisted client cannot respond.
  const marcus = await signIn(browser, 'marcus.lee@acme.example');
  await marcus.goto(`${P}/approvals/CR-007`);
  await expect(marcus.getByText('Only the client approvers listed above can respond.')).toBeVisible();
  await expect(marcus.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  // 5. First client approves; content remains unchanged.
  await priya.goto(`${P}/approvals/CR-007`);
  await priya.getByRole('button', { name: 'Approve' }).click();
  await expect(priya.getByText('Awaiting client approval (1 of 2 received)')).toBeVisible();
  expect(await currentVersionOf(daniel, 'REQ-003')).toContain('v1.0');

  // 6. Second client approves; exactly one new approved version appears.
  await laura.goto(`${P}/approvals/CR-007`);
  await laura.getByLabel('Comments').fill('Approved for IT.');
  await laura.getByRole('button', { name: 'Approve' }).click();
  await expect(laura.getByText(/This approval cycle is closed/)).toBeVisible();

  // 7. Specialist sees the new requirement version after refresh; history kept.
  expect(await currentVersionOf(daniel, 'REQ-003')).toContain('v1.1');
  await daniel.reload();
  await expect(daniel.locator('.card-green')).toContainText(NEW_TEXT);
  const history = daniel.locator('table').filter({ hasText: 'What changed' });
  await expect(history.locator('tbody tr')).toHaveCount(2);
  await expect(history).toContainText('CR-007');

  // Dashboard and report show the chain.
  await maya.goto(`${P}/dashboard`);
  await expect(maya.locator('.ledger > div').filter({ hasText: 'Approved changes since baseline' }).locator('dd')).toHaveText('3');
  await maya.goto(`${P}/report?from=2026-01-01&to=2026-12-31`);
  const block = maya.locator('.report-request').filter({ hasText: 'CR-007' });
  await expect(block).toContainText('Complete: 2 of 2 approved');
  await expect(block).toContainText('REQ-003 v1.0 to v1.1');
});

test('issue clarification and a blocker update the records', async ({ browser }) => {
  const priya = await signIn(browser, 'priya.nair@acme.example');
  const daniel = await signIn(browser, 'daniel.ortiz@northbridge.example');

  await priya.goto(`${P}/issues?issue=ISS-003`);
  await priya.getByLabel('Add to the discussion').fill('Acme uses fiscal quarters starting in February.');
  await priya.getByRole('button', { name: 'Post Message' }).click();
  await expect(priya.getByText('Acme uses fiscal quarters starting in February.')).toBeVisible();
  await expect(priya.getByRole('button', { name: 'Save Issue' })).toHaveCount(0); // clients cannot resolve

  await daniel.goto(`${P}/issues?issue=ISS-003`);
  await daniel.getByLabel('Status').selectOption('resolved');
  await daniel.getByLabel('Resolution').fill('Fiscal quarters starting February, confirmed by Priya Nair.');
  await daniel.getByRole('button', { name: 'Save Issue' }).click();
  await expect(daniel.locator('.card').filter({ hasText: 'ISS-003 details' }).getByText('Resolved').first()).toBeVisible();

  await daniel.goto(`${P}/issues?tab=work`);
  const row = daniel.locator('tr').filter({ hasText: 'T-008' });
  await expect(row).toHaveCount(0); // T-008 belongs to Maya; "My tasks" shows only Daniel's
  await daniel.locator('tr').filter({ hasText: 'T-006' }).getByRole('button', { name: 'Update' }).click();
  await daniel.getByLabel('Progress status').selectOption('blocked');
  await daniel.getByLabel('Blocker').fill('Waiting for final KPI definitions from Acme.');
  await daniel.getByRole('button', { name: 'Save Update' }).click();
  await expect(daniel.getByText('Waiting for final KPI definitions from Acme.')).toBeVisible();

  await daniel.goto(`${P}/dashboard`);
  await expect(daniel.getByText(/2 blocked/)).toBeVisible();
});

test('a role switch is not possible without signing in, and other projects stay hidden', async ({ browser }) => {
  const ctx = await browser.newContext();
  const anon = await ctx.newPage();
  await anon.goto(`${P}/dashboard`);
  await expect(anon).toHaveURL(/\/login$/);
  const ravi = await signIn(browser, 'ravi.patel@kestrel.example');
  await ravi.goto(`${P}/dashboard`);
  await expect(ravi.getByText('This record does not exist or you do not have access to it.')).toBeVisible();
});

test('keyboard: skip link, focus moves to the first invalid field, small-screen menu', async ({ browser }) => {
  const maya = await signIn(browser, 'maya.chen@northbridge.example');
  await maya.goto(`${P}/requests/new`);
  await expect(maya.getByRole('heading', { name: 'Submit Client Request' })).toBeVisible();

  // First Tab stop is the skip link.
  await maya.keyboard.press('Tab');
  await expect(maya.getByRole('link', { name: 'Skip to main content' })).toBeFocused();

  // Submitting an empty form with the keyboard reports each field and focuses the first one.
  await maya.getByRole('button', { name: 'Submit Request' }).focus();
  await maya.keyboard.press('Enter');
  await expect(maya.getByText('Requested change is required.')).toBeVisible();
  await expect(maya.getByLabel('Requested change')).toBeFocused();
  await expect(maya).toHaveURL(/requests\/new$/);

  // Small screens: the closed menu is out of the tab order; Escape closes it and returns focus.
  await maya.setViewportSize({ width: 375, height: 812 });
  await expect(maya.locator('#sidebar')).toBeHidden();
  const toggle = maya.getByRole('button', { name: 'Toggle navigation' });
  await toggle.focus();
  await maya.keyboard.press('Enter');
  await expect(maya.locator('#sidebar')).toBeVisible();
  await expect(maya.locator('#sidebar nav a').first()).toBeFocused();
  await maya.keyboard.press('Escape');
  await expect(maya.locator('#sidebar')).toBeHidden();
  await expect(toggle).toBeFocused();
});
