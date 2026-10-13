# ScopeSync demo script

Seven slides with one live walkthrough in the middle. About **6 minutes** at a normal pace.
Words in quotation blocks are what to say; everything else is what to do. All people,
companies and data are fictional.

| Part | Slides | Time |
|---|---|---|
| Opening and problem | 1 to 4 | 1:50 |
| Live application | 5 | 3:20 |
| Wrap-up | 6 and 7 | 0:50 |

## Set up before you present (3 minutes)

**Where:** https://scope-sync-hazel.vercel.app (hosted). Backup: http://localhost:3001 (see
[DEMO.md](DEMO.md) to start it). The two do not share data, so stay on one.

**Open three browser windows that do not share a login** (a normal window, a private window,
and a second browser). Sign in to each and open **Acme CRM Implementation**. Every account
uses the password `password`.

| Window | Person | Sign in as | Leave it on |
|---|---|---|---|
| A | Maya Chen, Project Manager | `test@gmail.com` | **Requests** |
| B | Priya Nair, client | `test+priya@gmail.com` | **Client Approvals** |
| C | Laura Kim, client | `test+laura@gmail.com` | **Client Approvals** |

A fourth account, `test+specialist@gmail.com` (Daniel Ortiz, Implementation Specialist), is
only needed for the optional question at the end.

**Check the starting state in window A:** the **Requests** list shows **CR-005 "Add a
dashboard for regional sales managers"** as **Awaiting Client Approval**. If it shows
anything else, reset the demo first (see [DEMO.md](DEMO.md)).

Put the slides on slide 1 and keep window A behind them.

---

## Slide 1: ScopeSync (0:15)

> "Hi, I'm Justin. This is ScopeSync. It keeps client projects aligned with what was actually
> approved, by keeping approved requirements separate from changes that are only proposed."

## Slide 2: A new request can change the whole project (0:35)

> "Here is the situation it is built for. A project has an approved scope. In my example that
> includes standard sales reporting. Then the client asks for something new: a regional sales
> dashboard. That one request affects effort, other people's work and delivery dates.
>
> The rule ScopeSync enforces is simple. Nothing changes in approved scope until the project
> manager accepts the exact proposal and every client who has to sign off has approved it. In
> this demo that is two clients."

## Slide 3: Client changes arrive across different tools (0:30)

> "Today that request usually arrives in an email, the scope lives in a document, the work is
> in a task tool and the discussion is in chat. So two questions are hard to answer: is this
> already in scope, and who needs to approve it? When nobody is sure, the work quietly gets
> done anyway. That is scope creep."

## Slide 4: Meet Maya (0:30)

> "Meet Maya. She is the project manager for Acme's CRM rollout. Acme has just asked for a
> dashboard for regional sales managers. Maya needs to understand the impact, and she needs
> the approved scope to stay exactly as it is until the right people at Acme sign off. Let me
> show you how that works in the application."

## Slide 5: Live demo (3:20)

Switch to **window A (Maya)**.

### 1. The request and Maya's assessment (1:10)

**Click:** in **Requests**, click **CR-005**.

**You should see:** the title "CR-005 Add a dashboard for regional sales managers", status
**Awaiting Client Approval**, and a progress line ending at **Client approval**.

> "This is the request. Priya at Acme submitted it on September 28. On the left is what she
> asked for and why: Acme is reorganizing sales into four regions.
>
> On the right is Maya's impact assessment. Maya wrote this herself. ScopeSync does not
> analyse the request for her. It gives her one place to record the scope impact, the
> timeline impact and the effort, here 32 hours, along with input from the specialist who
> will build it."

**Scroll down** to the two columns headed **Approved now** and **Proposed**.

> "This is the part I care most about. On the left, what is approved today: requirement
> REQ-005, Standard sales reporting, version 1.1. On the right, exactly what would change:
> the new sentence is highlighted, the report pack moves from November 13 to November 18,
> and there is one new deliverable. Maya linked those herself when she assessed it."

**Scroll down** to the purple **Awaiting approval** band.

> "Maya accepted this on September 30 and named two people at Acme who must approve: Priya
> and Laura. It says zero of two. So right now this is only a proposal."

### 2. First client approval: nothing changes (0:50)

