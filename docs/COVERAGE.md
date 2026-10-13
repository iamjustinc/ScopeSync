# Requirement coverage checklist

Status: every row below is implemented and covered by API tests (`tests/`); the starred rows are also exercised in the browser (`e2e/`).

| PRD item | Screen(s) | Data | Server permission | Verification |
|---|---|---|---|---|
| Login, sessions, demo access | Login | users, user_sessions | public; demo list only when `DEMO_MODE=true` and still uses password auth | api: auth tests; e2e |
| Projects / Home | Projects | projects, project_memberships | member-only list | api: isolation tests |
| FR01 / UC1 Create workspace | Create Project Workspace; Team | projects, project_memberships, organizations | provider managers create; manager manages members; client role only for client-org users | api: create/validation/isolation |
| FR02 / UC2 Record approved scope | Approved Scope | approved_scopes, requirements, requirement_versions, deliverables, projects.scope_draft | manager; locked once recorded (409) | api: baseline tests |
| FR07 / UC7 Requirements & versions | Requirements list, Requirement detail | requirement_versions (append-only), openProposals | all members | api: version/pending tests |
| FR03 / UC3 Submit request | Submit Client Request | client_requests, request_requirement_links, request_status_history | manager (actual actor + on-behalf-of) or client | api |
| FR04 / UC4 Assess impact ★ | Request detail (review workspace) | impact_assessments (revisions, append-only), assessment_items, assessment_affected, specialist_inputs, request_messages | assessment: manager; specialist input: manager/specialist; internal data stripped for clients | api: no-scope-change + client redaction |
| FR05 / UC5 Decision | Record Change Decision | change_decisions | manager only; assessment required for accept/reject; reason required | api |
| FR06 / UC6 Client approval ★ | Client Approval | client_approvals (unique per cycle+approver), scope_changes (unique per request/decision) | listed client approver, own response only | api: 1-of-2, 2-of-2, decline, impersonation, double click, stale |
| FR08 / UC8 Issues ★ | Issues & Work › Requirement Issues; Flag Issue | requirement_issues, issue_clarifications | flag/resolve: manager/specialist; clients comment; account mgr read-only | api |
| FR09 / UC9 Assigned work ★ | Issues & Work › Assigned Work | implementation_tasks (row_version stale-edit guard) | manager manages; specialist updates own tasks only | api |
| FR10 / UC10 Track requests | Requests list, Request detail | client_requests, decisions, messages | all members, client-safe | api |
| FR11 / UC11 Dashboard & risks | Project Dashboard (risks section) | derived; project_risks; audit_events | risks: manager manages, specialist/account read, hidden from clients | api: metrics update after mutations; e2e reads the dashboard count |
| FR12 Detailed report | Report (print) | derived; request_status_history | all members; internal notes never included | api: as-of reconstruction + totals |
| Audit / activity | Dashboard, Activity | audit_events (append-only) | internal events hidden from clients | api |
| Integrity: append-only history | — | DB triggers | — | api: direct UPDATE rejected |

## First-release completion audit (Oct 12, 2026)

Status means: **Complete** = implemented, persisted, permission-checked on the server and
exercised through the running application in this audit. Evidence columns name what was run:
`verify` = `npm run verify:release` (HTTP against a running server, separate signed-in
accounts, dedicated database), `api` = `npm test`, `e2e` = `npm run test:e2e` (browser).

