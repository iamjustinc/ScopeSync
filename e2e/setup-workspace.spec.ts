import { expect, test } from '@playwright/test';
import { PEOPLE, signIn } from './helpers';

test('UC1/UC2: create a workspace, record the baseline, assign work', async ({ browser }) => {
  const maya = await signIn(browser, PEOPLE.maya);
  await maya.getByRole('link', { name: 'Create Project' }).click();
  await maya.getByRole('button', { name: 'Create Workspace' }).click();
  await expect(maya.getByText('Project name is required.')).toBeVisible();
  await expect(maya.getByText('Select a client organization.').last()).toBeVisible();

  await maya.getByLabel('Project name').fill('Acme Customer Portal Phase 2');
  await maya.getByLabel('Description').fill('Self-service portal for customer account managers.');
  await maya.getByLabel('Client organization').selectOption({ label: 'Acme Corporation' });
  await maya.getByLabel('Add Sam Rivera').check();
  await maya.getByLabel('Add Priya Nair').check();
  await maya.getByRole('button', { name: 'Create Workspace' }).click();
  await expect(maya.getByRole('heading', { name: 'Record Approved Scope' })).toBeVisible();

  // Completeness checks block an incomplete baseline.
  maya.once('dialog', (d) => d.accept());
  await maya.getByRole('button', { name: 'Record Approved Scope' }).click();
  await expect(maya.getByText('Title is required.')).toBeVisible();

  await maya.getByLabel('Requirement 1 title').fill('Customer account overview');
  await maya.getByLabel('Requirement 1 description').fill('Customers see open cases, invoices and contacts on one page.');
  await maya.getByLabel('Requirement 1 owner').selectOption({ label: 'Sam Rivera' });
  await maya.getByRole('button', { name: 'Add Deliverable' }).click();
  await maya.getByLabel('Deliverable 1 name').fill('Portal pilot');
  await maya.getByLabel('Deliverable 1 owner').selectOption({ label: 'Sam Rivera' });
  await maya.getByLabel('Deliverable 1 due date').fill('2027-01-29');
  await maya.getByLabel('Approved by').fill('Priya Nair, VP Sales Operations, Acme Corporation');
  await maya.getByLabel('Approval date').fill('2026-10-08');
  await maya.getByRole('button', { name: 'Save Draft' }).click();
  await expect(maya.getByText('Completeness check passed.')).toBeVisible();
  maya.once('dialog', (d) => d.accept());
  await maya.getByRole('button', { name: 'Record Approved Scope' }).click();
  await expect(maya.getByText('Initial approved scope: Baseline v1.0.')).toBeVisible();
  await expect(maya.getByRole('button', { name: 'Record Approved Scope' })).toHaveCount(0);

  // UC9 assignment by the manager.
  await maya.getByRole('link', { name: 'Issues & Work' }).click();
  await maya.getByRole('tab', { name: 'Assigned Work' }).click();
  await maya.getByRole('button', { name: 'New Task' }).click();
  await maya.locator('.inline-form').getByLabel(/^Title/).fill('Build account overview page');
  await maya.getByLabel('Assignee', { exact: true }).selectOption({ label: 'Sam Rivera' });
  await maya.getByRole('button', { name: 'Create Task' }).click();
  await maya.getByLabel('My tasks').uncheck();
  await expect(maya.locator('tr', { hasText: 'Build account overview page' })).toContainText('Sam Rivera');

  // The client member can see the new workspace; a non-member cannot.
  const priya = await signIn(browser, PEOPLE.priya);
  await expect(priya.getByRole('link', { name: 'Acme Customer Portal Phase 2' })).toBeVisible();
  const laura = await signIn(browser, PEOPLE.laura);
  await expect(laura.getByRole('link', { name: 'Acme Customer Portal Phase 2' })).toHaveCount(0);
});
