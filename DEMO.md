# ScopeSync demo walkthrough

**Presenting with slides?** Use [DEMO-SCRIPT.md](DEMO-SCRIPT.md): the word-for-word script for
the seven-slide deck. This file is the longer reference walkthrough, plus startup, reset and
recovery.

A 6-minute walkthrough of the first release using the fictional **Acme CRM Implementation**
project. Everything below was rehearsed from the starting state on Oct 12, 2026, with a
separate browser session per person. The startup commands were also run from a cold start
(application and database both stopped) on the same day. All names, companies and data are
fictional.

## Two ways to run it

| | URL | Data |
|---|---|---|
| **Hosted** | https://scope-sync-hazel.vercel.app | Hosted database (Neon). Nothing to start. |
| **Local backup** | http://localhost:3001 | The database on this Mac. Start it with the steps below. |

Both hold the same starting dataset and the same accounts and password, and the walkthrough
is identical. They do not share data: what you do on one does not appear on the other.

**Resetting the hosted demo** (no terminal needed): in Vercel open **scope-sync → Environment
Variables**, add `RESET_DEMO_ON_DEPLOY` (type Config, Production) with **today's date in UTC**
as `YYYY-MM-DD`, then **Deployments → latest Production → Redeploy**. About 30 seconds later
the hosted data is back at the starting state. Delete the variable afterwards. A wrong or
old date does nothing. From 5 pm Pacific the UTC date is already tomorrow's.

## Before the demo: local backup (2 minutes)

Run these in a terminal, from the repository folder
(`/Users/justinsmacbookair/Downloads/ScopeSync/ScopeSync`), in this order. The database must
be running before the application starts.

**1. Start the database.** Needed after a reboot or after stopping it. It should end with
`server started`. If it says `another server might be running` and `could not start server`,
the database is already running: carry on.

```bash
/Applications/Postgres.app/Contents/Versions/latest/bin/pg_ctl -D .pgdata -o "-p 54817 -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -l .pgdata/server.log start
```

**2. Put the demo data in its starting state.** This is the only command that changes demo
data, and it only runs when you type it. Without `--confirm` it prints what it would do and
changes nothing.

```bash
npm run demo:reset -- --confirm
```

**3. Start the application** (one process, API and web on one port; it never resets data):

```bash
npm run build && npm start
```

Wait for `ScopeSync API listening on http://localhost:3001` (about five seconds), then open
**http://localhost:3001**. Leave this terminal open for the whole demo: closing it or pressing
Ctrl+C stops the application. Saved data is not affected by stopping or restarting it.

**4. Open three browser windows that do not share a login**, for example a normal window, a
private window and a second browser. Sign in on the login page with **Continue with demo
access** (it lists the accounts and performs a normal sign-in), or type the email and the
demo password. Every demo account uses the same password.

| Window | Person | Email | Password | Role |
|---|---|---|---|---|
| A | Maya Chen | `test@gmail.com` | `password` | Project Manager |
| B | Priya Nair | `test+priya@gmail.com` | `password` | Client Stakeholder, approver on CR-005 |
| C (first) | Laura Kim | `test+laura@gmail.com` | `password` | Client Stakeholder, approver on CR-005 |
| C (step 10) | Daniel Ortiz | `test+specialist@gmail.com` | `password` | Implementation Specialist |

These are fictional demo identities, used only as sign-in names: the application never sends
email. Each is a separate account with its own role. Other demo accounts follow the same
pattern (`test+sam@gmail.com`, `test+tom@gmail.com`, `test+marcus@gmail.com`, ...), all with
the password `password`. A reset recreates them with these details.

In each window open **Acme CRM Implementation**.

### Starting state to expect

- Dashboard: 7 approved requirements, 2 approved changes, 3 open requests, 3 of 9 tasks done.
- CR-005 "Add a dashboard for regional sales managers" is **Awaiting Client Approval** from
  Priya Nair and Laura Kim (0 of 2).
- REQ-005 "Standard sales reporting" is approved at **v1.1**, with **v1.2 proposed**.
- CR-004 "Move go-live one week earlier" is **Clarification Requested**, CR-006 "Single
  sign-on with Acme's identity provider" is **Pending** and not assessed, CR-002 "Import
  historical quotes from the legacy system" is **Rejected**. CR-001 and CR-003 are
  **Approved**.
- The next new request will be numbered **CR-007** and the next scope change **SC-003**.
- T-006 "Build standard report pack" is assigned to Daniel Ortiz and **In Progress**.

## Walkthrough

