-- ScopeSync initial schema.
-- Conventions:
--   * Internal ids are bigint identities; every project-owned record also has a
--     project-scoped sequence number rendered as a human key (REQ-005, CR-014).
--   * Approved requirement content lives only in immutable requirement_versions;
--     requirements.current_version_id is the single "current approved" pointer.
--   * audit_events, requirement_versions, request_status_history and
--     scope_change_items are append-only (enforced by triggers below).

CREATE TABLE organizations (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  kind        text NOT NULL CHECK (kind IN ('provider', 'client'))
);

CREATE TABLE users (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email            text NOT NULL UNIQUE,
  name             text NOT NULL,
  title            text,
  organization_id  bigint NOT NULL REFERENCES organizations(id),
  -- Organization-level capability. Only provider managers may create projects.
  org_role         text NOT NULL CHECK (org_role IN ('provider_manager', 'provider_staff', 'client')),
  password_hash    text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projects (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code                  text NOT NULL UNIQUE,
  name                  text NOT NULL,
  description           text NOT NULL DEFAULT '',
  provider_org_id       bigint NOT NULL REFERENCES organizations(id),
  client_org_id         bigint NOT NULL REFERENCES organizations(id),
  status                text NOT NULL DEFAULT 'planning'
                        CHECK (status IN ('planning', 'active', 'on_hold', 'completed')),
  phase                 text,
  start_date            date,
  go_live_date          date,
  next_milestone        text,
  next_milestone_date   date,
  -- Working draft of the baseline, editable only until the baseline is recorded.
  scope_draft           jsonb NOT NULL DEFAULT '{"requirements": [], "deliverables": []}',
  created_by            bigint NOT NULL REFERENCES users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE project_memberships (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id  bigint NOT NULL REFERENCES projects(id),
  user_id     bigint NOT NULL REFERENCES users(id),
  role        text NOT NULL CHECK (role IN ('manager', 'specialist', 'client', 'account_manager')),
  joined_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, user_id)
);
CREATE INDEX ON project_memberships (user_id);

-- 0..1 approved scope per project (domain model). Created when the baseline is recorded.
CREATE TABLE approved_scopes (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id        bigint NOT NULL UNIQUE REFERENCES projects(id),
  approved_on       date NOT NULL,
  approved_by_name  text NOT NULL,
  recorded_by       bigint NOT NULL REFERENCES users(id),
  recorded_at       timestamptz NOT NULL DEFAULT now(),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active'))
);

CREATE TABLE requirements (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id          bigint NOT NULL REFERENCES projects(id),
  seq                 int NOT NULL,
  status              text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  current_version_id  bigint,
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, seq)
);

CREATE TABLE requirement_versions (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requirement_id   bigint NOT NULL REFERENCES requirements(id),
  major            int NOT NULL,
  minor            int NOT NULL,
  title            text NOT NULL,
  description      text NOT NULL,
  owner_id         bigint REFERENCES users(id),
  retired          boolean NOT NULL DEFAULT false,
  change_summary   text NOT NULL,
  source           text NOT NULL CHECK (source IN ('baseline', 'change')),
  scope_change_id  bigint,
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (requirement_id, major, minor)
);
ALTER TABLE requirements
  ADD CONSTRAINT requirements_current_version_fk
  FOREIGN KEY (current_version_id) REFERENCES requirement_versions(id);

CREATE TABLE deliverables (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id  bigint NOT NULL REFERENCES projects(id),
  seq         int NOT NULL,
  name        text NOT NULL,
  owner_id    bigint REFERENCES users(id),
  due_date    date NOT NULL,
  status      text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'delivered', 'retired')),
  source      text NOT NULL CHECK (source IN ('baseline', 'change')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, seq)
);

CREATE TABLE client_requests (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id             bigint NOT NULL REFERENCES projects(id),
  seq                    int NOT NULL,
  title                  text NOT NULL,
  requested_change       text NOT NULL,
  reason                 text NOT NULL,
  is_new_scope           boolean NOT NULL DEFAULT false,
  submitted_by           bigint NOT NULL REFERENCES users(id),
  on_behalf_of           bigint REFERENCES users(id),
  submitted_at           timestamptz NOT NULL DEFAULT now(),
  status                 text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending', 'clarification_requested', 'awaiting_client_approval', 'approved', 'rejected')),
  status_reason          text,
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, seq)
);

