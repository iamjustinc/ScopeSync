import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Prints the detailed report through Chromium's print engine (same path as the browser's
 * "Save as PDF") so the page breaks, running headers and @page footers can be inspected.
 * Output: test-results/pdf/*.pdf
 */
const OUT = 'test-results/pdf';

for (const [who, email] of [
  ['manager', 'maya.chen@northbridge.example'],
  ['client', 'priya.nair@acme.example'],
] as const) {
  test(`report prints to PDF (${who})`, async ({ browser }) => {
    mkdirSync(OUT, { recursive: true });
    const page = await (await browser.newContext()).newPage();
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('scopesync-demo');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
    await page.goto('/p/PRJ-001/report?from=2026-09-01&to=2026-09-30&asOf=2026-09-30');
    await expect(page.getByText('Total requests in this report')).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await page.pdf({ path: `${OUT}/report-sept-asof-sep30-${who}.pdf`, preferCSSPageSize: true, printBackground: true });
    await page.emulateMedia({ media: 'screen' });
    await page.goto('/p/PRJ-001/report?from=2026-08-01&to=2026-10-31');
    await expect(page.getByText('Total requests in this report')).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await page.pdf({ path: `${OUT}/report-aug-oct-current-${who}.pdf`, preferCSSPageSize: true, printBackground: true });
  });
}
