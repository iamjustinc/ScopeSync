# PRD coverage: implemented vs. verified

**Implemented** means the behaviour exists in the code. **Verified** means an automated test or a
recorded manual inspection exercised it against the real app and database.

Evidence key:
- **API**: `tests/*.test.ts` (Vitest + Supertest against a real Postgres).
- **W#**: step # of `e2e/walkthrough.spec.ts` (browser, separate signed-in users).
- **SW**: `e2e/setup-workspace.spec.ts`. **SEC**: `e2e/security.spec.ts`. **PDF**: `e2e/report-pdf.spec.ts` plus a page-by-page inspection of the PDFs.
- **Manual**: screenshot review only; no automated assertion.

Status: ✅ verified · 🟡 implemented, verified only by manual review or partially · ⬜ not implemented

## Use cases

| Requirement | Status | Evidence |
|---|---|---|
| **UC1 / FR01** Create workspace (name, description, client org, members, roles) | ✅ | SW (UI incl. field errors); API `permissions` (validation, org boundaries, creator = manager) |
| Non-members cannot access a project | ✅ | API `project isolation`; SEC |
| Edit project details (status, phase, dates, milestone) | ✅ | API `project details and membership`; UI form 🟡 Manual |
| Manage members (add, change role, remove; keep ≥1 manager; open approver protected) | ✅ API · 🟡 UI | API `project details and membership`, `only managers manage members`; Team page Manual |
| **UC2 / FR02** Draft → record baseline v1.0 with approval metadata | ✅ | SW; API `records a complete draft once` |
| Completeness checks (titles, descriptions, owners are team members, dates) | ✅ | SW (blocked record, then "passed"); API field errors |
| Baseline frozen after recording (backend rejects edits) | ✅ | API `cannot be edited after it is recorded`; SW (record button gone) |
| Approved changes since baseline shown apart from pending proposals | ✅ | API `scope`; Manual (Approved Scope page) |
| **UC3 / FR03** Submit request (change + reason, server timestamp, real submitter) | ✅ | W1; API validation |
| Manager submits on behalf of a client; actual actor kept | ✅ API · 🟡 UI | API `manager submission on behalf of a client` |
| Optional requirement links / new-scope flag | ✅ | W1 (link); API |
| Follow-up to a closed request (terminal requests stay closed) | ✅ API · 🟡 UI | API `follow-up requests`; UI select Manual |
| **UC4 / FR04** Related approved requirements with current version | ✅ | W3/W4; API |
| Internal specialist input (hidden from clients) | ✅ | W2, W5; API `internal notes are never sent to clients` |
| Save assessment (scope, timeline, basis, effort unknown ≠ 0, proposed items, affected work) without changing scope | ✅ | W3; API `saving an assessment creates a revision…`, `negative effort` |
| Assessment revisions; stale-edit protection | ✅ | API `stale edits are refused` |
| Revising during approval cancels the cycle | ✅ API · 🟡 UI | API `revising the assessment while awaiting approval…` |
| **UC5 / FR05** Accept / Reject / Clarify with reason; resulting state explained before saving | ✅ | W4, W8; API `decisions` |
| Assessment required for accept/reject; decision tied to reviewed revision | ✅ | API `requires an assessment…`, `refuses a decision on an assessment revision…` |
| Explicit required approvers (client members only) | ✅ | W4; API `approvers must be client members` |
| Accept with no approvers applies immediately | ✅ API | API `accepting with no required approvers…` |
| **UC6 / FR06** Client sees exact proposal; only listed approvers respond | ✅ | W5, W6, W7; API `rejects responses from unlisted clients and from the manager` |
| 1 of 2 approvals → scope unchanged; 2 of 2 → applied once | ✅ | W6, W7; API two-approver story |
| Double click / concurrent final approval → one change | ✅ API | API `applies once when the final approval is sent concurrently` |
| Client decline → Rejected, scope unchanged, history kept | ✅ API | API `keeps scope unchanged when a required client declines` |
| Stale proposals never overwrite newer scope | ✅ API | API `stale proposals cannot overwrite…` |
| Add / retire requirements through the workflow | ✅ API | API `add and retire through the change workflow` |
| **UC7 / FR07** Requirements list with search/status/owner filters, pending change | ✅ list · 🟡 filters UI | W0, W6; filters Manual (API data) |
| Detail: current vs proposed (diff), history, decisions, issues, Flag Issue | ✅ | W4, W7; Manual (diff highlight) |
| History append-only at DB level | ✅ | API `history tables are append-only` |
| **UC8 / FR08** Flag issue, discussion (clients comment), resolve with required resolution | ✅ | W9; API `requirement issues`, `clients cannot resolve issues` |
| Flag Issue from requirement detail (UI) | 🟡 | Manual |
| **UC9 / FR09** Manager assigns tasks | ✅ | SW |
| Specialist updates own task progress/blocker only; stale-edit guard | ✅ | W10; API `specialists update only their own tasks`, `updates after task…` |
| Progress feeds dashboard (done/total; "No work recorded" when none) | ✅ | W10; API `shows "no work recorded"` |
| **UC10 / FR10** Requests list search/status/submitter/My requests | ✅ API · 🟡 UI | API `requests list filters` |
| Client-safe detail: decisions, next action, approval status | ✅ | W5; API redaction tests |
| Clarification answer returns request to Pending | ✅ | W9; API `client answer returns the request to Pending` |
| **UC11 / FR11** Dashboard metrics derived from records and update after changes | ✅ | W0, W7, W10; API `dashboard metrics…` |
| Approved changes exclude awaiting proposals; responsible parties shown | ✅ | API `matches the seeded state` |
| Risks: add / edit / resolve (manager), read-only for account manager, hidden from clients | ✅ API · 🟡 UI | API; SEC (account manager read-only); add/edit form Manual |
| Append-only activity log; internal events hidden from clients | ✅ | API `client dashboard, activity and report…` |

