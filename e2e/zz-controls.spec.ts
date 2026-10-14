import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * Drives the controls the two-approver story does not touch, through the browser, in a
 * project created by the test itself: project creation, baseline editor, search and filters,
 * team, project details, risks, tasks, clarification, rejection, client decline, issues,
 * report controls and activity. Runs after the other spec so its records never shift theirs.
 */
async function signIn(browser: Browser, email: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('password');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  return page;
}

test.describe.configure({ mode: 'serial' });

let maya: Page, sam: Page, laura: Page, marcus: Page;
let P = '';

test.beforeAll(async ({ browser }) => {
  maya = await signIn(browser, 'test@gmail.com');
  sam = await signIn(browser, 'test+sam@gmail.com');
  laura = await signIn(browser, 'test+laura@gmail.com');
  marcus = await signIn(browser, 'test+marcus@gmail.com');
});

test('UC1/UC2: create a project, assign members, edit and record the baseline, then it is locked', async () => {
  await maya.getByRole('link', { name: 'Create Project' }).click();
  // validation first
  await maya.getByRole('button', { name: 'Create Workspace' }).click();
  await expect(maya.getByText('Project name is required.').first()).toBeVisible();
  await expect(maya.getByText('Select a client organization.').first()).toBeVisible();

  await maya.getByLabel('Project name').fill('Controls Check');
  await maya.getByLabel('Description').fill('Workspace created by the browser test.');
  await maya.getByLabel('Client organization').selectOption({ label: 'Acme Corporation' });
  await maya.getByLabel('Status').selectOption('active');
  await maya.getByLabel('Start date').fill('2026-10-01');
  await maya.getByLabel('Go-live date').fill('2026-09-01');
  await maya.getByLabel('Add Sam Rivera').check();
  await maya.getByLabel('Role for Sam Rivera').selectOption('specialist');
  await maya.getByLabel('Add Laura Kim').check();
  await maya.getByLabel('Add Marcus Lee').check();
  await maya.getByRole('button', { name: 'Create Workspace' }).click();
  await expect(maya.getByText('Go-live cannot be before the start date.').first()).toBeVisible();
  await maya.getByLabel('Go-live date').fill('2026-12-18');
  await maya.getByRole('button', { name: 'Create Workspace' }).click();
  await expect(maya).toHaveURL(/\/p\/PRJ-\d+\/scope$/);
  P = new URL(maya.url()).pathname.replace(/\/scope$/, '');

  // baseline editor: add, remove, save draft, reload, validate, record
  await expect(maya.getByRole('heading', { name: 'Record Approved Scope' })).toBeVisible();
  await maya.getByLabel('Requirement 1 title').fill('Order intake form');
  await maya.getByLabel('Requirement 1 description').fill('Customers place orders through one intake form.');
  await maya.getByLabel('Requirement 1 owner').selectOption({ label: 'Sam Rivera' });
  await maya.getByRole('button', { name: 'Add Requirement' }).click();
  await maya.getByLabel('Requirement 2 title').fill('Order status page');
  await maya.getByLabel('Requirement 2 description').fill('Customers see the status of each order.');
  await maya.getByLabel('Requirement 2 owner').selectOption({ label: 'Maya Chen' });
  await maya.getByRole('button', { name: 'Add Requirement' }).click();
  await maya.getByLabel('Requirement 3 title').fill('To be removed');
  await maya.getByRole('button', { name: 'Remove requirement 3' }).click();
  await expect(maya.getByLabel('Requirement 3 title')).toHaveCount(0);
  await maya.getByRole('button', { name: 'Add Deliverable' }).click();
  await maya.getByLabel('Deliverable 1 name').fill('Pilot environment');
  await maya.getByLabel('Deliverable 1 owner').selectOption({ label: 'Sam Rivera' });
  await maya.getByLabel('Deliverable 1 due date').fill('2026-11-20');
  await maya.getByRole('button', { name: 'Save Draft' }).click();
  await expect(maya.getByText('Draft saved. It is not approved scope until recorded.').first()).toBeVisible();
  await maya.reload();
  await expect(maya.getByLabel('Requirement 2 title')).toHaveValue('Order status page');
  await expect(maya.getByLabel('Deliverable 1 name')).toHaveValue('Pilot environment');

  // a draft is not approved scope
  await maya.goto(`${P}/requirements`);
  await expect(maya.getByText('No approved requirements yet.').first()).toBeVisible();
  await maya.goto(`${P}/scope`);
  // dismissing the confirmation records nothing
  maya.once('dialog', (d) => d.dismiss());
  await maya.getByRole('button', { name: 'Record Approved Scope' }).click();
  await expect(maya.getByRole('button', { name: 'Save Draft' })).toBeVisible();
  maya.once('dialog', (d) => d.accept());
  await maya.getByRole('button', { name: 'Record Approved Scope' }).click();
  await expect(maya.getByText('Record who approved the baseline.').first()).toBeVisible();
  await maya.getByLabel('Approved by').fill('Laura Kim, IT Director, Acme Corporation');
  await maya.getByLabel('Approval date').fill('2026-10-06');
  maya.once('dialog', (d) => d.accept());
  await maya.getByRole('button', { name: 'Record Approved Scope' }).click();
  await expect(maya.getByText('Approved baseline v1.0 recorded.').first()).toBeVisible();

  // locked: no editing controls remain, for the manager or anyone else
  await expect(maya.getByRole('button', { name: 'Save Draft' })).toHaveCount(0);
  await expect(maya.getByRole('button', { name: 'Add Requirement' })).toHaveCount(0);
  await expect(maya.getByLabel('Requirement 1 title')).toHaveCount(0);
  await expect(maya.getByText('Baseline v1.0').first()).toBeVisible();
  await expect(maya.getByText('Pilot environment').first()).toBeVisible();
  await laura.goto(`${P}/scope`);
  await expect(laura.getByText('Order intake form').first()).toBeVisible();
  await expect(laura.getByRole('button', { name: 'Save Draft' })).toHaveCount(0);
});