CREATE TABLE request_requirement_links (
  request_id      bigint NOT NULL REFERENCES client_requests(id),
  requirement_id  bigint NOT NULL REFERENCES requirements(id),
  PRIMARY KEY (request_id, requirement_id)
);

CREATE TABLE request_status_history (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id  bigint NOT NULL REFERENCES client_requests(id),
  status      text NOT NULL,
  reason      text,
  actor_id    bigint REFERENCES users(id),
  changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON request_status_history (request_id, changed_at);

-- Client-visible clarification conversation on a request.
CREATE TABLE request_messages (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id  bigint NOT NULL REFERENCES client_requests(id),
  author_id   bigint NOT NULL REFERENCES users(id),
  kind        text NOT NULL CHECK (kind IN ('question', 'response', 'comment')),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- INTERNAL: never returned to client-role members.
CREATE TABLE specialist_inputs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id  bigint NOT NULL REFERENCES client_requests(id),
  author_id   bigint NOT NULL REFERENCES users(id),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Every save creates a new revision; the highest revision is current.
CREATE TABLE impact_assessments (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id       bigint NOT NULL REFERENCES client_requests(id),
  revision         int NOT NULL,
  scope_impact     text NOT NULL,
  timeline_impact  text NOT NULL,
  timeline_basis   text NOT NULL DEFAULT 'estimate' CHECK (timeline_basis IN ('estimate', 'confirmed', 'none')),
  effort_hours     numeric(8,1) CHECK (effort_hours IS NULL OR effort_hours >= 0),
  estimate_basis   text,
  dependencies     text,
  open_risks       text,
  internal_notes   text,            -- INTERNAL
  assessed_by      bigint NOT NULL REFERENCES users(id),
  assessed_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, revision)
);

-- The exact proposed changes contained in an assessment revision.
CREATE TABLE assessment_items (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  assessment_id         bigint NOT NULL REFERENCES impact_assessments(id),
  position              int NOT NULL,
  kind                  text NOT NULL CHECK (kind IN (
                          'modify_requirement', 'add_requirement', 'retire_requirement',
                          'reference_requirement', 'add_deliverable', 'change_deliverable_date')),
  requirement_id        bigint REFERENCES requirements(id),
  base_version_id       bigint REFERENCES requirement_versions(id),
  proposed_title        text,
  proposed_description  text,
  proposed_owner_id     bigint REFERENCES users(id),
  deliverable_id        bigint REFERENCES deliverables(id),
  proposed_name         text,
  base_due_date         date,
  proposed_due_date     date,
  change_summary        text NOT NULL
);

-- Work and people the assessment says are affected (traceability).
CREATE TABLE assessment_affected (
  assessment_id  bigint NOT NULL REFERENCES impact_assessments(id),
  entity_type    text NOT NULL CHECK (entity_type IN ('task', 'deliverable', 'stakeholder')),
  entity_id      bigint NOT NULL,
  PRIMARY KEY (assessment_id, entity_type, entity_id)
);

CREATE TABLE change_decisions (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id         bigint NOT NULL REFERENCES client_requests(id),
  outcome            text NOT NULL CHECK (outcome IN ('accept', 'reject', 'clarify')),
  reason             text NOT NULL,
  assessment_id      bigint REFERENCES impact_assessments(id),   -- frozen proposal for accept
  decided_by         bigint NOT NULL REFERENCES users(id),
  decided_at         timestamptz NOT NULL DEFAULT now(),
  -- Review-cycle state for accept decisions.
  cycle_status       text CHECK (cycle_status IN ('awaiting', 'applied', 'declined', 'invalidated', 'stale')),
  cycle_closed_at    timestamptz,
  cycle_note         text,
  CHECK ((outcome = 'accept') = (cycle_status IS NOT NULL)),
  CHECK (outcome <> 'accept' OR assessment_id IS NOT NULL)
);
-- At most one open review cycle per request.
CREATE UNIQUE INDEX one_open_cycle_per_request ON change_decisions (request_id) WHERE cycle_status = 'awaiting';

CREATE TABLE client_approvals (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  decision_id   bigint NOT NULL REFERENCES change_decisions(id),
  approver_id   bigint NOT NULL REFERENCES users(id),
  response      text NOT NULL DEFAULT 'pending' CHECK (response IN ('pending', 'approved', 'declined', 'void')),
  comment       text,
  responded_at  timestamptz,
  UNIQUE (decision_id, approver_id)
);

CREATE TABLE scope_changes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id    bigint NOT NULL REFERENCES projects(id),
  seq           int NOT NULL,
  request_id    bigint NOT NULL UNIQUE REFERENCES client_requests(id),   -- applied at most once per request
  decision_id   bigint NOT NULL UNIQUE REFERENCES change_decisions(id),
  description   text NOT NULL,
  effective_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, seq)
);
ALTER TABLE requirement_versions
  ADD CONSTRAINT requirement_versions_scope_change_fk
  FOREIGN KEY (scope_change_id) REFERENCES scope_changes(id);