| Use case | UI action | Backend operation | Persisted records | Who (enforced on the server) | Evidence | Status |
|---|---|---|---|---|---|---|
| UC1 Create project workspace | Projects › Create Project; Team (add, change role, remove) | `POST /projects`, `POST/PATCH/DELETE /projects/:code/members` | `projects`, `project_memberships`, `audit_events` | Provider managers create; project manager manages members; client role only for the client organization; non-members get 404 | verify §1, §10; api; e2e "create a project", "Team" | Complete |
| UC2 Record approved scope | Approved Scope: edit draft, Save Draft, Record Approved Scope | `PUT /scope/draft`, `POST /scope/record` | `projects.scope_draft`, `approved_scopes`, `requirements`, `requirement_versions` (v1.0), `deliverables` | Manager only. After recording, both endpoints return 409 and the database rejects edits to versions | verify §1; api; e2e "create a project" | Complete |
| UC3 Submit client request | Submit Request | `POST /requests` (identical resubmission within 2 minutes returns the same request) | `client_requests`, `request_requirement_links`, `request_status_history` | Client; manager on behalf of a client (actual submitter kept) | verify §2, §10; api; e2e | Complete |
| UC4 Assess scope and impact | Request page: Specialist input; assessment form with proposed changes and affected records | `POST /requests/:key/specialist-input`, `POST /requests/:key/assessment` | `specialist_inputs`, `impact_assessments` (one row per revision), `assessment_items`, `assessment_affected` | Assessment: manager. Input: manager, specialist. Internal input and notes are removed from client responses | verify §3; api; e2e | Complete |
| UC5 Record manager decision | Request › Record Decision (accept, reject, clarify) | `POST /requests/:key/decision` | `change_decisions`, `client_approvals` (one per designated approver), `request_messages` (clarification question) | Manager only; reason required; assessment required to accept or reject | verify §2, §4, §5; api; e2e | Complete |
| UC6 Client approval | Client Approvals › request › Approve / Decline | `POST /requests/:key/approval` → `applyChange()` in the same transaction | `client_approvals`, `scope_changes`, `scope_change_items`, new `requirement_versions`, `deliverables` | Only the listed client approvers, own response only | verify §4, §5, §6; api; e2e (approve and decline) | Complete |
| UC7 Requirements and versions | Requirements (search, status and owner filters); Requirement detail | `GET /requirements`, `GET /requirements/:key` | read-only views over `requirement_versions` | All members | verify §4, §6, §7; e2e "requirements search and filters" | Complete |
| UC8 Flag and clarify issues | Requirement › Flag Issue; Issues & Work › discussion, status, resolution | `POST /issues`, `POST /issues/:key/messages`, `PATCH /issues/:key` | `requirement_issues`, `issue_clarifications` | Flag and resolve: manager, specialist. Clients comment. Account manager read-only | verify §8; api; e2e | Complete |
| UC9 Update assigned work | Issues & Work › Assigned Work: New Task, Update, filters | `POST /tasks`, `PATCH /tasks/:key` | `implementation_tasks` (row version guards stale edits) | Manager manages; specialist updates own tasks only; hidden from clients | verify §9; api; e2e "tasks" | Complete |
| UC10 Track submitted requests | Requests (search, status, submitter, My requests); Request page | `GET /requests`, `GET /requests/:key` | read-only | All members, client-safe payloads | verify §10; api; e2e "request filters" | Complete |
| UC11 Monitor changes and risks | Dashboard (facts, attention lists, risks add/edit/resolve, edit details); Activity | `GET /dashboard`, `GET /activity`, `POST/PATCH /risks`, `PATCH /projects/:code` | `project_risks`, `audit_events` (append-only) | All members; risks and tasks hidden from clients; manager manages risks | verify §9, §10; api; e2e "Team … risks" | Complete |
| FR12 Detailed report | Report: period, status as of, Generate, Print / Save as PDF | `GET /report` (reconstructs state at the cutoff from history) | read-only | All members; internal notes never included; future cutoff refused | verify §11; api; e2e; PDF inspected | Complete |

### Acceptance rules checked against the running application

| Rule (PRD §5, §12) | Result |
|---|---|
| Submitting, assessing, clarifying and manager acceptance leave approved scope unchanged | Verified: scope snapshot identical after each step |
| 1 of 2 approvals leaves scope unchanged; 2 of 2 applies once | Verified, including a repeated final approval and four simultaneous approvals: one scope change, one version |
| Manager rejection and client decline keep scope, reasons and history | Verified |
| Revising an accepted proposal cancels its approvals | Verified: cycle invalidated, old approval refused |
| A proposal built on a superseded version or deliverable date is never applied | Verified three ways: marked stale when another change applies, refused on re-acceptance, and applied to nothing at final approval |
| Add, modify and retire through approved changes, including new scope with no link | Verified: REQ-004 created at v1.0, REQ-002 retired with history kept |
| Baseline cannot be edited after recording | Verified at the API and at the database |
| Internal notes absent from client responses and reports | Verified on request, dashboard, activity, lists, lookups and report |
| Role restrictions and cross-project isolation on the server | Verified: 403 for wrong role, 404 for non-members and other organizations, foreign ids refused |
| Records survive a server restart; sessions too | Verified: 17 endpoints byte-identical before and after |
| Server survives losing its database connections | Verified after a fix (see below) |

### Gaps found in this audit and closed

| Gap | Fix | Regression test |
|---|---|---|
| The server process exited when the database dropped its connections | Connection pool now handles the event and reconnects | verify §13 |
| A double-clicked or retried submission created two requests | Identical open request from the same person within 2 minutes returns the first | api `completion.test.ts`; verify §2 |
| Tasks named as affected by a change showed nothing after it was approved | Assigned Work shows the approved change (or the pending proposal), the requirement's current version, and "Requirement changed since last update" | api `completion.test.ts`; verify §4 |
| Go-live before the start date was accepted | Refused on create and edit | api; verify §10; e2e |
| The report API accepted a future "status as of" date | Refused | api; verify §11 |
| Team: the confirmation after changing a role named the old role | Fixed | e2e "Team" |
| Requests list: two filters changed in quick succession could overwrite each other | Fixed | e2e "request filters" |

### Not in the first release (unchanged, by decision)

No way to create users or client organizations in the application (accounts come from the
seed), password reset, SSO, live push updates, AI analysis, integrations, file uploads or CSV
export.