test('UC7: requirements search and filters, detail and history', async () => {
  await maya.goto(`${P}/requirements`);
  await expect(maya.getByText('2 of 2 requirements').first()).toBeVisible();
  await maya.getByLabel('Search by ID or title').fill('status');
  await expect(maya.getByText('1 of 2 requirements').first()).toBeVisible();
  await expect(maya.getByRole('link', { name: 'REQ-002' })).toBeVisible();
  await maya.getByLabel('Search by ID or title').fill('REQ-001');
  await expect(maya.getByRole('link', { name: 'REQ-001' })).toBeVisible();
  await expect(maya.getByRole('link', { name: 'REQ-002' })).toHaveCount(0);
  await maya.getByLabel('Search by ID or title').fill('');
  await maya.getByLabel('Filter by owner').selectOption({ label: 'Sam Rivera' });
  await expect(maya.getByText('1 of 2 requirements').first()).toBeVisible();
  await maya.getByLabel('Filter by owner').selectOption('');
  await maya.getByLabel('Filter by status').selectOption('change_pending');
  await expect(maya.getByText('No requirements match these filters.').first()).toBeVisible();
  await maya.getByLabel('Filter by status').selectOption('approved');
  await expect(maya.getByText('2 of 2 requirements').first()).toBeVisible();
  await maya.getByRole('link', { name: 'View Details' }).first().click();
  await expect(maya.getByText('Initial approved scope').first()).toBeVisible();
  await expect(maya.getByText('Current approved').first()).toBeVisible();
  await maya.getByText('Show the text of every version').click();
  await expect(maya.getByText('Customers place orders through one intake form.').nth(1)).toBeVisible();
  await maya.getByRole('link', { name: 'Back to Requirements' }).click();
  await expect(maya).toHaveURL(new RegExp(`${P}/requirements$`));
});