Switch to **window B (Priya)**.

**Click:** **Client Approvals** → **CR-005**. In **Comments** type `Approved for Sales
Operations.` Click **Approve**.

**You should see:** "Your approval was recorded (1 of 2). Approved scope changes only after
every required approval." The banner reads **Awaiting client approval (1 of 2 received)**.

> "Priya sees the same proposal, without the team's internal notes, and approves it. One of
> two."

Switch to **window A (Maya)**.

**Click:** **Requirements** in the sidebar.

**You should see:** **REQ-005** still at **v1.1**, marked **Change Pending**.

> "And here is the point. One approval is not enough. The requirement is still version 1.1.
> Anyone on the team who opens it sees what is actually approved."

### 3. Second client approval: the change is applied once (0:40)

Switch to **window C (Laura)**.

**Click:** **Client Approvals** → **CR-005**. In **Comments** type `Approved for IT.` Click
**Approve**.

**You should see:** "All approvals received. The change has been applied to approved scope."

> "Laura is the second approver. The moment she approves, ScopeSync applies the change, once,
> as a single step."

### 4. Version history and the report (0:40)

Switch to **window A (Maya)**.

**Click:** **REQ-005** in the Requirements list (reload the page if it was already open).

**You should see:** **Approved now v1.2**, and under **Version history** three rows:
**v1.2 Current approved** from **CR-005**, **v1.1 Superseded** from **CR-001**, and
**v1.0 Superseded**, the baseline.

> "Now it is version 1.2. The earlier versions are still here and cannot be edited, and each
> one links back to the request that created it."

**Click:** **Report** in the sidebar. It opens on last month, September.

**You should see:** CR-005 in the **Approved** group with **Complete: 2 of 2 approved**, and
in its detail block the chain Request → Assessment → Decision → Client approvals → Scope
change **SC-003** → Requirement version **REQ-005 v1.1 to v1.2**.

> "And the report puts the whole chain on one page: the request, the assessment, the
> decision, both approvals, and the version that resulted. It prints to PDF."

Switch back to the slides.

## Slide 6: What changes for Maya? (0:35)

> "So what changes for Maya? Before, requests were scattered, nobody was sure what was
> approved, and unplanned work crept in. With ScopeSync there is one approved baseline, a
> change needs explicit sign-off from the people who own it, and every change is traceable
> to a version and a report.
>
> To be clear about what this release does: the assessment is manual. Maya and her team
> decide the impact, and ScopeSync records it, enforces the approvals and keeps the history.
> Automated analysis is a possible later step, not something in this version."

## Slide 7: Every change has a clear decision (0:15)

> "That is ScopeSync: every change has a clear decision. Thank you. I'm happy to take
> questions."

---

## If you are asked

- **"What if a client says no?"** Open **Requests** → **CR-002**. It was rejected, with the
  reason, and its requirement is still at v1.0. A client decline works the same way: the
  request is closed and approved scope is untouched.
- **"What does the delivery team see?"** Sign in as `test+specialist@gmail.com` → **Issues &
  Work** → **Assigned Work**. Task **T-006** shows "Affected by approved change SC-003
  (CR-005)" and requirement version v1.2.
- **"Can a client see internal notes?"** No. In Priya's window open **Requests** → **CR-005**:
  there is no specialist input and no internal note. The server leaves them out for clients.
- **"Is there AI in this?"** Not in this release. Comparison and impact assessment are done
  by the project manager. It is listed as a later option.
- **"Could the same person approve twice, or the manager approve for the client?"** No. Only
  the named client approvers can respond, each once, and only for themselves.

## If something goes wrong

| Problem | Do this |
|---|---|
| CR-005 is not **Awaiting Client Approval** at the start | Reset the demo ([DEMO.md](DEMO.md)), then sign in again in each window. |
| The first click on the hosted site is slow | Wait a few seconds; the hosted database wakes up on first use. |
| The hosted site misbehaves | Switch all three windows to http://localhost:3001 and sign in with the same accounts. |
| A window shows the sign-in page | Sign in again; the password is `password`. |
| **Approve** is missing | That window is not Priya or Laura, or that person already approved. |

After the demo, reset so it is ready for next time. The demo can only be run once per reset,
because an approved change is permanent by design.