## Verification record (Oct 11–12, 2026, local machine)

Counts in the first three rows are from the final run on Oct 12. The screen, keyboard and PDF
rows are from the Oct 11–12 design pass; the screens changed since only by the fixes listed above.

Everything in "Performed" was actually run in this environment against the seeded demo
database. Anything not listed there is in "Not verified".

### Performed

| Check | How | Result |
|---|---|---|
| Types | `npm run typecheck` | Clean |
| API integrity, permissions, isolation, reporting | `npm test` (Vitest + Supertest on a real Postgres database) | 49 of 49 pass |
| Release workflows against a running server | `npm run verify:release`: production build, dedicated `_verify` database, nine separate signed-in accounts, server restart, dropped database connections | 235 of 235 checks pass |
| Demo rehearsal | DEMO.md steps 1 to 12 run in a browser with four separate accounts from the reset starting state; demo data reset afterwards and compared with a copy taken before | All 12 steps gave the documented result; data identical after reset |
| Browser end-to-end | `npm run test:e2e` on the production build, headless Chromium | 11 of 11 pass: two-approver story with four separate logins; issue and blocker; cross-project isolation; keyboard; and seven tests that drive every remaining control in a project created through the UI |
| Contrast | `npm run check:contrast` | 18 of 18 token pairs meet WCAG AA (text 4.5:1, control borders 3:1) |
| Every screen, three widths | Scripted headless Chromium run: 26 screen and role combinations (20 as manager, 4 as client, 2 as specialist) at 1440, 820 and 375 px, with full-page screenshots and automated checks | No page-level horizontal overflow, no form control without a label, no console errors. Screenshots reviewed by eye: all 26 at one width or more; dashboard, request review and assigned work at tablet and mobile |
| Screens covered | Projects, Create Project, Dashboard, Approved Scope (recorded and draft), Requirements, Requirement detail, Requests, Submit Request, Request review (awaiting, pending unassessed, approved, rejected), Record Decision, Client Approvals list and detail, Issues, Assigned Work, Report, Activity, Team | Inspected individually |
| Keyboard-only walkthrough | Scripted with real key events: sign in, open a project, sidebar navigation, tab through nine screens, radio group with arrow keys, empty submits on Submit Request and Create Project, small-screen menu | Every tab stop visible with a focus ring; `aria-current` on the active nav item; errors linked to their fields with `aria-describedby` |
| Report printed to PDF | Chromium print to PDF (Letter landscape) as manager (Aug 1 to Oct 31, and September as of Sep 30) and as client; every page rendered and inspected | 7 pages (6 for September). No text outside the page box, all eight register columns readable, section headings stay with their content, running header on continuation sections, page numbers "Page n of N" |
| Report against the database | Direct SQL on `client_requests`, `change_decisions`, `client_approvals`, `scope_changes`, `scope_change_items`, `requirement_versions`, `request_status_history`, compared with the PDF text | 65 of 65 comparisons match: group counts and total, each request's status, submitter and date, decision and date, approvals received of required and each approver's response, scope change key and date, version changes, current version of each linked requirement. The as-of Sep 30 report matches the status history at that cutoff (5 requests; CR-005 awaiting, never shown as applied) |
| Client report content | Text of the client's PDF searched for internal notes and specialist input | None present |

### Problems found in this pass and fixed

- Print: responsive rules collapsed the report to one column (13 pages, a heading alone on a page, last register column cut off). Responsive rules now apply to screens only and print has its own layout.
- Report "Original scope" listed proposed deliverable changes; it now lists only existing requirement text.
- Narrow screens: tables squeezed columns or overflowed the page (dashboard risks, report register, assigned work); they now scroll inside their own region at a readable width. Status badges no longer stretch full width.
- Request review keeps its two-column approved/proposed comparison down to 640 px.
- Keyboard: added a skip link; a failed save now moves focus to the first invalid field; the closed small-screen menu is out of the tab order, opening it moves focus into it, and Escape closes it; date inputs show a focus ring.
- An unassessed request now links from the empty assessment panel to the assessment form.

### Not verified

- Screen readers (VoiceOver, NVDA) and browser zoom at 200%. Labels, roles and focus were checked by script, not by listening.
- Browsers other than Chromium, including Safari and Firefox print output (page-margin footers and "Page n of N" rely on CSS that not every browser prints).
- Paper sizes other than Letter landscape, and a report with enough requests for the register table to span several pages.
- Real phones and tablets; widths were emulated.
- Load, concurrency beyond the double-submit and stale-edit tests, and any hosted environment.

### Known limitations

- Inside horizontally scrolling tables on small screens, only the dashboard risks table and report register are focusable scroll regions; other tables are reached through the links and buttons in their rows.
- No live push updates, user administration UI, password reset or SSO. No AI analysis or integrations (deferred by the PRD).