| # | Time | Window | Do this | Expect |
|---|---|---|---|---|
| 1 | 0:00 | A Maya | Open **Dashboard**. | Three requests needing action, each with its next step and owner; one blocked task; Scope position 7 / 2 / 3. Risks, approved changes and recent activity open from their headings. |
| 2 | 0:40 | A Maya | **Requirements** → **REQ-005**. | List shows *Change Pending* but still v1.1. Detail shows **Approved now v1.1** beside **Proposed v1.2** ("This is not approved scope"), and history v1.0 → v1.1. |
| 3 | 1:20 | B Priya | **Submit Request**. Requested change: `Add a "Preferred contact method" field to the lead form.` Reason: `Sales reps want to know whether a lead prefers email or phone.` Tick **REQ-002**. **Submit Request**. | New request **CR-007**, status **Pending**. Approved scope is untouched. |
| 4 | 2:00 | B Priya | **Requests** → **CR-004** → answer the question: `Yes, users can be released for training that week.` → **Send Answer**. | CR-004 returns to **Pending** for the manager; the question and answer stay on the request. |
| 5 | 2:30 | A Maya | **Requests** → **CR-005**. | The review workspace: original request and impact assessment on top; **Approved now** text beside **Proposed** text with the added sentence highlighted; D-03 Nov 13 → Nov 18; a new deliverable; **Awaiting approval 0 of 2**. Internal specialist input and internal notes are visible to Maya. |
| 6 | 3:10 | B Priya | Open **CR-005** in the client window, then **Respond to Approval** → comment `Approved for Sales Operations.` → **Approve**. | Before approving: no specialist input or internal notes on Priya's page. After: "Your approval was recorded (1 of 2)". |
| 7 | 3:40 | A Maya | **Requirements** → **REQ-005**. | Still **v1.1**. One approval of two changes nothing. |
| 8 | 4:00 | C Laura | **Client Approvals** → **CR-005** → comment `Approved for IT.` → **Approve**. | "All approvals received. The change has been applied to approved scope." |
| 9 | 4:20 | A Maya | Reload **REQ-005**, then **Approved Scope**, then **Requests** → **CR-005**. | REQ-005 is **v1.2**, history has three versions and names CR-005. D-03 is due **Nov 18, 2026** and D-05 "Regional sales manager dashboard" exists. CR-005 is **Approved**, applied once as **SC-003**. |
| 10 | 5:00 | C Daniel | Sign out Laura, sign in as Daniel. **Issues & Work** → **Assigned Work**. On **T-006** click **Update**, set **Blocked**, blocker `Need the list of the four regions and their managers.` → **Save Update**. | T-006 shows "Affected by approved change SC-003 (CR-005)", requirement **v1.2** and "Requirement changed since last update". After saving it is **Blocked**. |
| 11 | 5:30 | A Maya | **Dashboard**. | Approved changes **3**; the new blocker is listed under Blocked work; CR-007 and CR-004 are in Requests needing action. |
| 12 | 5:50 | A Maya | **Report**: Submitted from `2026-09-01`, to `2026-09-30`, Status as of `2026-09-30` → **Generate**. Then clear **Status as of** → **Generate**. Optionally **Print / Save as PDF**. | As of Sep 30, CR-005 is still *Awaiting Client Approval* with "Approved scope remains unchanged". With no cutoff it is *Approved*, "Complete: 2 of 2 approved", REQ-005 v1.1 to v1.2. |

### If there is time left

- **Rejected request:** **Requests** → **CR-002**. Rejected with its reason; REQ-001 is still v1.0.
- **Issue:** **Issues & Work** → **ISS-002**, a clarification thread between the team and the client.
- **Activity:** every step above is in the append-only activity history.
- **Access:** in Priya's window there is no Assigned Work tab and no risks section.

## Recovery

| Problem | What to do |
|---|---|
| A step was done out of order or twice, or you want to start again | `npm run demo:reset -- --confirm`, then reload each window and sign in again. Takes about 3 seconds; the server can stay running. |
| "Too many failed attempts" at sign-in | Stop the server (Ctrl+C) and run `npm start` again. The limit is kept in memory only. |
| Page shows an error or "Not found" after a reset | Reload and sign in again; the reset ends every session. |
| The site does not load | Check the server is running (`npm start`). If it says the port is in use, something else is on 3001: run `PORT=3002 npm start` and open http://localhost:3002. |
| `npm start` prints "ScopeSync cannot reach its database" and stops | The database is not running: run the step 1 command, then `npm start` again. |
| You closed the terminal or pressed Ctrl+C | Run `npm start` again (no rebuild needed). Data and sign-ins are kept; reload the browser windows. |
| The database restarts while the server is running | Nothing to do: the server reconnects on the next click. |
| Approve button is missing for a client | That person is not a designated approver on the request, or has already responded. Use Priya Nair and Laura Kim for CR-005. |

## Shutting down afterwards

Press Ctrl+C in the terminal running the application, then stop the database:

```bash
/Applications/Postgres.app/Contents/Versions/latest/bin/pg_ctl -D .pgdata stop
```

This stops only ScopeSync's own database (port 54817). Everything saved is still there the
next time you run steps 1 and 3; run step 2 only when you want the starting state back.

## What the reset does

`npm run demo:reset -- --confirm` deletes every row in the database named by `DATABASE_URL`
in `.env` and reloads the fictional dataset. It refuses to run when `NODE_ENV=production`.
Starting or restarting the application never resets or reseeds data. After the rehearsal the
dataset was reset and compared with a copy taken beforehand: identical.