CREATE TABLE scope_change_items (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope_change_id  bigint NOT NULL REFERENCES scope_changes(id),
  kind             text NOT NULL,
  requirement_id   bigint REFERENCES requirements(id),
  from_version_id  bigint REFERENCES requirement_versions(id),
  to_version_id    bigint REFERENCES requirement_versions(id),
  deliverable_id   bigint REFERENCES deliverables(id),
  before_value     jsonb,
  after_value      jsonb
);

CREATE TABLE implementation_tasks (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id      bigint NOT NULL REFERENCES projects(id),
  seq             int NOT NULL,
  title           text NOT NULL,
  requirement_id  bigint REFERENCES requirements(id),
  deliverable_id  bigint REFERENCES deliverables(id),
  assignee_id     bigint REFERENCES users(id),
  due_date        date,
  status          text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'blocked', 'done')),
  blocker         text,
  progress_note   text,
  updated_by      bigint REFERENCES users(id),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     int NOT NULL DEFAULT 1,
  UNIQUE (project_id, seq),
  CHECK (status <> 'blocked' OR (blocker IS NOT NULL AND length(trim(blocker)) > 0))
);

CREATE TABLE requirement_issues (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id      bigint NOT NULL REFERENCES projects(id),
  seq             int NOT NULL,
  requirement_id  bigint NOT NULL REFERENCES requirements(id),
  description     text NOT NULL,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_discussion', 'resolved')),
  flagged_by      bigint NOT NULL REFERENCES users(id),
  flagged_at      timestamptz NOT NULL DEFAULT now(),
  resolution      text,
  resolved_by     bigint REFERENCES users(id),
  resolved_at     timestamptz,
  UNIQUE (project_id, seq),
  CHECK (status <> 'resolved' OR (resolution IS NOT NULL AND length(trim(resolution)) > 0))
);

CREATE TABLE issue_clarifications (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  issue_id    bigint NOT NULL REFERENCES requirement_issues(id),
  author_id   bigint NOT NULL REFERENCES users(id),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE project_risks (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id       bigint NOT NULL REFERENCES projects(id),
  seq              int NOT NULL,
  title            text NOT NULL,
  description      text NOT NULL,
  severity         text NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'mitigating', 'resolved')),
  owner_id         bigint REFERENCES users(id),
  request_id       bigint REFERENCES client_requests(id),
  requirement_id   bigint REFERENCES requirements(id),
  resolution       text,
  created_by       bigint NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, seq)
);

CREATE TABLE audit_events (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id      bigint REFERENCES projects(id),
  entity_type     text NOT NULL,
  entity_id       bigint,
  entity_key      text,
  action          text NOT NULL,
  summary         text NOT NULL,
  actor_id        bigint REFERENCES users(id),
  client_visible  boolean NOT NULL DEFAULT true,
  data            jsonb,
  occurred_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_events (project_id, occurred_at DESC);

-- Append-only enforcement for historical records.
CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'P0001';
END $$;

CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER requirement_versions_append_only BEFORE UPDATE OR DELETE ON requirement_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER request_status_history_append_only BEFORE UPDATE OR DELETE ON request_status_history
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER scope_change_items_append_only BEFORE UPDATE OR DELETE ON scope_change_items
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER impact_assessments_append_only BEFORE UPDATE OR DELETE ON impact_assessments
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER assessment_items_append_only BEFORE UPDATE OR DELETE ON assessment_items
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Session store used by connect-pg-simple.
CREATE TABLE user_sessions (
  sid     varchar NOT NULL PRIMARY KEY,
  sess    json NOT NULL,
  expire  timestamp(6) NOT NULL
);
CREATE INDEX ON user_sessions (expire);
