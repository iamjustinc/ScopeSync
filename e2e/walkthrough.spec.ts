import { expect, test, type Page } from '@playwright/test';
import { currentVersion, P, PEOPLE, signIn } from './helpers';

/**
 * Follows docs/WALKTHROUGH.md step by step on the freshly seeded demo data.
 * Each person is a separate signed-in browser session.
 */
test.describe.serial('presentation walkthrough', () => {
  const pages: Record<string, Page> = {};
  const NEW_TEXT =
    'Seven pipeline stages, including Partner Review between Qualification and Proposal, with required fields and a win probability for each stage.';

  test.beforeAll(async ({ browser }) => {
    for (const k of ['maya', 'daniel', 'priya', 'laura', 'marcus'] as const) pages[k] = await signIn(browser, PEOPLE[k]);
  });

  test('0. Opening: dashboard and REQ-005 pending change', async () => {
    const maya = pages.maya;
    await maya.goto(`${P}/dashboard`);
    const metric = (label: string) => maya.locator('.metric').filter({ hasText: label }).locator('.metric-n');
    await expect(metric('Approved requirements')).toHaveText('7');
    await expect(metric('Pending requests')).toHaveText('3');
    await expect(metric('Approved changes')).toHaveText('2');
    await expect(metric('Unresolved risks')).toHaveText('3');
    await expect(maya.locator('.overview')).toContainText('33%');
    await maya.goto(`${P}/requirements`);
    const row = maya.locator('tr', { hasText: 'REQ-005' });
    await expect(row).toContainText('Change Pending');
    await expect(row).toContainText('v1.1');
    await expect(row).toContainText('CR-005 proposes v1.2');
  });

  test('1. Laura Kim submits a request', async () => {
    const laura = pages.laura;
    await laura.getByRole('link', { name: 'Acme CRM Implementation' }).first().click();
    await laura.getByRole('link', { name: 'Submit Request' }).click();
    await laura.getByLabel('Summary').fill('Add a Partner Review pipeline stage');
    await laura.getByLabel('Requested change').fill('Add a Partner Review stage between Qualification and Proposal.');
    await laura.getByLabel('Reason for the change').fill('Partner-sourced deals need a review step before a proposal goes out.');
    await laura.getByLabel(/REQ-003 Sales pipeline/).check();
    await laura.getByRole('button', { name: 'Submit Request' }).click();
    await expect(laura).toHaveURL(/requests\/CR-007$/);
    await expect(laura.locator('.page-header').getByText('Pending')).toBeVisible();
  });

  test('2. Daniel Ortiz adds internal specialist input', async () => {
    const daniel = pages.daniel;
    await daniel.goto(`${P}/requests/CR-007`);
    await daniel.getByLabel('Technical input from the implementation team').fill('Configuration only: add the stage and update stage probabilities. About 6 hours including testing.');
    await daniel.getByRole('button', { name: 'Add Input' }).click();
    await expect(daniel.getByText('About 6 hours including testing.')).toBeVisible();
  });

  test('3. Maya Chen saves the impact assessment; approved scope is unchanged', async () => {
    const maya = pages.maya;
    await maya.goto(`${P}/requests/CR-007`);
    await expect(maya.getByText('About 6 hours including testing.')).toBeVisible();
    await maya.getByLabel('Scope impact').fill('Adds one pipeline stage to REQ-003. No other requirement changes.');
    await maya.getByLabel('Timeline impact').fill('No change to milestones.');
    await maya.getByLabel('Timeline basis').selectOption('confirmed');
    await maya.getByLabel('Estimated effort (hours)').fill('6');
    await maya.getByRole('button', { name: 'Add proposed change' }).click();
    await maya.locator('.item-editor').getByRole('combobox', { name: /^Requirement/ }).selectOption({ label: 'REQ-003 Sales pipeline and opportunity tracking (v1.0)' });
    await maya.getByLabel('Proposed description').fill(NEW_TEXT);
    await maya.getByLabel('Change summary').fill('Added Partner Review stage');
    await maya.getByRole('button', { name: 'Save Assessment' }).click();
    await expect(maya.getByText('Last saved').first()).toBeVisible();
    await expect(maya.getByText(/revision 1/).first()).toBeVisible();
    expect(await currentVersion(maya, 'REQ-003')).toContain('v1.0');
  });

  test('4. Maya accepts with Priya Nair and Laura Kim as required approvers', async () => {
    const maya = pages.maya;
    await maya.goto(`${P}/requests/CR-007`);
    await maya.getByRole('link', { name: 'Record Decision' }).click();
    await maya.getByLabel(/Accept Proposed Change/).check();
    await maya.getByLabel('Reason for the decision').fill('Small configuration change; no milestone impact.');
    await expect(maya.getByLabel(/Laura Kim/)).toBeChecked(); // requester preselected
    await maya.getByLabel(/Priya Nair/).check();
    await expect(maya.getByText(/Approved scope stays as it is until/)).toBeVisible();
    await maya.getByRole('button', { name: 'Save Decision' }).click();
    await expect(maya.locator('.page-header').getByText('Awaiting Client Approval')).toBeVisible();
    expect(await currentVersion(maya, 'REQ-003')).toContain('v1.0');
    await expect(maya.getByText('Proposed version: v1.1')).toBeVisible();
    await expect(maya.getByText('This is not approved scope.')).toBeVisible();
  });

  test('5. Clients see the proposal without internal notes; an unlisted client cannot approve', async () => {
    await pages.priya.goto(`${P}/requests/CR-007`);
    await expect(pages.priya.getByText('Impact assessment')).toBeVisible();
    await expect(pages.priya.getByText('About 6 hours including testing.')).toHaveCount(0);
    await pages.marcus.goto(`${P}/approvals/CR-007`);
    await expect(pages.marcus.getByText('Only the client approvers listed above can respond.')).toBeVisible();
    await expect(pages.marcus.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  });

  test('6. Priya approves (1 of 2): REQ-003 is still v1.0', async () => {
    const priya = pages.priya;
    await priya.goto(`${P}/dashboard`);
    await expect(priya.getByRole('link', { name: /Client Approvals/ }).locator('.badge')).toHaveText('2');
    await priya.getByRole('link', { name: /Client Approvals/ }).click();
    await expect(priya.locator('tr', { hasText: 'CR-007' })).toContainText('Awaiting your response');
    await priya.goto(`${P}/approvals/CR-007`);
    await priya.getByLabel('Comments').fill('Approved for sales operations.');
    await priya.getByRole('button', { name: 'Approve' }).click();
    await expect(priya.getByText('Awaiting client approval (1 of 2 received)')).toBeVisible();
    expect(await currentVersion(pages.maya, 'REQ-003')).toContain('v1.0');
    await pages.maya.goto(`${P}/requirements`);
    await expect(pages.maya.locator('tr', { hasText: 'REQ-003' })).toContainText('Change Pending');
  });

  test('7. Laura approves (2 of 2): REQ-003 becomes v1.1, history kept', async () => {
    const laura = pages.laura;
    await laura.goto(`${P}/approvals/CR-007`);
    await laura.getByRole('button', { name: 'Approve' }).click();
    await expect(laura.getByText(/This approval cycle is closed/)).toBeVisible();
    await expect(laura.getByText(/Applied to approved scope as SC-003/)).toBeVisible();

    const daniel = pages.daniel;
    expect(await currentVersion(daniel, 'REQ-003')).toContain('v1.1');
    await expect(daniel.locator('.card-green')).toContainText(NEW_TEXT);
    const history = daniel.locator('table').filter({ hasText: 'What changed' });
    await expect(history.locator('tbody tr')).toHaveCount(2);
    await expect(history.locator('tbody tr').first()).toContainText('CR-007');
    await expect(history.locator('tbody tr').nth(1)).toContainText('Superseded');
    await pages.maya.goto(`${P}/dashboard`);
    await expect(pages.maya.locator('.metric').filter({ hasText: 'Approved changes' }).locator('.metric-n')).toHaveText('3');
  });

  test('8. Rejection: Maya assesses and rejects CR-006; REQ-006 unchanged', async () => {
    const maya = pages.maya;
    await maya.goto(`${P}/requests/CR-006`);
    await maya.getByLabel('Scope impact').fill('Replaces password sign-in for all 85 users; requires an identity provider integration not in scope.');
    await maya.getByLabel('Timeline impact').fill('Estimate: two additional weeks of integration and testing before go-live.');
    await maya.getByLabel('Estimated effort (hours)').fill('60');
    await maya.getByRole('button', { name: 'Save Assessment' }).click();
    await expect(maya.getByText(/revision 1/).first()).toBeVisible();
    await maya.getByRole('link', { name: 'Record Decision' }).click();
    await maya.getByLabel(/^Reject/).check();
    await maya.getByLabel('Reason for the decision').fill('Out of scope for this release; plan single sign-on as a phase 2 project.');
    await expect(maya.getByText('The request is closed. Approved scope stays as it is.')).toBeVisible();
    await maya.getByRole('button', { name: 'Save Decision' }).click();
    await expect(maya.locator('.page-header').getByText('Rejected')).toBeVisible();
    expect(await currentVersion(maya, 'REQ-006')).toContain('v1.0');
  });

  test('9. Clarification: Priya answers CR-004 (request) and ISS-003 (requirement); Daniel resolves the issue', async () => {
    const priya = pages.priya;
    await priya.goto(`${P}/requests/CR-004`);
    await priya.getByLabel('Answer the clarification question').fill('Yes. Users can attend training during the week of Nov 23.');
    await priya.getByRole('button', { name: 'Send Answer' }).click();
    await expect(priya.locator('.page-header').getByText('Pending')).toBeVisible();

    await priya.goto(`${P}/issues?issue=ISS-003`);
    await priya.getByLabel('Add to the discussion').fill('Acme uses fiscal quarters starting in February.');
    await priya.getByRole('button', { name: 'Post Message' }).click();
    await expect(priya.getByText('Acme uses fiscal quarters starting in February.')).toBeVisible();
    await expect(priya.getByRole('button', { name: 'Save Issue' })).toHaveCount(0);

    const daniel = pages.daniel;
    await daniel.goto(`${P}/issues?issue=ISS-003`);
    await daniel.getByLabel('Status').selectOption('resolved');
    await daniel.getByLabel('Resolution').fill('Forecast uses fiscal quarters starting in February. Confirmed by Priya Nair.');
    await daniel.getByRole('button', { name: 'Save Issue' }).click();
    await expect(daniel.locator('.card').filter({ hasText: 'ISS-003 details' }).locator('.card-header')).toContainText('Resolved');
  });

  test('10. Task progress: Daniel completes T-006; dashboard work rises to 44%', async () => {
    const daniel = pages.daniel;
    await daniel.goto(`${P}/dashboard`);
    await expect(daniel.locator('.overview')).toContainText('33%');
    await daniel.goto(`${P}/issues?tab=work`);
    await daniel.locator('tr').filter({ hasText: 'T-006' }).getByRole('button', { name: 'Update' }).click();
    await daniel.getByLabel('Progress status').selectOption('done');
    await daniel.getByLabel('Progress note').fill('All five standard reports built and reviewed.');
    await daniel.getByRole('button', { name: 'Save Update' }).click();
    await expect(daniel.locator('tr').filter({ hasText: 'T-006' })).toContainText('Done');
    await daniel.goto(`${P}/dashboard`);
    await expect(daniel.locator('.overview')).toContainText('44%');
    await expect(daniel.locator('.overview')).toContainText('4 of 9 tasks done');
  });

  test('11. Report: current status and historical as-of view', async () => {
    const maya = pages.maya;
    const today = new Date().toISOString().slice(0, 10);
    await maya.getByRole('link', { name: 'Report' }).click();
    await maya.getByLabel('Submitted from').fill('2026-08-01');
    await maya.getByLabel('Submitted to').fill(today);
    await maya.getByLabel('Status as of').fill('');
    await maya.getByRole('button', { name: 'Generate' }).click();
    const cr7 = maya.locator('.report-request').filter({ hasText: 'CR-007' });
    await expect(cr7).toContainText('Complete: 2 of 2 approved');
    await expect(cr7).toContainText('REQ-003 v1.0 to v1.1');
    await expect(maya.locator('.report-request').filter({ hasText: 'CR-006' })).toContainText('None. Approved scope is unchanged.');
    const totals = maya.locator('.report-totals tbody');
    await expect(totals.locator('tr', { hasText: 'Approved' }).first()).toContainText('3');
    await expect(totals.locator('tr', { hasText: 'Rejected' })).toContainText('2');
    await expect(totals.locator('tr', { hasText: 'Total requests in this report' })).toContainText('7');

    // Same records, reconstructed as they stood on Sep 30.
    await maya.getByLabel('Submitted from').fill('2026-09-01');
    await maya.getByLabel('Submitted to').fill('2026-09-30');
    await maya.getByLabel('Status as of').fill('2026-09-30');
    await maya.getByRole('button', { name: 'Generate' }).click();
    await expect(maya.getByText(/reconstructed from record history/)).toBeVisible();
    await expect(maya.locator('.report-request').filter({ hasText: 'CR-004' })).toContainText('Clarification Requested');
    await expect(maya.locator('.report-request').filter({ hasText: 'CR-006' })).toContainText('Pending');
    await expect(maya.locator('.report-totals tbody tr', { hasText: 'Total requests in this report' })).toContainText('5');
  });
});
