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

## Use case index

| Use case | Where it happens | Who (server-enforced) |
|---|---|---|
| UC1 Create project workspace | Projects › Create Project; Team | Provider managers |
| UC2 Record approved scope | Approved Scope (draft, then frozen) | Manager |
| UC3 Submit client request | Submit Request | Client; manager on behalf (actual actor kept) |
| UC4 Assess scope and impact | Request detail: specialist input, assessment editor | Manager (binding); specialist (input) |
| UC5 Record manager decision | Request detail › Record Decision | Manager |
| UC6 Client approval | Client Approvals › request | Designated client approvers, own response only |
| UC7 Requirements and versions | Requirements; Requirement detail | All members |
| UC8 Flag and clarify issues | Issues & Work › Requirement Issues | Manager/specialist flag and resolve; clients comment |
| UC9 Update assigned work | Issues & Work › Assigned Work | Manager; specialist on own tasks |
| UC10 Track requests | Requests; Request detail | All members, client-safe payloads |
| UC11 Monitor changes and risks | Dashboard; Activity | All members; risks and tasks hidden from clients |
| Reporting (FR12) | Report (print / save as PDF) | All members; internal notes never included |

## Verification record (Oct 11–12, 2026, local machine)

Everything in "Performed" was actually run in this environment against the seeded demo
database. Anything not listed there is in "Not verified".

### Performed

| Check | How | Result |
|---|---|---|
| Types | `npm run typecheck` | Clean |
| API integrity, permissions, isolation, reporting | `npm test` (Vitest + Supertest on a real Postgres database) | 42 of 42 pass |
| Browser end-to-end | `npm run test:e2e` on the production build, headless Chromium | 4 of 4 pass: two-approver story with four separate logins; issue and blocker; cross-project isolation; keyboard (skip link, focus on first invalid field, small-screen menu) |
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
