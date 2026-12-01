# ScopeSync

**Change control for client implementation projects: no scope change is applied until the project manager accepts it and every designated client approver signs off.**

**Live demo:** https://scope-sync-hazel.vercel.app (use **Continue with demo access** on the sign-in page to pick a fictional demo account)

## At a glance

- **Who it's for:** implementation and professional-services teams (project managers, implementation specialists, account managers) and their client stakeholders, for example during a CRM rollout.
- **Problem:** scope creep lives in email threads. Nobody can say which version of a requirement was approved, who approved a change, or what it did to the timeline.
- **What you can do:**
  - Record an approved baseline of requirements and deliverables.
  - Let clients submit change requests, and ask for clarification.
  - Write impact assessments (hours, timeline moves, proposed requirement text with a word-level diff) and decide on them.
  - Collect approval from every required client approver. The change is then applied once, atomically, and only if it's still based on the current versions.
  - Track issues, tasks, risks and team activity, and print a period report reconstructed "as of" any date.
  - Every role sees only what it should: clients never see internal notes.
- **Built with:** TypeScript, Node 22, Express 5, PostgreSQL 16 (plain SQL migrations), React 19, Vite, Vitest/Supertest and Playwright. Deployed on Vercel with Neon.
- **Honest status:** first release, with 49 API tests, 11 browser E2E tests and a 235-check release verification passing (see [docs/PROGRESS.md](docs/PROGRESS.md)). There are no AI features, integrations, file uploads, user-admin UI or live push updates yet. All names, companies and data are fictional.

---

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
cp .env.example .env            # then set SESSION_SECRET; adjust DATABASE_URL if needed
```

**Database, option A: project-local Postgres (no admin rights needed).** Uses the Postgres
binaries from Postgres.app (or any Postgres 14+ `bin` directory) to run a private cluster in
`.pgdata/` on port 54817, separate from any other Postgres on the machine. `.env.example`
points at this port.

```bash
export PGBIN=/Applications/Postgres.app/Contents/Versions/latest/bin
echo scopesync_dev > /tmp/sspw && $PGBIN/initdb -D .pgdata -U scopesync --pwfile=/tmp/sspw --auth=scram-sha-256 -E UTF8 && rm /tmp/sspw
$PGBIN/pg_ctl -D .pgdata -o "-p 54817 -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -l .pgdata/server.log start
for d in scopesync scopesync_test scopesync_e2e; do PGPASSWORD=scopesync_dev $PGBIN/createdb -h 127.0.0.1 -p 54817 -U scopesync $d; done
```

After a reboot only the `pg_ctl ... start` line is needed. Stop it with `$PGBIN/pg_ctl -D .pgdata stop`.

**Database, option B: an existing Postgres server.** Create a `scopesync` role that can create
databases plus the three databases (`scopesync`, `scopesync_test`, `scopesync_e2e`), and put its
host, port and password in `.env`.

```bash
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
| `npm run test:e2e` | Browser tests on the production build (uses `E2E_DATABASE_URL`). Needs a Playwright Chromium: `npx playwright install chromium`, or set `PW_CHROMIUM` to an existing headless Chromium binary |
| `npm run verify:release` | Builds, then runs every first-release workflow over HTTP against a running server on a dedicated database (`VERIFY_DATABASE_URL`, name must end in `_verify`), including a restart |
| `npm run demo:reset -- --confirm` | Rebuilds the demo database to the starting state used by [DEMO.md](DEMO.md). Without `--confirm` it only explains what it would do |
| `npm run check:contrast` | WCAG contrast check of the design-token pairs used by the UI |

## Demo accounts (fictional)

Seeded accounts are sign-in identities only (the application never sends email). All use the
password in `SEED_PASSWORD` (default `password`). With `DEMO_MODE=true` the login page lists
them under **Continue with demo access**; picking one fills the form and performs a normal
sign-in. It is not a role switcher: each is a separate account that sees only its own projects
and permissions.

