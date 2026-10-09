# Presentation walkthrough (about 12 minutes)

Every step below is automated in `e2e/walkthrough.spec.ts` (`npm run test:e2e`), so the
expected results are verified against a freshly seeded database.

## Before you present

1. `npm run db:reset` to restore the original demo data. Run it again before each rehearsal: the
   walkthrough changes data, and CR-007 only exists after step 1.
2. `npm run dev`, then open **http://localhost:5173**.
3. **Switching people:** use **Sign out** (top right), then **Continue with demo access** on the
   login page and click the next person. That is a normal password sign-in with the demo password
   `scopesync-demo`. To keep two people open at once, use a second browser or a private window.
   Private windows share one session with each other.

People used: **Maya Chen** (project manager), **Daniel Ortiz** (implementation specialist),
**Priya Nair** and **Laura Kim** (client stakeholders, required approvers), **Marcus Lee**
(client, not an approver).

## Opening (1 min) — Maya Chen

- **Projects** → *Acme CRM Implementation* → **Dashboard**: 7 approved requirements, 3 pending
  requests, 2 approved changes, 3 unresolved risks, 33% work completed.
- **Requirements**: REQ-005 shows *Change Pending*. CR-005 proposes v1.2 and is still awaiting
  two client approvals, so REQ-005 stays at **v1.1**.

## 1. Submit a request — Laura Kim

**Submit Request**:
- Summary: `Add a Partner Review pipeline stage`
- Requested change: `Add a Partner Review stage between Qualification and Proposal.`
- Reason: `Partner-sourced deals need a review step before a proposal goes out.`
- Tick **REQ-003 Sales pipeline and opportunity tracking** → **Submit Request**.

Result: **CR-007**, status *Pending*.

## 2. Specialist input — Daniel Ortiz

Requests → **CR-007** → Specialist input: `Configuration only: add the stage and update stage
probabilities. About 6 hours including testing.` → **Add Input**.

Point out the label *Internal, not shown to the client*.

## 3. Assess the impact — Maya Chen

Requests → **CR-007** → Impact assessment:
- Scope impact: `Adds one pipeline stage to REQ-003. No other requirement changes.`
- Timeline impact: `No change to milestones.` Timeline basis: **Confirmed**. Effort: `6`.
- **Add proposed change** → *Modify requirement* → **REQ-003 … (v1.0)**. Edit the proposed
  description to say *Seven pipeline stages, including Partner Review between Qualification and
  Proposal, …*. Change summary: `Added Partner Review stage`.
- **Save Assessment**. Point out: *Saving does not change approved scope.*

Show **Requirements → REQ-003**: still **v1.0**.

## 4. Accept with two required approvers — Maya Chen

On CR-007 → **Record Decision** → **Accept Proposed Change**, reason `Small configuration change;
no milestone impact.` Laura is preselected as the requester; also tick **Priya Nair**.

Read the preview aloud: *Approved scope stays as it is until Laura Kim and Priya Nair approve.* →
**Save Decision**. Status: *Awaiting Client Approval*.

Show **REQ-003**: current approved **v1.0**, with a separate amber card *Proposed version: v1.1 —
This is not approved scope*. The added words are highlighted.

## 5. The client view — Priya Nair (optional: Marcus Lee)

- Priya opens CR-007. She sees the assessment but no specialist input.
- Optional: Marcus Lee → Client Approvals → CR-007 shows *Only the client approvers listed above
  can respond*, with no Approve button.

## 6. First approval — Priya Nair

**Client Approvals** (badge **2**: CR-005 and CR-007 both await Priya) → CR-007 → comment `Approved for sales operations.` →
**Approve**. The banner reads *Awaiting client approval (1 of 2 received)*.

Show **Requirements**: REQ-003 is still **v1.0** and marked *Change Pending*. **Partial approval does
not change scope.**

## 7. Second approval — Laura Kim

Client Approvals → CR-007 → **Approve**. The banner reads *This approval cycle is closed: Applied
to approved scope as SC-003*.

Then, as Daniel or Maya:
- **REQ-003** is current approved **v1.1** with the new text. Version history shows v1.1 (CR-007,
  current) and v1.0 (Baseline, superseded).
- **Dashboard**: Approved changes **3**.

## 8. Rejection — Maya Chen

Requests → **CR-006** (single sign-on) → assessment: scope impact `Replaces password sign-in for all
85 users; requires an identity provider integration not in scope.`, timeline `Estimate: two
additional weeks…`, effort `60` → **Save Assessment** → **Record Decision** → **Reject**, reason
`Out of scope for this release; plan single sign-on as a phase 2 project.` → **Save Decision**.

Status *Rejected*; **REQ-006 is still v1.0**.

## 9. Clarification — Priya Nair, then Daniel Ortiz

- **Request clarification (CR-004):** Priya opens CR-004 (*Clarification Requested*) and answers
  `Yes. Users can attend training during the week of Nov 23.` → **Send Answer**. CR-004 returns to
  *Pending* for Maya.
- **Requirement issue (ISS-003):** Priya → Issues & Work → ISS-003 → `Acme uses fiscal quarters
  starting in February.` → **Post Message**. Clients can comment but cannot resolve.
- Daniel → ISS-003 → Status **Resolved**, resolution `Forecast uses fiscal quarters starting in
  February. Confirmed by Priya Nair.` → **Save Issue**.

## 10. Task progress — Daniel Ortiz

Dashboard: **33%**. Issues & Work → **Assigned Work** (shows *My tasks*) → **T-006** → **Update** →
status **Done**, note `All five standard reports built and reviewed.` → **Save Update**.

Dashboard: **44%**, *4 of 9 tasks done*. Also mention T-005 is *Blocked*, with its blocker shown on
the dashboard.

## 11. Report — Maya Chen

**Report**: Submitted from `2026-08-01` to today, Status as of blank (current) → **Generate**:
- CR-007's traceability chain: Request → Assessment → Decision → *Complete: 2 of 2 approved* →
  SC-003 → *REQ-003 v1.0 to v1.1*.
- CR-006: *None. Approved scope is unchanged.*
- Totals: 7 requests (Approved 3, Rejected 2, …).

Then from `2026-09-01` to `2026-09-30`, Status as of `2026-09-30` → **Generate**. The report is
*reconstructed from record history*: CR-004 shows *Clarification Requested* and CR-006 shows
*Pending*, as they stood on Sep 30.

**Print / Save as PDF** gives a landscape report with page numbers.

## If something goes wrong

- *"Someone saved a newer …"* means two windows edited the same record. Reload the page.
- Wrong state, or CR-007 already exists: stop, run `npm run db:reset`, and sign in again.
- Port already in use: set `PORT` (API) and/or `WEB_PORT` (UI) in `.env`.
