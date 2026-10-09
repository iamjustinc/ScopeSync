# ScopeSync — Implementation Plan

## Stack (and why)

| Layer | Choice | Reason |
|---|---|---|
| Language | TypeScript everywhere | One language and shared types across API and UI. |
| API | Node 22 + Express 5 | Small, well known, async error handling built in. |
| Database | PostgreSQL 16 via `pg`, plain SQL migrations | Transactions and row locks make approval application atomic and idempotent; SQL is explicit and reviewable. Triggers make history tables append-only. |
| Auth | Server sessions (`express-session` + Postgres store), bcrypt passwords | Standard session login; cookie is httpOnly/SameSite; mutations need an app header (CSRF guard). |
| Validation | zod | Field-level error messages returned to forms. |
| UI | React 19 + Vite + React Router, hand-written CSS | Mockup look (white/gray workspace, blue actions, left nav) without a heavy UI kit. |
| Tests | Vitest + Supertest against a real Postgres test DB; Playwright for browser E2E | Integrity and permission rules are tested through the real API and database. |

No AI provider, integrations or hosting are required for release one (PRD §4, confirmed).

## Architecture

```
client/            React SPA (screens per mockup)
server/src/
  db/              pool, transaction helper, SQL migrations
  auth/            sessions, password hashing, membership middleware
  domain/          business rules (one module per area); the only code that writes data
    workflow.ts    decisions, approvals, applyChange() — the only post-baseline scope writer
  routes/          thin HTTP layer: validate -> domain -> JSON
  seed/            coherent fictional dataset built through the domain functions
tests/             API integration tests (Vitest)
e2e/               browser tests (Playwright)
```

## Phases

1. Foundation — schema, migrations, sessions, memberships, permission matrix, audit log.
2. Projects, baseline (draft → record → frozen), requirements list/detail, version history.
3. Requests: submit, list/filter, clarification thread, internal specialist input, versioned assessments with exact proposal items.
4. Manager decisions, multi-approver cycles, atomic/idempotent application, stale-proposal protection.
5. Issues, assigned work, risks, dashboard, activity, detailed report (as-of reconstruction, print layout).
6. End-to-end verification, setup documentation.

## Key decisions (PRD "Proposed" defaults adopted)

- Approved content lives only in immutable `requirement_versions`; `requirements.current_version_id` is the single "current approved" pointer.
- Each assessment save is a new revision. Accepting a request freezes the revision the manager reviewed; approvers respond to that exact decision id.
- Revising the assessment while awaiting approval invalidates the cycle (pending approvals voided, request back to Pending).
- Client decline → Rejected with the client-declined reason; manager acceptance history is retained.
- Accept with no approvers → applied immediately; otherwise all designated approvers must approve.
- Before applying, every base version / deliverable date must still be current; otherwise the cycle is marked stale and nothing is written. Applying a change also marks other open cycles built on the superseded versions as stale.
- Approved and Rejected are terminal.
- Clients see all requests on their project (with a "My requests" filter); specialist input, internal assessment notes, tasks and risks are excluded from client responses.
- Report: requests submitted in the period, reconstructed as of the end of the "status as of" date (UTC) from status history and timestamps. Internal notes are never in the report.