## Report (FR12)

| Requirement | Status | Evidence |
|---|---|---|
| Register grouped by status, totals, legend | ✅ | W11; PDF; API `September report…` |
| Accepted section with request → assessment → decision → approvals → scope change → version chain | ✅ | W11; PDF |
| Not-accepted section with reasons, impact, unchanged scope, outstanding action and owner | ✅ | PDF; API |
| Awaiting approval never shown as applied; not assessed ≠ zero | ✅ | API; PDF |
| As-of reconstruction from history (historical status stays historical) | ✅ | API `reconstructs earlier as-of dates…`, `report reconciles with the database` (3 dates vs SQL); W11 |
| Future as-of rejected | ✅ | API |
| Client export excludes internal content | ✅ | API; PDF text search of client PDF |
| Print: landscape, repeating header, footer notes, "Page X of Y", no split blocks | ✅ | PDF: Chromium print to PDF, 6- and 7-page outputs inspected page by page |

## Cross-cutting

| Requirement | Status | Evidence |
|---|---|---|
| Real sessions; demo list fills the form and uses normal sign-in | ✅ | All E2E sign in through the form; API `authentication` |
| CSRF guard on mutations; login throttle | ✅ guard · 🟡 throttle | API `requires the app header`; throttle not tested |
| Setup from a clean checkout (install, env, migrate, seed, build, start, dev, tests) | ✅ | Recorded in the pull request (fresh clone + disposable databases) |
| Keyboard and focus styles, labelled inputs | 🟡 | Labels used by tests; no keyboard-only audit |
| Small-screen layout | 🟡 | CSS breakpoints; not reviewed on a phone |

## Not implemented (by PRD decision or open)

| Item | Status |
|---|---|
| AI analysis, integrations, file ingestion, CSV export | ⬜ deferred by PRD |
| Live push updates (data refreshes after actions / reload) | ⬜ open in PRD |
| User administration UI, password reset, SSO | ⬜ accounts come from the seed |
| Deliverable status updates (planned → delivered) outside change requests | ⬜ |
| Hosting | ⬜ next milestone |
