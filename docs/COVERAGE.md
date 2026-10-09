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
| FR04 / UC4 Assess impact ★ | Request detail / assessment | impact_assessments (revisions, append-only), assessment_items, assessment_affected, specialist_inputs, request_messages | assessment: manager; specialist input: manager/specialist; internal data stripped for clients | api: no-scope-change + client redaction |
| FR05 / UC5 Decision | Record Change Decision | change_decisions | manager only; assessment required for accept/reject; reason required | api |
| FR06 / UC6 Client approval ★ | Client Approval | client_approvals (unique per cycle+approver), scope_changes (unique per request/decision) | listed client approver, own response only | api: 1-of-2, 2-of-2, decline, impersonation, double click, stale |
| FR08 / UC8 Issues ★ | Issues & Work › Requirement Issues; Flag Issue | requirement_issues, issue_clarifications | flag/resolve: manager/specialist; clients comment; account mgr read-only | api |
| FR09 / UC9 Assigned work ★ | Issues & Work › Assigned Work | implementation_tasks (row_version stale-edit guard) | manager manages; specialist updates own tasks only | api |
| FR10 / UC10 Track requests | Requests list, Request detail | client_requests, decisions, messages | all members, client-safe | api |
| FR11 / UC11 Dashboard & risks | Project Dashboard (risks section) | derived; project_risks; audit_events | risks: manager manages, specialist/account read, hidden from clients | api: metrics update after mutations |
| FR12 Detailed report | Report (print) | derived; request_status_history | all members; internal notes never included | api: as-of reconstruction + totals |
| Audit / activity | Dashboard, Activity | audit_events (append-only) | internal events hidden from clients | api |
| Integrity: append-only history | — | DB triggers | — | api: direct UPDATE rejected |