| Sign in as | Person | Role on Acme CRM Implementation (PRJ-001) |
|---|---|---|
| `test@gmail.com` | Maya Chen | Project Manager (also manages PRJ-002) |
| `test+specialist@gmail.com` | Daniel Ortiz | Implementation Specialist (also on PRJ-003) |
| `test+priya@gmail.com` | Priya Nair | Client Stakeholder, required approver on CR-005 |
| `test+laura@gmail.com` | Laura Kim | Client Stakeholder, required approver on CR-005 |
| `test+sam@gmail.com` | Sam Rivera | Implementation Specialist |
| `test+tom@gmail.com` | Tom Becker | Account Manager |
| `test+marcus@gmail.com` | Marcus Lee | Client Stakeholder, not an approver |
| `test+jonas@gmail.com`, `test+ravi@gmail.com` | Jonas Weber, Ravi Patel | Kestrel project only (isolation checks) |
| `test+aisha@gmail.com`, `test+grace@gmail.com`, `test+elena@gmail.com`, `test+owen@gmail.com` | | Other sample projects |

An existing demo database is moved to these details without a reset by
`npm run demo:credentials` (hosted: every deployment with `SEED_DEMO_ON_DEPLOY=true`). It
changes only each demo account's email and password hash; ids, memberships, approvals and
history are untouched.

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

## Hosting on Vercel

The repository deploys to Vercel as it is: `vercel.json` sets the build command to
`npm run vercel-build`, which writes `.vercel/output` (Vercel's Build Output API):

- the Vite build as static files, served by Vercel's CDN (Express does not serve assets there);
- the Express API bundled into one function that receives every `/api/*` request;
- routing: `/api/*` first, then real files, then `index.html` for client-side routes. A
  missing file under `/assets/` is a 404, not the app shell.

Local running (`npm run dev`, `npm start`) is unchanged and does not use any of this.

**Environment variables to set in Vercel (Production, and Preview if you use it):**

| Name | Required | Value |
|---|---|---|
| `DATABASE_URL` | Yes | Connection string of a hosted PostgreSQL database with SSL (for example Neon through Vercel Storage, which adds it for you). Never the local database. |
| `SESSION_SECRET` | Yes | A random string of at least 32 characters, for example from `openssl rand -hex 32`. |
| `DEMO_MODE` | Optional | `true` lists the fictional demo accounts and their shared password on the login page. Leave unset on anything that is not a demo. |
| `SEED_PASSWORD` | Optional | Password given to the seeded demo accounts (default `password`). Must be the same at seed time and at run time for the login page hint to be right. |
| `SEED_DEMO_ON_DEPLOY` | Optional | `true` loads the demo dataset during a deployment, only if the database is empty. |
| `RESET_DEMO_ON_DEPLOY` | Optional | Set to today's date in UTC (`YYYY-MM-DD`) and redeploy Production to delete the hosted data and reload the demo dataset. Any other value, or the same value on a later day, does nothing. Remove it afterwards. |
| `DATABASE_URL_UNPOOLED` | Optional | If present (Neon adds it), migrations use it instead of the pooled URL. |

`NODE_ENV=production` and `VERCEL=1` are set by the platform. In production the session
cookie is `Secure`, `HttpOnly` and `SameSite=Lax`. Until `DATABASE_URL` and `SESSION_SECRET`
exist, every `/api` request answers 503 naming the missing setting (names only).

**Database.** Each deployment applies pending migrations when `DATABASE_URL` is available
to the build. To manage hosted demo data from your computer, put the hosted connection
string in a git-ignored `.env.hosted` file as `HOSTED_DATABASE_URL=...`, then:

```bash
npm run hosted:db -- status              # counts only
npm run hosted:db -- seed                # load demo data if empty
npm run hosted:db -- reset --confirm     # delete everything and reload the demo data
```

These commands refuse to run against localhost or against the local `DATABASE_URL`.

**Checking a build before pushing:** `npm run vercel-build && npm run vercel:local` serves the
build output with the same routing on http://localhost:3301, and
`E2E_TARGET=vercel npm run test:e2e` runs the browser tests against it.

## Interface

Design tokens (palette, spacing scale, radii, type) live at the top of `client/src/styles.css`;
shared components (page header, section, card, table, field, status badge, banners, toasts,
icons) live in `client/src/ui.tsx`, and the sidebar/header shell in `client/src/layout.tsx`.
Brand color is teal on warm salt white. Status colors are kept outside the teal family, and
every status badge carries text. Three states are labelled the same way everywhere:
**Approved now** (green), **Proposed** (amber) and **Awaiting approval** (violet). The request
page is the review workspace: original request and approved requirement text on the left, the
impact assessment and proposed text (word-level diff) on the right, approvers underneath.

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