test('Team: add, change role and remove a member; details and risks on the dashboard', async () => {
  await maya.goto(`${P}/team`);
  await expect(maya.getByText('4 members').first()).toBeVisible();
  await maya.getByLabel('Person').selectOption({ label: 'Tom Becker (Northbridge Consulting)' });
  await maya.getByLabel('Role', { exact: true }).selectOption('account_manager');
  await maya.getByRole('button', { name: 'Add Member' }).click();
  await expect(maya.getByText('Member added.').first()).toBeVisible();
  await expect(maya.getByText('5 members').first()).toBeVisible();
  await maya.getByLabel('Role for Tom Becker').selectOption('specialist');
  await expect(maya.getByText('Tom Becker is now Implementation Specialist.').first()).toBeVisible();
  await maya.reload();
  await expect(maya.getByLabel('Role for Tom Becker')).toHaveValue('specialist');
  maya.once('dialog', (d) => d.accept());
  await maya.getByRole('row', { name: /Tom Becker/ }).getByRole('button', { name: 'Remove' }).click();
  await expect(maya.getByText('Tom Becker removed.').first()).toBeVisible();
  await expect(maya.getByText('4 members').first()).toBeVisible();
  // a client sees the team but cannot manage it
  await laura.goto(`${P}/team`);
  await expect(laura.getByText('4 members').first()).toBeVisible();
  await expect(laura.getByRole('button', { name: 'Add Member' })).toHaveCount(0);
  await expect(laura.getByRole('button', { name: 'Remove' })).toHaveCount(0);

  await maya.goto(`${P}/dashboard`);
  await maya.getByRole('button', { name: 'Edit details' }).click();
  await maya.getByLabel('Phase').fill('Pilot');
  await maya.getByLabel('Next milestone').fill('Pilot ready');
  await maya.getByLabel('Milestone date').fill('2026-11-20');
  await maya.getByRole('button', { name: 'Save details' }).click();
  await expect(maya.getByText('Project details saved.').first()).toBeVisible();
  await expect(maya.locator('.overview-hero')).toContainText('Pilot ready');

  // Sidebar: no project block; permissions live in a compact, keyboard-operable disclosure.
  const sidebar = maya.locator('#sidebar');
  await expect(sidebar).not.toContainText('Current project');
  await expect(sidebar.getByRole('link')).toHaveCount(12); // brand, All projects and ten project destinations
  await expect(maya.locator('.topbar')).toContainText('Project Manager');
  const access = sidebar.locator('details.access');
  await expect(access.getByText('Respond to client approvals')).toBeHidden();
  await access.locator('summary').focus();
  await maya.keyboard.press('Enter');
  await expect(access.getByText('Respond to client approvals')).toBeVisible();
  await expect(access).toContainText('Your role on this project: Project Manager');
  await maya.keyboard.press('Enter');
  await expect(access.getByText('Respond to client approvals')).toBeHidden();

  // Risks are secondary detail: collapsed, labelled with a count, opened by keyboard or by its link.
  const risks = maya.locator('#risks');
  await expect(risks.locator('summary')).toContainText('Unresolved risks');
  await expect(risks.getByRole('button', { name: 'Add risk' })).toBeHidden();
  await maya.locator('.ledger').getByRole('link', { name: 'Unresolved risks' }).click();
  await expect(risks.getByRole('button', { name: 'Add risk' })).toBeVisible();
  await risks.locator('summary').focus();
  await maya.keyboard.press('Space');
  await expect(risks.getByRole('button', { name: 'Add risk' })).toBeHidden();
  await maya.keyboard.press('Space');
  await expect(risks).toContainText('No unresolved risks.');
  await risks.getByRole('button', { name: 'Add risk' }).click();
  await risks.getByRole('button', { name: 'Add risk' }).click(); // submit empty
  await expect(risks.getByText('Title is required.').first()).toBeVisible();
  await risks.getByLabel('Title').fill('Pilot users not named');
  await risks.getByLabel('Description').fill('Acme has not named the pilot users.');
  await risks.getByLabel('Severity').selectOption('high');
  await risks.getByLabel('Owner').selectOption({ label: 'Sam Rivera' });
  await risks.getByRole('button', { name: 'Add risk' }).click();
  await expect(maya.getByText('Risk recorded.').first()).toBeVisible();
  await expect(risks.getByRole('row', { name: /RSK-001/ })).toContainText('High');
  await expect(maya.locator('.ledger > div').filter({ hasText: 'Unresolved risks' }).locator('dd')).toHaveText('1');
  await sam.goto(`${P}/dashboard`);
  await sam.locator('#risks > summary').click();
  await expect(sam.locator('#risks')).toContainText('Pilot users not named');
  await expect(sam.locator('#risks').getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await laura.goto(`${P}/dashboard`);
  await expect(laura.locator('#risks')).toHaveCount(0);
  await risks.getByRole('button', { name: 'Edit' }).click();
  await risks.getByLabel('Status').selectOption('resolved');
  await risks.getByRole('button', { name: 'Save risk' }).click();
  await expect(risks.getByText(/resolution/i).first()).toBeVisible();
  await risks.getByLabel('Resolution').fill('Pilot users named by Laura Kim.');
  await risks.getByRole('button', { name: 'Save risk' }).click();
  await expect(maya.getByText('RSK-001 saved.').first()).toBeVisible();
  await expect(risks).toContainText('No unresolved risks.');
});

test('UC9: create, filter and update tasks; blocker reaches the dashboard', async () => {
  await maya.goto(`${P}/issues?tab=work`);
  await expect(maya.getByText('No work recorded.').first()).toBeVisible();
  await maya.getByRole('button', { name: 'New Task' }).click();
  await maya.getByRole('button', { name: 'Create Task' }).click();
  await expect(maya.getByText('Title is required.').first()).toBeVisible();
  await maya.getByLabel(/^Title/).fill('Build the intake form');
  await maya.getByLabel('Assignee', { exact: true }).selectOption({ label: 'Sam Rivera' });
  await maya.getByLabel('Requirement', { exact: true }).selectOption({ label: 'REQ-001 Order intake form' });
  await maya.getByLabel('Due date', { exact: true }).fill('2026-11-10');
  await maya.getByRole('button', { name: 'Create Task' }).click();
  await expect(maya.getByText('Task created.').first()).toBeVisible();
  await expect(maya.getByRole('row', { name: /T-001/ })).toContainText('Not Started');
  await maya.getByLabel('Filter by status').selectOption('done');
  await expect(maya.getByText('No work recorded.').first()).toBeVisible();
  await maya.getByLabel('Filter by status').selectOption('');
  await maya.getByLabel('Filter by assignee').selectOption({ label: 'Maya Chen' });
  await expect(maya.getByRole('row', { name: /T-001/ })).toHaveCount(0);
  await maya.getByLabel('Filter by assignee').selectOption({ label: 'Sam Rivera' });
  await expect(maya.getByRole('row', { name: /T-001/ })).toBeVisible();
  await maya.getByLabel('My tasks').check();
  await expect(maya.getByText('No tasks are assigned to you.').first()).toBeVisible();

  await sam.goto(`${P}/issues?tab=work`);
  await expect(sam.getByRole('button', { name: 'New Task' })).toHaveCount(0);
  await sam.getByRole('row', { name: /T-001/ }).getByRole('button', { name: 'Update' }).click();
  await expect(sam.getByLabel('Assignee', { exact: true })).toHaveCount(0); // specialists cannot reassign
  await sam.getByLabel('Progress status').selectOption('blocked');
  await sam.getByRole('button', { name: 'Save Update' }).click();
  await expect(sam.getByText(/blocker description is required/i).first()).toBeVisible();
  await sam.getByLabel('Blocker').fill('Waiting for the field list from Acme.');
  await sam.getByRole('button', { name: 'Save Update' }).click();
  await expect(sam.getByText('T-001 updated.').first()).toBeVisible();
  await sam.reload();
  await expect(sam.getByRole('row', { name: /T-001/ })).toContainText('Waiting for the field list from Acme.');
  await maya.goto(`${P}/dashboard`);
  await expect(maya.getByText('Blocked work').first()).toBeVisible();
  await expect(maya.getByText('Waiting for the field list from Acme.').first()).toBeVisible();
  await expect(maya.getByText('0 of 1 tasks done').first()).toBeVisible();
  await laura.goto(`${P}/issues`);
  await expect(laura.getByRole('tab', { name: 'Assigned Work' })).toHaveCount(0);
});

test('UC3/UC4/UC5/UC10: clarification round trip, rejection, and request filters', async () => {
  await laura.goto(`${P}/requests/new`);
  await laura.getByLabel('Requested change').fill('Let customers attach a purchase order file.');
  await laura.getByLabel('Reason for the change').fill('Procurement requires a PO on every order.');
  await laura.getByLabel(/REQ-001 Order intake form/).check();
  await laura.getByRole('button', { name: 'Submit Request' }).click();
  await expect(laura).toHaveURL(new RegExp(`${P}/requests/CR-001$`));
  await expect(laura.locator('.page-header').getByText('Pending').first()).toBeVisible();
  // cancel creates nothing
  await laura.goto(`${P}/requests/new`);
  await laura.getByLabel('Requested change').fill('Abandoned');
  await laura.getByRole('button', { name: 'Cancel' }).click();
  await expect(laura.getByText('1 of 1 requests').first()).toBeVisible();

  await maya.goto(`${P}/requests/CR-001`);
  await maya.getByRole('link', { name: 'Record Decision' }).click();
  await expect(maya.getByLabel(/Accept Proposed Change/)).toBeDisabled(); // not assessed yet
  await maya.getByLabel(/Request Clarification/).check();
  await maya.getByLabel('Question for the client').fill('Which file types and what size limit?');
  await maya.getByRole('button', { name: 'Save Decision' }).click();
  await expect(maya.locator('.page-header').getByText('Clarification Requested').first()).toBeVisible();

  await laura.goto(`${P}/requests/CR-001`);
  await expect(laura.getByText('Which file types and what size limit?').first()).toBeVisible();
  await laura.getByLabel('Answer the clarification question').fill('PDF only, up to 10 MB.');
  await laura.getByRole('button', { name: 'Send Answer' }).click();
  await expect(laura.locator('.page-header').getByText('Pending').first()).toBeVisible();
  await laura.reload();
  await expect(laura.getByText('PDF only, up to 10 MB.').first()).toBeVisible();

  // manager resumes the assessment, then rejects
  await maya.goto(`${P}/requests/CR-001`);
  await expect(maya.getByText('PDF only, up to 10 MB.').first()).toBeVisible();
  await maya.getByRole('link', { name: 'Start the assessment' }).click();
  await maya.getByRole('button', { name: 'Save Assessment' }).click();
  await expect(maya.getByText('Scope impact is required.').first()).toBeVisible();
  await maya.getByLabel('Scope impact').fill('Adds a file upload to REQ-001.');
  await maya.getByLabel('Timeline impact').fill('Pilot moves one week.');
  await maya.getByLabel('Estimated effort (hours)').fill('24');
  await maya.getByRole('button', { name: 'Add proposed change' }).click();
  await maya.locator('.item-editor').getByRole('combobox', { name: /^Requirement/ }).selectOption({ label: 'REQ-001 Order intake form (v1.0)' });
  await maya.getByLabel('Proposed description').fill('Customers place orders through one intake form and can attach a PDF purchase order.');
  await maya.getByLabel('Change summary').fill('Added PO attachment');
  await maya.getByRole('button', { name: 'Save Assessment' }).click();
  await expect(maya.getByText(/Assessment saved \(revision 1\)/).first()).toBeVisible();
  await maya.getByRole('link', { name: 'Record Decision' }).click();
  await maya.getByLabel(/^Reject/).check();
  await maya.getByRole('button', { name: 'Save Decision' }).click();
  await expect(maya.getByText('Reason for the decision is required.').first()).toBeVisible();
  await maya.getByLabel('Reason for the decision').fill('File storage is outside the agreed hosting plan.');
  await maya.getByRole('button', { name: 'Save Decision' }).click();
  await expect(maya.locator('.page-header').getByText('Rejected').first()).toBeVisible();
  await expect(maya.getByText('File storage is outside the agreed hosting plan.').first()).toBeVisible();
  await expect(maya.getByRole('link', { name: 'Record Decision' })).toHaveCount(0);
  await maya.goto(`${P}/requirements/REQ-001`);
  await expect(maya.locator('.card-green h2')).toContainText('v1.0');
  await expect(maya.locator('.card-amber')).toHaveCount(0);

  // second request, to exercise the list filters
  await laura.goto(`${P}/requests/new`);
  await laura.getByLabel('Requested change').fill('Email customers when an order ships.');
  await laura.getByLabel('Reason for the change').fill('Support gets too many status calls.');
  await laura.getByLabel(/REQ-002 Order status page/).check();
  await laura.getByRole('button', { name: 'Submit Request' }).click();
  await expect(laura).toHaveURL(new RegExp(`${P}/requests/CR-002$`));
  await maya.goto(`${P}/requests`);
  await expect(maya.getByText('2 of 2 requests').first()).toBeVisible();
  await maya.getByLabel('Filter by status').selectOption('rejected');
  await expect(maya.getByText('1 of 2 requests').first()).toBeVisible();
  await expect(maya.getByRole('link', { name: 'CR-001' })).toBeVisible();
  await maya.getByLabel('Filter by status').selectOption('');
  await maya.getByLabel('Search by ID or change').fill('ships');
  await expect(maya.getByRole('link', { name: 'CR-002' })).toBeVisible();
  await expect(maya.getByRole('link', { name: 'CR-001' })).toHaveCount(0);
  await maya.getByLabel('Search by ID or change').fill('');
  await maya.getByLabel('Filter by submitter').selectOption({ label: 'Laura Kim' });
  await expect(maya.getByText('2 of 2 requests').first()).toBeVisible();
  await maya.getByLabel('Filter by submitter').selectOption('');
  await maya.getByLabel('My requests').click();
  await expect(maya.getByLabel('My requests')).toBeChecked();
  await expect(maya.getByText(/0 of 2 requests|No requests/).first()).toBeVisible();
  await laura.goto(`${P}/requests`);
  await laura.getByLabel('My requests').click();
  await expect(laura.getByLabel('My requests')).toBeChecked();
  await expect(laura.getByText('2 of 2 requests').first()).toBeVisible();
});

test('UC6: a designated client declines in the browser; scope and history are preserved', async () => {
  await maya.goto(`${P}/requests/CR-002`);
  await maya.getByRole('link', { name: 'Start the assessment' }).click();
  await maya.getByLabel('Scope impact').fill('Adds a shipping email to REQ-002.');
  await maya.getByLabel('Timeline impact').fill('None.');
  await maya.getByRole('button', { name: 'Add proposed change' }).click();
  await maya.locator('.item-editor').getByRole('combobox', { name: /^Requirement/ }).selectOption({ label: 'REQ-002 Order status page (v1.0)' });
  await maya.getByLabel('Proposed description').fill('Customers see the status of each order and get an email when it ships.');
  await maya.getByLabel('Change summary').fill('Added shipping email');
  await maya.getByRole('button', { name: 'Save Assessment' }).click();
  await expect(maya.getByText(/Assessment saved \(revision 1\)/).first()).toBeVisible();
  await maya.getByRole('link', { name: 'Record Decision' }).click();
  await maya.getByLabel(/Accept Proposed Change/).check();
  await maya.getByLabel('Reason for the decision').fill('Reduces support load.');
  await maya.getByLabel(/Laura Kim/).check();
  await maya.getByLabel(/Marcus Lee/).check();
  await maya.getByRole('button', { name: 'Save Decision' }).click();
  await expect(maya.locator('.page-header').getByText('Awaiting Client Approval').first()).toBeVisible();
  await expect(maya.getByText('0 of 2', { exact: false }).first()).toBeVisible();

  // manager sees the approval page but has no response controls
  await maya.goto(`${P}/approvals/CR-002`);
  await expect(maya.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await marcus.goto(`${P}/approvals`);
  await marcus.getByRole('link', { name: /CR-002/ }).first().click();
  marcus.on('dialog', (d) => d.accept());
  await marcus.getByRole('button', { name: 'Decline' }).click();
  await expect(marcus.getByText(/comment is required when declining/i).first()).toBeVisible();
  await marcus.getByLabel('Comments').fill('We already send shipping emails from the warehouse system.');
  await marcus.getByRole('button', { name: 'Decline' }).click();
  await expect(marcus.getByText('You declined the change. Approved scope is unchanged.').first()).toBeVisible();
  await expect(marcus.getByRole('button', { name: 'Decline' })).toHaveCount(0);

  await laura.goto(`${P}/approvals/CR-002`);
  await expect(laura.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await maya.goto(`${P}/requests/CR-002`);
  await expect(maya.locator('.page-header').getByText('Rejected').first()).toBeVisible();
  await expect(maya.getByText(/Declined by client approver Marcus Lee/).first()).toBeVisible();
  await expect(maya.getByText('Reduces support load.').first()).toBeVisible(); // manager acceptance retained
  await maya.goto(`${P}/requirements/REQ-002`);
  await expect(maya.locator('.card-green h2')).toContainText('v1.0');
  await maya.goto(`${P}/dashboard`);
  await expect(maya.locator('.ledger > div').filter({ hasText: 'Approved changes since baseline' }).locator('dd')).toHaveText('0');
});

test('UC8, report controls and activity links', async () => {
  await sam.goto(`${P}/requirements/REQ-002`);
  await sam.getByRole('button', { name: 'Flag Issue' }).click();
  await sam.getByLabel('What is unclear, missing or conflicting?').fill('Which statuses does the page show?');
  await sam.getByRole('button', { name: 'Flag Issue' }).last().click();
  await expect(sam).toHaveURL(/issues\?issue=ISS-001/);
  await expect(sam.getByText('ISS-001 details').first()).toBeVisible();
  await maya.goto(`${P}/requirements`);
  await expect(maya.getByRole('row', { name: /REQ-002/ })).toContainText('Issue Open');

  await maya.goto(`${P}/report`);
  await maya.getByLabel('Submitted from').fill('2026-01-01');
  await maya.getByLabel('Submitted to').fill('2099-12-31');
  await maya.getByRole('button', { name: 'Generate' }).click();
  await expect(maya.getByText('Requests submitted during the reporting period (2)').first()).toBeVisible();
  await expect(maya.getByText('Total requests in this report').first()).toBeVisible();
  await expect(maya.getByText('Request details: requests with no accepted change (2)').first()).toBeVisible();
  await expect(maya.getByText('Request details: changes accepted by the project manager (0)').first()).toBeVisible();
  await expect(maya.locator('.report-request').filter({ hasText: 'CR-002' })).toContainText('None. Approved scope is unchanged.');
  // a client decline is reported as rejected, with the declining approver, never as applied
  await expect(maya.locator('.report-request').filter({ hasText: 'CR-002' })).toContainText('Declined (0 of 2 approved)');
  await expect(maya.locator('.report-request').filter({ hasText: 'CR-002' })).toContainText('Marcus Lee');
  await expect(maya.getByRole('button', { name: 'Print / Save as PDF' })).toBeEnabled();
  await maya.getByLabel('Status as of').fill('2026-09-30');
  await maya.getByRole('button', { name: 'Generate' }).click();
  await expect(maya.getByText('Requests submitted during the reporting period (0)').first()).toBeVisible();
  await expect(maya.getByText(/reconstructed from record history/).first()).toBeVisible();
  await laura.goto(`${P}/report?from=2026-01-01&to=2099-12-31`);
  await expect(laura.getByText('Requests submitted during the reporting period (2)').first()).toBeVisible();

  await maya.goto(`${P}/activity`);
  await expect(maya.getByText('Maya Chen recorded the approved baseline v1.0', { exact: false }).first()).toBeVisible();
  await expect(maya.getByText(/Marcus Lee declined the proposed change in CR-002/).first()).toBeVisible();
  await maya.getByRole('link', { name: /Laura Kim submitted CR-001/ }).click();
  await expect(maya).toHaveURL(new RegExp(`${P}/requests/CR-001$`));
  await laura.goto(`${P}/activity`);
  await expect(laura.getByText(/submitted CR-002/).first()).toBeVisible();
  await expect(laura.getByText(/T-001/)).toHaveCount(0);

  // signing out really ends the session
  await sam.getByRole('button', { name: 'Sign out' }).click();
  await expect(sam).toHaveURL(/\/login$/);
  await sam.goto(`${P}/dashboard`);
  await expect(sam).toHaveURL(/\/login$/);
});

test('Change pipeline: counts come from the stored requests and each stage opens the filtered list', async () => {
  for (const project of [P, '/p/PRJ-001']) {
    await maya.goto(`${project}/dashboard`);
    const pipeline = maya.getByRole('region', { name: 'Change pipeline' });
    await expect(pipeline.locator('.stage-node')).toHaveCount(5);
    await expect(pipeline.locator('.stage-node .count').first()).not.toHaveText('–');
    const total = Number((await pipeline.locator('.pipeline-head p .num').innerText()).trim());
    const stages = ['Pending', 'Awaiting client approval', 'Approved', 'Clarification requested', 'Rejected'];
    let sum = 0;
    for (const label of stages) {
      await maya.goto(`${project}/dashboard`);
      const node = maya.getByRole('region', { name: 'Change pipeline' }).getByRole('link', { name: new RegExp(`^${label}:`) });
      await expect(node.locator('.count')).not.toHaveText('–');
      const n = Number(await node.locator('.count').innerText());
      sum += n;
      await node.click();
      await expect(maya).toHaveURL(/\/requests\?status=/);
      await expect(maya.getByLabel('Filter by status')).not.toHaveValue('');
      await expect(maya.getByRole('heading', { name: new RegExp(`^${n} of ${total} requests$`) })).toBeVisible();
    }
    expect(sum).toBe(total); // every request is in exactly one stage
  }
});
