# Progress

## Milestone 1 — working application (merged as PR #1)
- [x] Schema, auth, permissions, workflow domain, seed
- [x] UI for all 13 mockup screens + Assigned Work, Team, Activity
- [x] API and browser tests

## Milestone 2 — verified local app for the presentation
- [x] Coverage review: implemented vs verified ([COVERAGE.md](COVERAGE.md)); gaps fixed:
      follow-up requests, future as-of rejected, superseded-acceptance wording, decision approver
      preselection, UC1 edit/member tests, UI tests for workspace creation and baseline recording
- [x] Report printed to PDF through Chromium and inspected page by page; print layout fixed
      (no mobile layout on paper, repeating header/footer, Page X of Y, no split blocks)
- [x] Report totals reconciled against `request_status_history` for several as-of dates
- [x] Clean-checkout setup verified on disposable databases (install, env, migrate, seed, build,
      start, dev, typecheck, API tests, browser tests); existing databases untouched
- [x] Presentation walkthrough ([WALKTHROUGH.md](WALKTHROUGH.md)) automated in `e2e/walkthrough.spec.ts`

## Next
- [ ] Hosting (next milestone)
