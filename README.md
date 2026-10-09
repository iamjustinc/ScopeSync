# ScopeSync

Scope tracking and change management for client implementation projects. ScopeSync keeps the
approved scope, client change requests, impact assessments, manager decisions and required
client approvals in one place, and keeps a traceable version history of every requirement.

**Core rule:** approved scope changes only after the project manager accepts the exact proposal
**and** every designated client approver approves it. That change is applied once, atomically, and
only while its proposal is still based on the current approved versions.

Release one uses manual comparison and assessment; no AI provider or API key is needed.

## Stack

TypeScript · Node 22 · Express 5 · PostgreSQL 16 (plain SQL migrations, `pg`) · server-side
sessions · React 19 + Vite · Vitest/Supertest · Playwright. See [docs/PLAN.md](docs/PLAN.md).

## Prerequisites

- Node.js 20+ (22 recommended)
- PostgreSQL 14+ with a role that can create databases

## Setup

```bash
npm install
cp .env.example .env            # then edit DATABASE_URL / SESSION_SECRET if needed

# Create databases (example for a local Postgres)
createuser --createdb --pwprompt scopesync      # password used in .env (default: scopesync_dev)
createdb -O scopesync scopesync                 # app
createdb -O scopesync scopesync_test            # API tests (wiped on every test)
createdb -O scopesync scopesync_e2e             # browser tests (wiped on every run)

npm run db:reset                 # drop, migrate and load the fictional demo dataset
npm run dev                      # API on :3001, web on http://localhost:5173
```

Production-style run: `npm run build && npm start` (serves API and built UI on `PORT`; migrations
run on start). Do not load demo data in production: `db:seed` refuses when `NODE_ENV=production`.

| Script | Purpose |
|---|---|
| `npm run dev` | API (watch) + Vite dev server |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Load demo data into an empty database |
| `npm run db:reset` | Drop everything, migrate, reload demo data |
| `npm run typecheck` | Type-check server and client |
| `npm test` | API integration tests (uses `TEST_DATABASE_URL`) |
| `npm run test:e2e` | Browser tests on the production build (uses `scopesync_e2e`, or `E2E_DATABASE_URL`) |

## Demo accounts (fictional)

All seeded accounts use the password in `SEED_PASSWORD` (default `scopesync-demo`). With
`DEMO_MODE=true` the login page lists them under **Continue with demo access**; picking one fills the
form and performs a normal sign-in. It is not a role switcher, and each account sees only its own
projects and permissions.

| Account | Role on Acme CRM Implementation (PRJ-001) |
|---|---|
| maya.chen@northbridge.example | Project Manager (also manages PRJ-002) |
| daniel.ortiz@northbridge.example | Implementation Specialist (also on PRJ-003) |
| sam.rivera@northbridge.example | Implementation Specialist |
| tom.becker@northbridge.example | Account Manager |
| priya.nair@acme.example | Client Stakeholder, required approver on CR-005 |
| laura.kim@acme.example | Client Stakeholder, required approver on CR-005 |
| marcus.lee@acme.example | Client Stakeholder, not an approver |
| jonas.weber@northbridge.example / ravi.patel@kestrel.example | Kestrel project only (isolation checks) |

### Seed timeline

One consistent fictional timeline (UTC), built through the same domain code the API uses:

- Aug 3, 2026: project created. Aug 14: baseline v1.0 recorded (7 requirements, 4 deliverables), approved by Priya Nair.
- CR-001 weekly pipeline email: approved Sep 9 → REQ-005 v1.0 → v1.1 (SC-001).
- CR-002 historical quotes: rejected Sep 15; scope unchanged.
- CR-003 partner referral source: approved Sep 18 → REQ-002 v1.0 → v1.1 (SC-002).
- CR-004 earlier go-live: clarification requested Sep 24.
- CR-005 regional dashboard: assessed Sep 29 (32 h; D-03 moves Nov 13 → Nov 18, estimate), accepted Sep 30, **awaiting Priya Nair and Laura Kim**. REQ-005 stays v1.1, with v1.2 proposed.
- CR-006 single sign-on: submitted Sep 30, pending, not assessed.
- Issues ISS-001 (resolved), ISS-002 (in discussion), ISS-003 (open); 9 tasks (3 done, 1 blocked); 3 unresolved risks.

Request numbers are sequential (the app never skips numbers). The mockups' CR-009 and CR-011…CR-015
correspond to CR-001…CR-006 above, in the same order.

### Try the two-approver story

1. Sign in as **Priya Nair** → Client Approvals → CR-005 → Approve. Requirements still show REQ-005 v1.1.
2. Sign in as **Laura Kim** → approve CR-005. REQ-005 becomes v1.2, D-03 moves to Nov 18, D-05 is added and SC-003 is created.
3. Report (period Sep 1–30, status as of Sep 30) still shows CR-005 as Awaiting Client Approval; with no as-of date it shows Approved.

## How the rules are enforced

- **Permissions** are checked on the server for every request (`server/src/domain/permissions.ts`,
  `auth/middleware.ts`). Non-members get 404 for every record of a project. Mutations require an
  app header, which acts as the CSRF guard; session cookies are httpOnly and SameSite=Lax.
- **Approved content** exists only in immutable `requirement_versions`. Database triggers make
  versions, assessments, assessment items, status history, scope change items and audit events
  append-only.
- **Scope changes** happen only in `workflow.applyChange()`, inside the transaction that records
  the final approval (or an acceptance that needs no approvals). The request row is locked, and
  `scope_changes` is unique per request and decision, so the change applies once.
- **Stale proposals:** before applying, each base version and deliverable date must still be
  current. Otherwise the cycle is marked stale, the request returns to Pending, and nothing is
  written. Applying a change also marks other open cycles built on the superseded versions stale.
- **Assessment revisions:** every save is a new revision. The manager decides on the revision they
  reviewed, and approvers respond to that decision. Revising during approval cancels the cycle.
- **Internal data:** specialist input, internal assessment notes, tasks, risks and internal
  activity are never returned to client stakeholders.
- **Report:** includes requests submitted in the period, reconstructed as of the end of the
  as-of date (UTC) from status history and timestamps. It never includes internal notes. Print
  with the browser (landscape, page numbers).

## Known limitations (release one)

- No live push updates: data refreshes after each action or reload. Stale edits are rejected with
  a reload prompt (assessments, decisions and tasks).
- User accounts are provisioned by seed/SQL. There is no admin UI, self-service signup, password
  reset or SSO.
- No AI analysis, integrations, file uploads or CSV export. Deadlines and hosting are not set.
- Dates are displayed in UTC.
- Client stakeholders can see all requests on their project, with a "My requests" filter (PRD
  default).
- A client decline ends as **Rejected**, with the decline reason recorded (PRD proposed default).
