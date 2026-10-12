// End-to-end verification of the first-release workflows against a RUNNING ScopeSync server.
//
//   npm run verify:release
//
// It rebuilds a dedicated database (VERIFY_DATABASE_URL, whose name must end in "_verify"),
// starts the production build on VERIFY_PORT, signs in as separate people over HTTP, runs the
// workflows in a new "Verification Project", restarts the server and re-checks what was stored.
// It never touches the demo database (DATABASE_URL).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import pg from 'pg';

if (existsSync('.env')) process.loadEnvFile('.env');
const DB = process.env.VERIFY_DATABASE_URL;
const PORT = process.env.VERIFY_PORT ?? '3201';
const PASSWORD = process.env.SEED_PASSWORD ?? 'scopesync-demo';
if (!DB || !/_verify(\?|$)/.test(DB)) {
  console.error('Set VERIFY_DATABASE_URL to a dedicated database whose name ends in "_verify". Refusing to run.');
  process.exit(2);
}
if (DB === process.env.DATABASE_URL) {
  console.error('VERIFY_DATABASE_URL must not be the demo database.');
  process.exit(2);
}
if (!existsSync('dist/server/server/src/index.js')) {
  console.error('Build first: npm run build');
  process.exit(2);
}
const BASE = `http://127.0.0.1:${PORT}`;
const serverEnv = { ...process.env, DATABASE_URL: DB, PORT, NODE_ENV: 'development', SESSION_SECRET: 'verify-session-secret-verify-session-secret', DEMO_MODE: 'true', SEED_PASSWORD: PASSWORD };

/* ---------------- harness ---------------- */

const results = [];
let section = '';
function check(name, ok, detail = '') {
  results.push({ section, name, ok: !!ok, detail: ok ? '' : String(detail).slice(0, 300) });
  if (!ok) console.log(`  FAIL  [${section}] ${name}  ${String(detail).slice(0, 300)}`);
}
const eq = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected), `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);

let server;
async function startServer() {
  server = spawn('node', ['dist/server/server/src/index.js'], { env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  server.once('exit', (codeOrNull) => {
    if (server && !server.stopping) console.log(`\nSERVER EXITED UNEXPECTEDLY (code ${codeOrNull}). Last output:\n${log.slice(-1500)}`);
  });
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server did not start:\n' + log);
}
async function stopServer() {
  if (!server) return;
  if (server.exitCode === null && server.signalCode === null) {
    server.stopping = true;
    const done = new Promise((r) => server.once('exit', r));
    server.kill('SIGTERM');
    await done;
  }
  server = null;
}

const EMAIL = {
  maya: 'maya.chen@northbridge.example', jonas: 'jonas.weber@northbridge.example', daniel: 'daniel.ortiz@northbridge.example',
  sam: 'sam.rivera@northbridge.example', tom: 'tom.becker@northbridge.example', priya: 'priya.nair@acme.example',
  laura: 'laura.kim@acme.example', marcus: 'marcus.lee@acme.example', ravi: 'ravi.patel@kestrel.example',
};
/** One authenticated session per person: its own cookie, like a separate browser. */
async function login(who) {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { 'X-Requested-With': 'ScopeSync', ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = await res.text();
    let json = {};
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, body: json, text, code: json?.error?.code, fields: json?.error?.fields ?? {} };
  };
  const res = await call('POST', '/auth/login', { email: EMAIL[who], password: PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${who}: ${res.status} ${res.text}`);
  return {
    who,
    get: (p) => call('GET', p),
    post: (p, b) => call('POST', p, b ?? {}),
    put: (p, b) => call('PUT', p, b ?? {}),
    patch: (p, b) => call('PATCH', p, b ?? {}),
    del: (p) => call('DELETE', p),
    cookie: () => cookie,
  };
}

const pool = new pg.Pool({ connectionString: DB, max: 2 });
pool.on('error', () => {});
const sql = async (text, params = []) => (await pool.query(text, params)).rows;
const count = async (from, params = []) => Number((await sql(`SELECT COUNT(*) AS n FROM ${from}`, params))[0].n);

/* ---------------- run ---------------- */

async function main() {
  console.log(`Verification database: ${DB.replace(/:[^:@/]+@/, ':***@')}`);
  const seed = spawnSync('node', ['--import', 'tsx', 'server/src/seed/run.ts', '--reset'], { env: serverEnv, encoding: 'utf8' });
  if (seed.status !== 0) throw new Error('Seeding the verification database failed:\n' + seed.stdout + seed.stderr);
  await startServer();

  const [maya, jonas, daniel, sam, tom, priya, laura, marcus, ravi] = await Promise.all(
    ['maya', 'jonas', 'daniel', 'sam', 'tom', 'priya', 'laura', 'marcus', 'ravi'].map(login),
  );

  /* ===== 1. UC1 + UC2: create project, memberships, baseline ===== */
  section = '1 UC1/UC2 project, memberships, baseline';
  const opts = (await maya.get('/projects/new/options')).body;
  const acme = opts.clientOrganizations.find((o) => o.name === 'Acme Corporation');
  const people = (await maya.get(`/projects/new/options?clientOrgId=${acme.id}`)).body.people;
  const uid = (name) => people.find((p) => p.name === name).id;
  eq('non-manager cannot open project creation', (await daniel.get('/projects/new/options')).status, 403);
  eq('client cannot create a project', (await priya.post('/projects', { name: 'X', clientOrgId: acme.id })).status, 403);
  const bad = await maya.post('/projects', { name: '', clientOrgId: '' });
  check('missing name and client fail with field errors', bad.status === 400 && bad.fields.name && bad.fields.clientOrgId, bad.text);
  const before = await count('projects');
  const created = await maya.post('/projects', {
    name: 'Verification Project', description: 'Dedicated workspace for release verification.', clientOrgId: acme.id, status: 'active',
    startDate: '2026-10-01', goLiveDate: '2026-12-18',
    members: [
      { userId: uid('Daniel Ortiz'), role: 'specialist' }, { userId: uid('Sam Rivera'), role: 'specialist' },
      { userId: uid('Tom Becker'), role: 'account_manager' }, { userId: uid('Priya Nair'), role: 'client' }, { userId: uid('Laura Kim'), role: 'client' },
    ],
  });
  eq('project created', created.status, 201);
  const code = created.body.code;
  const V = `/projects/${code}`;
  eq('exactly one project row added', await count('projects'), before + 1);
  eq('creator can open the project as manager', (await maya.get(V)).body.role, 'manager');
  eq('memberships persisted with roles', (await maya.get(`${V}/members`)).body.members.map((m) => `${m.name}:${m.role}`).sort(),
    ['Daniel Ortiz:specialist', 'Laura Kim:client', 'Maya Chen:manager', 'Priya Nair:client', 'Sam Rivera:specialist', 'Tom Becker:account_manager']);
  check('project appears in the creator\'s and a member\'s list only', (await maya.get('/projects')).body.projects.some((p) => p.code === code) && (await priya.get('/projects')).body.projects.some((p) => p.code === code) && !(await marcus.get('/projects')).body.projects.some((p) => p.code === code));
  eq('non-member client gets 404', (await marcus.get(V)).status, 404);
  eq('other-organisation client gets 404', (await ravi.get(`${V}/requirements`)).status, 404);
  eq('another manager who is not a member gets 404', (await jonas.get(`${V}/scope`)).status, 404);
  const wrongOrg = await maya.post(`${V}/members`, { userId: (await sql(`SELECT id FROM users WHERE email = $1`, [EMAIL.ravi]))[0].id, role: 'client' });
  eq('a client from another organisation cannot be added', wrongOrg.status, 400);
  eq('no baseline yet: scope reports not recorded', (await maya.get(V)).body.counts.baselineRecorded, false);

  const draft = {
    requirements: [
      { title: 'Customer onboarding form', description: 'A single onboarding form captures company, billing contact and plan.', ownerId: uid('Daniel Ortiz') },
      { title: 'Invoice export', description: 'Invoices export to CSV once a day.', ownerId: uid('Sam Rivera') },
      { title: 'Usage dashboard', description: 'A dashboard shows monthly active users by plan.', ownerId: uid('Daniel Ortiz') },
    ],
    deliverables: [
      { name: 'Configured sandbox', ownerId: uid('Sam Rivera'), dueDate: '2026-11-06' },
      { name: 'Training session', ownerId: uid('Maya Chen'), dueDate: '2026-12-04' },
    ],
    approvedByName: 'Priya Nair, VP Sales Operations, Acme Corporation', approvedOn: '2026-10-05',
  };
  eq('specialist cannot save a baseline draft', (await daniel.put(`${V}/scope/draft`, draft)).status, 403);
  const incomplete = { ...draft, requirements: [{ title: '', description: '', ownerId: null }], approvedByName: '' };
  const savedDraft = await maya.put(`${V}/scope/draft`, incomplete);
  check('incomplete draft saves and reports completeness problems', savedDraft.status === 200 && Object.keys(savedDraft.body.completeness).length >= 4, savedDraft.text);
  const recBad = await maya.post(`${V}/scope/record`, incomplete);
  check('incomplete baseline is refused with field errors', recBad.status === 400 && recBad.fields['requirements.0.title'] && recBad.fields.approvedByName, recBad.text);
  const clientOwner = await maya.post(`${V}/scope/record`, { ...draft, requirements: [{ ...draft.requirements[0], ownerId: uid('Priya Nair') }] });
  check('a client cannot own a requirement', clientOwner.status === 400 && clientOwner.fields['requirements.0.ownerId'], clientOwner.text);
  eq('nothing recorded by failed attempts', await count('requirements q JOIN projects p ON p.id = q.project_id WHERE p.code = $1', [code]), 0);
  eq('baseline recorded', (await maya.post(`${V}/scope/record`, draft)).status, 201);
  const reqs = (await priya.get(`${V}/requirements`)).body.requirements;
  eq('requirements visible to the client with first approved versions', reqs.map((r) => `${r.key} ${r.version} ${r.title}`), ['REQ-001 v1.0 Customer onboarding form', 'REQ-002 v1.0 Invoice export', 'REQ-003 v1.0 Usage dashboard']);
  const scope = (await maya.get(`${V}/scope`)).body;
  check('scope view shows the baseline, deliverables and approval metadata', JSON.stringify(scope).includes('Configured sandbox') && JSON.stringify(scope).includes('Priya Nair, VP Sales Operations') && JSON.stringify(scope).includes('2026-10-05'));
  const lockedDraft = await maya.put(`${V}/scope/draft`, draft);
  check('recorded baseline cannot be edited: draft save refused', lockedDraft.status === 409 && lockedDraft.code === 'baseline_locked', lockedDraft.text);
  const lockedRec = await maya.post(`${V}/scope/record`, { ...draft, requirements: [...draft.requirements, { title: 'Sneaked in', description: 'x', ownerId: uid('Sam Rivera') }] });
  check('recorded baseline cannot be re-recorded', lockedRec.status === 409 && lockedRec.code === 'baseline_locked', lockedRec.text);
  eq('still exactly three requirements', (await maya.get(`${V}/requirements`)).body.requirements.length, 3);
  let dbBlocked = false;
  try { await sql(`UPDATE requirement_versions SET description = 'tampered'`); } catch { dbBlocked = true; }
  check('approved versions are immutable at the database level', dbBlocked);
  try { await sql(`DELETE FROM requirement_versions`); dbBlocked = false; } catch { dbBlocked = true; }
  check('approved versions cannot be deleted at the database level', dbBlocked);

  const L = (await maya.get(`${V}/lookups`)).body;
  const rid = (key) => L.requirements.find((r) => r.key === key).id;
  const did = (key) => L.deliverables.find((d) => d.key === key).id;
  /** Everything that constitutes approved scope for the verification project. */
  const snapshot = async () =>
    JSON.stringify(await sql(
      `SELECT 'R' || q.seq AS k, q.status AS s, q.current_version_id::text AS v FROM requirements q JOIN projects p ON p.id = q.project_id WHERE p.code = $1
       UNION ALL SELECT 'D' || d.seq, d.status, d.due_date::text || d.name FROM deliverables d JOIN projects p ON p.id = d.project_id WHERE p.code = $1
       UNION ALL SELECT 'versions', '', COUNT(*)::text FROM requirement_versions v JOIN requirements q ON q.id = v.requirement_id JOIN projects p ON p.id = q.project_id WHERE p.code = $1
       UNION ALL SELECT 'changes', '', COUNT(*)::text FROM scope_changes c JOIN projects p ON p.id = c.project_id WHERE p.code = $1 ORDER BY 1`, [code]));
  const versionOf = async (key) => (await maya.get(`${V}/requirements/${key}`)).body.current;
  const base0 = await snapshot();

  // tasks used by UC4 "affected work" and UC9
  eq('specialist cannot create tasks', (await daniel.post(`${V}/tasks`, { title: 'x' })).status, 403);
  eq('manager creates T-001', (await maya.post(`${V}/tasks`, { title: 'Build onboarding form', requirementId: rid('REQ-001'), deliverableId: did('D-01'), assigneeId: uid('Daniel Ortiz'), dueDate: '2026-10-30' })).body.key, 'T-001');
  eq('manager creates T-002', (await maya.post(`${V}/tasks`, { title: 'Configure invoice export', requirementId: rid('REQ-002'), assigneeId: uid('Sam Rivera'), dueDate: '2026-11-03' })).body.key, 'T-002');
  eq('task with a client assignee is refused', (await maya.post(`${V}/tasks`, { title: 'Bad', assigneeId: uid('Priya Nair') })).status, 400);

  /* ===== 2. UC3 + clarification ===== */
  section = '2 UC3 submit, clarification, resume';
  eq('specialist cannot submit a request', (await daniel.post(`${V}/requests`, { requestedChange: 'x', reason: 'y' })).status, 403);
  eq('account manager cannot submit a request', (await tom.post(`${V}/requests`, { requestedChange: 'x', reason: 'y' })).status, 403);
  const emptyReq = await priya.post(`${V}/requests`, { requestedChange: '', reason: '' });
  check('empty request is refused with field errors', emptyReq.status === 400 && emptyReq.fields.requestedChange && emptyReq.fields.reason, emptyReq.text);
  eq('a refused request creates nothing', await count('client_requests r JOIN projects p ON p.id = r.project_id WHERE p.code = $1', [code]), 0);
  const bodyA = { title: 'Add a VAT number to onboarding', requestedChange: 'Add a VAT number field to the onboarding form.', reason: 'Finance needs VAT numbers for EU invoices.', requirementIds: [rid('REQ-001')] };
  const a1 = await priya.post(`${V}/requests`, bodyA);
  check('client submits CR-001 as Pending with server timestamp', a1.status === 201 && a1.body.key === 'CR-001' && a1.body.status === 'pending' && !!a1.body.submittedAt, a1.text);
  const a2 = await priya.post(`${V}/requests`, bodyA);
  check('an identical resubmission returns the same request', a2.body.key === 'CR-001' && a2.body.duplicate === true, a2.text);
  const [c1, c2] = await Promise.all([laura.post(`${V}/requests`, { requestedChange: 'Export invoices hourly.', reason: 'Finance closes books daily.', requirementIds: [rid('REQ-002')] }), laura.post(`${V}/requests`, { requestedChange: 'Export invoices hourly.', reason: 'Finance closes books daily.', requirementIds: [rid('REQ-002')] })]);
  check('two simultaneous identical submissions create one request', c1.body.key === c2.body.key && c1.body.key === 'CR-002', `${c1.text} ${c2.text}`);
  eq('exactly two requests stored', await count('client_requests r JOIN projects p ON p.id = r.project_id WHERE p.code = $1', [code]), 2);
  eq('submission did not change approved scope', await snapshot(), base0);
  const dA = (await priya.get(`${V}/requests/CR-001`)).body;
  check('request detail keeps the submitter and links', dA.submittedBy.name === 'Priya Nair' && dA.linkedRequirements[0].key === 'REQ-001' && dA.linkedRequirements[0].currentVersion === 'v1.0');
  eq('client cannot record a decision', (await priya.post(`${V}/requests/CR-001/decision`, { outcome: 'clarify', reason: 'x' })).status, 403);
  eq('specialist cannot record a decision', (await daniel.post(`${V}/requests/CR-001/decision`, { outcome: 'clarify', reason: 'x' })).status, 403);
  eq('clarification needs a reason', (await maya.post(`${V}/requests/CR-001/decision`, { outcome: 'clarify', reason: '' })).status, 400);
  eq('manager requests clarification before any assessment', (await maya.post(`${V}/requests/CR-001/decision`, { outcome: 'clarify', reason: 'Is the VAT number required or optional?' })).status, 201);
  const dA2 = (await priya.get(`${V}/requests/CR-001`)).body;
  check('client sees Clarification Requested with the question and next action', dA2.status === 'clarification_requested' && dA2.messages.some((m) => m.kind === 'question' && m.body.includes('required or optional')) && /Priya|client/i.test(JSON.stringify(dA2.nextAction)));
  eq('account manager cannot post in the clarification thread', (await tom.post(`${V}/requests/CR-001/messages`, { body: 'x' })).status, 403);
  eq('client answers', (await priya.post(`${V}/requests/CR-001/messages`, { body: 'Optional, but validated when present.' })).status, 201);
  const dA3 = (await maya.get(`${V}/requests/CR-001`)).body;
  check('the answer returns the request to Pending and both messages are kept', dA3.status === 'pending' && dA3.messages.length === 2 && dA3.messages[1].authorName === 'Priya Nair');
  eq('clarification did not change approved scope', await snapshot(), base0);

  /* ===== 3. UC4: specialist input and assessment ===== */
  section = '3 UC4 specialist input and assessment';
  eq('client cannot add specialist input', (await priya.post(`${V}/requests/CR-001/specialist-input`, { body: 'x' })).status, 403);
  eq('specialist adds internal input', (await daniel.post(`${V}/requests/CR-001/specialist-input`, { body: 'INTERNAL-SPECIALIST-NOTE: one extra field and a validation rule, 5 hours.' })).status, 201);
  eq('specialist cannot save the binding assessment', (await daniel.post(`${V}/requests/CR-001/assessment`, { expectedRevision: 0, scopeImpact: 'x', timelineImpact: 'y' })).status, 403);
  const noFields = await maya.post(`${V}/requests/CR-001/assessment`, { expectedRevision: 0, scopeImpact: '', timelineImpact: '' });
  check('assessment requires scope and timeline impact', noFields.status === 400 && noFields.fields.scopeImpact && noFields.fields.timelineImpact, noFields.text);
  eq('negative effort is refused', (await maya.post(`${V}/requests/CR-001/assessment`, { expectedRevision: 0, scopeImpact: 'x', timelineImpact: 'y', effortHours: -1 })).status, 400);
  const NEW_REQ1 = 'A single onboarding form captures company, billing contact, plan and an optional VAT number that is validated when present.';
  const assessA = {
    expectedRevision: 0, scopeImpact: 'Adds one optional field with validation to REQ-001.', timelineImpact: 'Sandbox moves two days.', timelineBasis: 'estimate', effortHours: 5,
    estimateBasis: 'Specialist estimate.', dependencies: 'None.', openRisks: 'None.', internalNotes: 'INTERNAL-MANAGER-NOTE: keep a one-day buffer.',
    items: [
      { kind: 'modify_requirement', requirementId: rid('REQ-001'), proposedTitle: 'Customer onboarding form', proposedDescription: NEW_REQ1, changeSummary: 'Added optional VAT number' },
      { kind: 'change_deliverable_date', deliverableId: did('D-01'), proposedDueDate: '2026-11-10', changeSummary: 'Sandbox moves from Nov 6 to Nov 10' },
      { kind: 'add_deliverable', proposedName: 'VAT validation test report', proposedOwnerId: uid('Daniel Ortiz'), proposedDueDate: '2026-11-12', changeSummary: 'New test report' },
    ],
    affected: { taskIds: [(await maya.get(`${V}/tasks`)).body.tasks.find((t) => t.key === 'T-001').id], deliverableIds: [did('D-01')], stakeholderIds: [uid('Daniel Ortiz'), uid('Priya Nair')] },
  };
  const crossProject = await maya.post(`${V}/requests/CR-001/assessment`, { ...assessA, items: [{ ...assessA.items[0], requirementId: (await sql(`SELECT q.id FROM requirements q JOIN projects p ON p.id = q.project_id WHERE p.code = 'PRJ-001' LIMIT 1`))[0].id }] });
  check('a requirement id from another project is refused', crossProject.status === 400 || crossProject.status === 404, crossProject.text);
  const savedA = await maya.post(`${V}/requests/CR-001/assessment`, assessA);
  check('manager saves assessment revision 1', savedA.status === 201 && savedA.body.revision === 1, savedA.text);
  eq('saving the assessment did not change approved scope', await snapshot(), base0);
  eq('zero effort is stored as 0, distinct from unknown', (await (async () => { await maya.post(`${V}/requests/CR-002/assessment`, { expectedRevision: 0, scopeImpact: 'Changes export frequency in REQ-002.', timelineImpact: 'None.', timelineBasis: 'none', effortHours: 0, items: [{ kind: 'modify_requirement', requirementId: rid('REQ-002'), proposedTitle: 'Invoice export', proposedDescription: 'Invoices export to CSV every hour.', changeSummary: 'Hourly export' }] }); return (await maya.get(`${V}/requests/CR-002`)).body.assessment.effortHours; })()), 0);
  const mgrView = (await maya.get(`${V}/requests/CR-001`)).body;
  check('manager sees assessment with items, affected records, input and notes after reload', mgrView.assessment.effortHours === 5 && mgrView.assessment.items.length === 3 && mgrView.assessment.affected.length === 4 && mgrView.specialistInputs.length === 1 && mgrView.assessment.internalNotes.includes('INTERNAL-MANAGER-NOTE'));
  check('related requirement shows its current approved version', mgrView.assessment.items[0].baseVersion === 'v1.0' && mgrView.assessment.items[0].proposedVersion === 'v1.1');
  const INTERNAL = /INTERNAL-SPECIALIST-NOTE|INTERNAL-MANAGER-NOTE/;
  const clientView = await priya.get(`${V}/requests/CR-001`);
  check('client response excludes specialist input and internal notes', !INTERNAL.test(clientView.text) && !('internalNotes' in (clientView.body.assessment ?? {})) && (clientView.body.specialistInputs ?? []).length === 0, 'internal text present');
  check('client response excludes affected tasks but keeps client-safe impact', !clientView.text.includes('Build onboarding form') && clientView.body.assessment.scopeImpact.includes('optional field'));
  check('specialist and account manager can read internal notes', INTERNAL.test((await daniel.get(`${V}/requests/CR-001`)).text) && INTERNAL.test((await tom.get(`${V}/requests/CR-001`)).text));
  eq('client cannot list tasks', (await priya.get(`${V}/tasks`)).status, 403);
  eq('client cannot list risks', (await priya.get(`${V}/risks`)).status, 403);
  for (const p of ['/dashboard', '/activity', '/requests', '/requirements/REQ-001', '/lookups', '/report?from=2026-01-01&to=2026-12-31']) {
    const r = await priya.get(`${V}${p}`);
    check(`client ${p.split('?')[0]} contains no internal content`, r.status === 200 && !INTERNAL.test(r.text) && !r.text.includes('Build onboarding form'), r.status);
  }
  const staleSave = await maya.post(`${V}/requests/CR-001/assessment`, { ...assessA, expectedRevision: 0 });
  check('a stale assessment save is refused', staleSave.status === 409 && staleSave.code === 'stale_edit', staleSave.text);

  /* ===== 4. UC5 + UC6: two approvers, apply once ===== */
  section = '4 UC5/UC6 two approvers, applied once';
  const noReason = await maya.post(`${V}/requests/CR-001/decision`, { outcome: 'accept', reason: '', approverIds: [uid('Priya Nair')], assessmentRevision: 1 });
  check('a decision needs a reason', noReason.status === 400 && noReason.fields.reason, noReason.text);
  const badApprover = await maya.post(`${V}/requests/CR-001/decision`, { outcome: 'accept', reason: 'ok', approverIds: [uid('Daniel Ortiz')], assessmentRevision: 1 });
  eq('approvers must be client members', badApprover.status, 400);
  const nonMemberApprover = await maya.post(`${V}/requests/CR-001/decision`, { outcome: 'accept', reason: 'ok', approverIds: [(await sql(`SELECT id FROM users WHERE email = $1`, [EMAIL.marcus]))[0].id], assessmentRevision: 1 });
  eq('a client who is not on the project cannot be an approver', nonMemberApprover.status, 400);
  const wrongRev = await maya.post(`${V}/requests/CR-001/decision`, { outcome: 'accept', reason: 'ok', approverIds: [uid('Priya Nair')], assessmentRevision: 0 });
  check('deciding on an unreviewed assessment revision is refused', wrongRev.status === 409 && wrongRev.code === 'stale_edit', wrongRev.text);
  const accA = await maya.post(`${V}/requests/CR-001/decision`, { outcome: 'accept', reason: 'Small change that Finance needs before go-live.', approverIds: [uid('Priya Nair'), uid('Laura Kim')], assessmentRevision: 1 });
  check('manager accepts with two designated approvers: Awaiting Client Approval', accA.status === 201 && accA.body.status === 'awaiting_client_approval', accA.text);
  eq('manager acceptance leaves approved scope unchanged', await snapshot(), base0);
  eq('requirement still shows v1.0 as current with v1.1 proposed', await (async () => { const d = (await daniel.get(`${V}/requirements/REQ-001`)).body; return `${d.current.version}/${d.proposals[0]?.proposedVersion}/${d.proposals[0]?.requestStatus}`; })(), 'v1.0/v1.1/awaiting_client_approval');
  eq('requirements list overlays Change Pending without revoking the approved version', (await daniel.get(`${V}/requirements`)).body.requirements.find((r) => r.key === 'REQ-001').displayStatus + ' ' + (await daniel.get(`${V}/requirements`)).body.requirements.find((r) => r.key === 'REQ-001').version, 'change_pending v1.0');
  eq('dashboard counts no approved change yet', (await maya.get(`${V}/dashboard`)).body.metrics.approvedChanges, 0);
  check('a second decision while awaiting is refused', (await maya.post(`${V}/requests/CR-001/decision`, { outcome: 'reject', reason: 'x', assessmentRevision: 1 })).status === 409);
  eq('an approver awaiting response cannot be removed from the team', (await maya.del(`${V}/members/${uid('Priya Nair')}`)).status, 409);
  const cyc = (await priya.get(`${V}/requests/CR-001`)).body.openCycle;
  check('client sees the exact proposal and both required approvers', cyc.approvals.length === 2 && (await priya.get(`${V}/requests/CR-001`)).body.proposal.items[0].proposedDescription === NEW_REQ1 && (await priya.get(`${V}/requests/CR-001`)).body.viewer.canRespond === true);
  eq('approvals list shows it awaiting the approver', (await priya.get(`${V}/approvals`)).body.approvals.map((x) => `${x.key}:${x.received}/${x.required}:${x.awaitingMe}`), ['CR-001:0/2:true']);
  eq('manager cannot respond as an approver', (await maya.post(`${V}/requests/CR-001/approval`, { decisionId: cyc.id, response: 'approved' })).status, 403);
  eq('specialist cannot respond', (await daniel.post(`${V}/requests/CR-001/approval`, { decisionId: cyc.id, response: 'approved' })).status, 403);
  eq('add an unlisted client to the team', (await maya.post(`${V}/members`, { userId: (await sql(`SELECT id FROM users WHERE email = $1`, [EMAIL.marcus]))[0].id, role: 'client' })).status, 201);
  eq('an unlisted client cannot respond', (await marcus.post(`${V}/requests/CR-001/approval`, { decisionId: cyc.id, response: 'approved' })).status, 403);
  const ap1 = await priya.post(`${V}/requests/CR-001/approval`, { decisionId: cyc.id, response: 'approved', comment: 'Fine for Sales Ops.' });
  check('first approval recorded, not applied', ap1.status === 200 && ap1.body.applied === false && ap1.body.received === 1, ap1.text);
  eq('1 of 2 approvals leaves approved scope unchanged', await snapshot(), base0);
  eq('request still Awaiting Client Approval', (await laura.get(`${V}/requests/CR-001`)).body.status, 'awaiting_client_approval');
  const ap1b = await priya.post(`${V}/requests/CR-001/approval`, { decisionId: cyc.id, response: 'approved' });
  check('repeating the same approval is a no-op', ap1b.status === 200 && ap1b.body.alreadyRecorded === true && (await snapshot()) === base0, ap1b.text);
  eq('changing an answer after approving is refused', (await priya.post(`${V}/requests/CR-001/approval`, { decisionId: cyc.id, response: 'declined', comment: 'changed my mind' })).status, 409);
  const ap2 = await laura.post(`${V}/requests/CR-001/approval`, { decisionId: cyc.id, response: 'approved', comment: 'Approved for IT.' });
  check('final approval applies the change', ap2.status === 200 && ap2.body.applied === true && ap2.body.status === 'approved', ap2.text);
  const cur = await versionOf('REQ-001');
  check('REQ-001 is now v1.1 with exactly the approved text', cur.version === 'v1.1' && cur.description === NEW_REQ1 && cur.requestKey === 'CR-001', JSON.stringify(cur));
  const hist = (await sam.get(`${V}/requirements/REQ-001`)).body;
  eq('history keeps v1.0 as superseded and v1.1 as current', hist.versions.map((v) => `${v.version}:${v.state}`), ['v1.1:current', 'v1.0:superseded']);
  eq('exactly one scope change and one new version', [await count('scope_changes c JOIN projects p ON p.id = c.project_id WHERE p.code = $1', [code]), await count('requirement_versions v JOIN requirements q ON q.id = v.requirement_id JOIN projects p ON p.id = q.project_id WHERE p.code = $1', [code])], [1, 4]);
  const scopeAfter = (await maya.get(`${V}/scope`)).text;
  check('deliverable date moved and new deliverable added', scopeAfter.includes('2026-11-10') && scopeAfter.includes('VAT validation test report'));
  const ap2b = await laura.post(`${V}/requests/CR-001/approval`, { decisionId: cyc.id, response: 'approved' });
  check('retrying the final approval does not apply twice', ap2b.body.alreadyRecorded === true && (await count('scope_changes c JOIN projects p ON p.id = c.project_id WHERE p.code = $1', [code])) === 1, ap2b.text);
  const applied = await snapshot();
  const t1 = (await daniel.get(`${V}/tasks`)).body.tasks.find((t) => t.key === 'T-001');
  check('affected task shows the approved change and the new requirement version', t1.affectedBy.length === 1 && t1.affectedBy[0].scopeChangeKey === 'SC-001' && t1.affectedBy[0].state === 'applied' && t1.requirementVersion === 'v1.1' && t1.requirementChangedSinceUpdate === true, JSON.stringify(t1));
  const dash = (await maya.get(`${V}/dashboard`)).body;
  check('dashboard shows one approved change and it leaves the open list', dash.metrics.approvedChanges === 1 && dash.approvedChanges[0].requestKey === 'CR-001' && !dash.pendingRequests.some((r) => r.key === 'CR-001'), JSON.stringify(dash.metrics));
  const detA = (await priya.get(`${V}/requests/CR-001`)).body;
  check('request shows Approved with its scope change and both approvals', detA.status === 'approved' && detA.scopeChange.key === 'SC-001' && detA.decisions[detA.decisions.length - 1].approvals.every((x) => x.response === 'approved'));
  const actRes = await maya.get(`${V}/activity`);
  const actNow = actRes.body.events, actText = actRes.text;
  check('activity records acceptance, both approvals and the scope change', ['decision.accept', 'approval.approved', 'scope.changed'].every((act) => actNow.some((e) => e.action === act)) && actText.includes('SC-001 applied CR-001 to approved scope: REQ-001 v1.0 → v1.1'));
  eq('a decision on an applied request is refused', (await maya.post(`${V}/requests/CR-001/decision`, { outcome: 'reject', reason: 'x', assessmentRevision: 1 })).status, 409);

  /* ===== 6a. concurrent final approvals ===== */
  section = '6 duplicates, retries, revisions, stale, concurrency';
  eq('CR-002 accepted with two approvers', (await maya.post(`${V}/requests/CR-002/decision`, { outcome: 'accept', reason: 'Finance needs it.', approverIds: [uid('Priya Nair'), uid('Laura Kim')], assessmentRevision: 1 })).status, 201);
  const cyc2 = (await priya.get(`${V}/requests/CR-002`)).body.openCycle;
  const both = await Promise.all([priya.post(`${V}/requests/CR-002/approval`, { decisionId: cyc2.id, response: 'approved' }), laura.post(`${V}/requests/CR-002/approval`, { decisionId: cyc2.id, response: 'approved' }), laura.post(`${V}/requests/CR-002/approval`, { decisionId: cyc2.id, response: 'approved' }), priya.post(`${V}/requests/CR-002/approval`, { decisionId: cyc2.id, response: 'approved' })]);
  check('simultaneous final approvals all succeed', both.every((r) => r.status === 200), both.map((r) => r.status));
  eq('...and create exactly one change and one version for CR-002', [await count(`scope_changes c JOIN client_requests r ON r.id = c.request_id JOIN projects p ON p.id = r.project_id WHERE p.code = $1 AND r.seq = 2`, [code]), (await sam.get(`${V}/requirements/REQ-002`)).body.versions.length], [1, 2]);
  eq('REQ-002 is v1.1', (await versionOf('REQ-002')).version, 'v1.1');

  /* ===== 5. rejection and decline ===== */
  section = '5 rejection and client decline';
  const submit = async (who, change, reason, extra = {}) => (await who.post(`${V}/requests`, { requestedChange: change, reason, ...extra })).body.key;
  const assess = async (key, expectedRevision, items, extra = {}) => maya.post(`${V}/requests/${key}/assessment`, { expectedRevision, scopeImpact: 'Scope impact for ' + key, timelineImpact: 'No milestone change.', timelineBasis: 'none', effortHours: 3, items, ...extra });
  const mod3 = (text) => [{ kind: 'modify_requirement', requirementId: rid('REQ-003'), proposedTitle: 'Usage dashboard', proposedDescription: text, changeSummary: 'Dashboard change' }];
  const s5 = await snapshot();
  const kC = await submit(priya, 'Show daily active users on the dashboard.', 'Marketing wants daily numbers.', { requirementIds: [rid('REQ-003')] });
  const rejNoAssess = await maya.post(`${V}/requests/${kC}/decision`, { outcome: 'reject', reason: 'No.', assessmentRevision: null });
  check('rejecting without an assessment is refused', rejNoAssess.status === 409 && rejNoAssess.code === 'assessment_required', rejNoAssess.text);
  await assess(kC, 0, mod3('A dashboard shows daily and monthly active users by plan.'));
  eq('manager rejects with a reason', (await maya.post(`${V}/requests/${kC}/decision`, { outcome: 'reject', reason: 'Daily numbers need a data pipeline that is out of budget.', assessmentRevision: 1 })).status, 201);
  const dC = (await priya.get(`${V}/requests/${kC}`)).body;
  check('rejected request keeps the reason, the assessment and the decision', dC.status === 'rejected' && dC.statusReason.includes('out of budget') && dC.decisions[0].outcome === 'reject' && dC.decisions[0].reason.includes('out of budget') && !!dC.assessment);
  eq('manager rejection leaves approved scope unchanged', await snapshot(), s5);
  eq('a rejected request is terminal', (await maya.post(`${V}/requests/${kC}/decision`, { outcome: 'accept', reason: 'x', approverIds: [], assessmentRevision: 1 })).status, 409);
  eq('assessing a closed request is refused', (await assess(kC, 1, mod3('x'))).status, 409);
  const kD = await submit(laura, 'Add a plan filter to the dashboard.', 'Managers compare plans.', { requirementIds: [rid('REQ-003')] });
  await assess(kD, 0, mod3('A dashboard shows monthly active users by plan, with a plan filter.'));
  await maya.post(`${V}/requests/${kD}/decision`, { outcome: 'accept', reason: 'Useful and small.', approverIds: [uid('Priya Nair'), uid('Laura Kim')], assessmentRevision: 1 });
  const cycD = (await priya.get(`${V}/requests/${kD}`)).body.openCycle;
  const declNoComment = await priya.post(`${V}/requests/${kD}/approval`, { decisionId: cycD.id, response: 'declined' });
  check('declining requires a comment', declNoComment.status === 400 && declNoComment.fields.comment, declNoComment.text);
  const decl = await priya.post(`${V}/requests/${kD}/approval`, { decisionId: cycD.id, response: 'declined', comment: 'Sales Ops does not want another filter.' });
  check('a required client declines: request is Rejected, nothing applied', decl.status === 200 && decl.body.applied === false && decl.body.status === 'rejected', decl.text);
  eq('client decline leaves approved scope unchanged', await snapshot(), s5);
  const dD = (await maya.get(`${V}/requests/${kD}`)).body;
  check('decline keeps the manager acceptance, the decline comment and the cause', dD.statusReason.includes('Declined by client approver Priya Nair') && dD.statusReason.includes('another filter') && dD.decisions[0].outcome === 'accept' && dD.decisions[0].cycleStatus === 'declined' && dD.decisions[0].approvals.some((x) => x.response === 'declined' && x.comment.includes('another filter')));
  eq('the other approver can no longer approve', (await laura.post(`${V}/requests/${kD}/approval`, { decisionId: cycD.id, response: 'approved' })).status, 409);
  eq('...and scope is still unchanged', await snapshot(), s5);

  /* ===== 6b. material revision, stale base ===== */
  section = '6 duplicates, retries, revisions, stale, concurrency';
  const kE = await submit(priya, 'Break dashboard users down by region.', 'Regional leads need it.', { requirementIds: [rid('REQ-003')] });
  await assess(kE, 0, mod3('A dashboard shows monthly active users by plan and region.'));
  await maya.post(`${V}/requests/${kE}/decision`, { outcome: 'accept', reason: 'Agreed.', approverIds: [uid('Priya Nair')], assessmentRevision: 1 });
  const cycE1 = (await priya.get(`${V}/requests/${kE}`)).body.openCycle;
  const revised = await assess(kE, 1, mod3('A dashboard shows monthly active users by plan, region and country.'));
  check('revising the proposal while awaiting approval cancels the cycle', revised.status === 201 && revised.body.revision === 2 && revised.body.invalidatedCycle === true, revised.text);
  const dE = (await priya.get(`${V}/requests/${kE}`)).body;
  check('request returns to Pending and the old approval is void', dE.status === 'pending' && dE.decisions[0].cycleStatus === 'invalidated' && dE.decisions[0].approvals[0].response === 'void');
  eq('approving the superseded proposal is refused', (await priya.post(`${V}/requests/${kE}/approval`, { decisionId: cycE1.id, response: 'approved' })).status, 409);
  eq('scope unchanged by the revision', await snapshot(), s5);
  eq('both assessment revisions are retained', (await maya.get(`${V}/requests/${kE}`)).body.assessmentHistory.length, 2);
  await maya.post(`${V}/requests/${kE}/decision`, { outcome: 'accept', reason: 'Agreed with country.', approverIds: [uid('Priya Nair')], assessmentRevision: 2 });
  const cycE2 = (await priya.get(`${V}/requests/${kE}`)).body.openCycle;
  const kF = await submit(laura, 'Show weekly active users.', 'Weekly reviews.', { requirementIds: [rid('REQ-003')] });
  await assess(kF, 0, mod3('A dashboard shows weekly and monthly active users by plan.'));
  const accF = await maya.post(`${V}/requests/${kF}/decision`, { outcome: 'accept', reason: 'Internal agreement already covers this.', approverIds: [], assessmentRevision: 1 });
  check('acceptance with no required approvers applies immediately, once', accF.status === 201 && accF.body.applied === true && (await versionOf('REQ-003')).version === 'v1.1', accF.text);
  const dE2 = (await maya.get(`${V}/requests/${kE}`)).body;
  check('the other open proposal built on the superseded version is marked stale', dE2.status === 'pending' && dE2.decisions[dE2.decisions.length - 1].cycleStatus === 'stale' && /Superseded by SC-/.test(JSON.stringify(dE2)), dE2.status);
  eq('approving the stale proposal is refused', (await priya.post(`${V}/requests/${kE}/approval`, { decisionId: cycE2.id, response: 'approved' })).status, 409);
  const reaccept = await maya.post(`${V}/requests/${kE}/decision`, { outcome: 'accept', reason: 'Again.', approverIds: [], assessmentRevision: 2 });
  check('re-accepting without reassessment is refused as a stale proposal', reaccept.status === 409 && reaccept.code === 'stale_proposal', reaccept.text);
  check('newer approved scope was not overwritten', (await versionOf('REQ-003')).description === 'A dashboard shows weekly and monthly active users by plan.');
  check('the request page flags the stale item', (await maya.get(`${V}/requests/${kE}`)).body.assessment.items[0].stale === true);
  await assess(kE, 2, mod3('A dashboard shows weekly and monthly active users by plan, region and country.'));
  const accE3 = await maya.post(`${V}/requests/${kE}/decision`, { outcome: 'accept', reason: 'Reassessed on v1.1.', approverIds: [uid('Priya Nair')], assessmentRevision: 3 });
  const cycE3 = (await priya.get(`${V}/requests/${kE}`)).body.openCycle;
  const apE = await priya.post(`${V}/requests/${kE}/approval`, { decisionId: cycE3.id, response: 'approved' });
  check('after reassessment and a new approval it applies as v1.2', accE3.status === 201 && apE.body.applied === true && (await versionOf('REQ-003')).version === 'v1.2', apE.text);
  eq('REQ-003 history is complete and ordered', (await sam.get(`${V}/requirements/REQ-003`)).body.versions.map((v) => `${v.version}:${v.state}:${v.requestKey ?? 'baseline'}`), [`v1.2:current:${kE}`, `v1.1:superseded:${kF}`, 'v1.0:superseded:baseline']);
  // stale deliverable date at apply time
  const kH = await submit(priya, 'Move the training session a week later.', 'Trainer availability.');
  await assess(kH, 0, [{ kind: 'change_deliverable_date', deliverableId: did('D-02'), proposedDueDate: '2026-12-11', changeSummary: 'Training moves a week' }]);
  await maya.post(`${V}/requests/${kH}/decision`, { outcome: 'accept', reason: 'Ok.', approverIds: [uid('Laura Kim')], assessmentRevision: 1 });
  const cycH = (await laura.get(`${V}/requests/${kH}`)).body.openCycle;
  const kI = await submit(priya, 'Move the training session two days earlier.', 'Room booking.');
  await assess(kI, 0, [{ kind: 'change_deliverable_date', deliverableId: did('D-02'), proposedDueDate: '2026-12-02', changeSummary: 'Training moves two days earlier' }]);
  await maya.post(`${V}/requests/${kI}/decision`, { outcome: 'accept', reason: 'Ok.', approverIds: [], assessmentRevision: 1 });
  const apH = await laura.post(`${V}/requests/${kH}/approval`, { decisionId: cycH.id, response: 'approved' });
  check('a final approval on a stale deliverable date applies nothing', apH.status === 200 && apH.body.applied === false && apH.body.stale === true && (await maya.get(`${V}/scope`)).text.includes('2026-12-02') && !(await maya.get(`${V}/scope`)).text.includes('2026-12-11'), apH.text);
  eq('...and that request returns to Pending for reassessment', (await maya.get(`${V}/requests/${kH}`)).body.status, 'pending');

  /* ===== 7. add / modify / retire, new scope with no link ===== */
  section = '7 add, modify, retire through approved changes';
  const kG = await submit(priya, 'Add an audit log and drop the invoice export.', 'Compliance asks for an audit log; exports move to the finance system.', { isNewScope: true });
  check('a new-scope request works with no existing requirement link', (await maya.get(`${V}/requests/${kG}`)).body.isNewScope === true && (await maya.get(`${V}/requests/${kG}`)).body.linkedRequirements.length === 0);
  const addNoOwner = await assess(kG, 0, [{ kind: 'add_requirement', proposedTitle: 'Audit log', proposedDescription: 'x', changeSummary: 'New' }]);
  check('a new requirement needs an owner', addNoOwner.status === 400, addNoOwner.text);
  const gItems = [
    { kind: 'add_requirement', proposedTitle: 'Audit log', proposedDescription: 'Every change to a customer record is written to an audit log kept for 12 months.', proposedOwnerId: uid('Sam Rivera'), changeSummary: 'New audit log requirement' },
    { kind: 'retire_requirement', requirementId: rid('REQ-002'), changeSummary: 'Export moves to the finance system' },
  ];
  eq('assessment with add and retire saved', (await assess(kG, 0, gItems)).status, 201);
  const beforeG = await snapshot();
  await maya.post(`${V}/requests/${kG}/decision`, { outcome: 'accept', reason: 'Compliance requirement.', approverIds: [uid('Laura Kim')], assessmentRevision: 1 });
  eq('accepted add/retire leaves scope unchanged until approval', await snapshot(), beforeG);
  eq('no REQ-004 exists yet', (await maya.get(`${V}/requirements/REQ-004`)).status, 404);
  const cycG = (await laura.get(`${V}/requests/${kG}`)).body.openCycle;
  eq('approval applies add and retire', (await laura.post(`${V}/requests/${kG}/approval`, { decisionId: cycG.id, response: 'approved' })).body.applied, true);
  const r4 = (await daniel.get(`${V}/requirements/REQ-004`)).body;
  check('REQ-004 exists at v1.0, owned and sourced from the request', r4.current.version === 'v1.0' && r4.current.title === 'Audit log' && r4.current.ownerName === 'Sam Rivera' && r4.current.requestKey === kG, JSON.stringify(r4.current));
  const r2 = (await daniel.get(`${V}/requirements/REQ-002`)).body;
  check('REQ-002 is retired, not deleted, with full history', r2.status === 'retired' && r2.versions.length === 3 && r2.versions[0].retired === true && r2.versions[2].version === 'v1.0', JSON.stringify(r2.versions.map((v) => v.version)));
  eq('requirements list shows the retired and the new requirement', (await priya.get(`${V}/requirements`)).body.requirements.map((r) => `${r.key}:${r.displayStatus}`), ['REQ-001:approved', 'REQ-002:retired', 'REQ-003:approved', 'REQ-004:approved']);
  eq('a retired requirement cannot be modified by a new proposal', (await (async () => { const k = await submit(priya, 'Bring the export back weekly.', 'Second thoughts.'); return (await assess(k, 0, [{ kind: 'modify_requirement', requirementId: rid('REQ-002'), proposedTitle: 'Invoice export', proposedDescription: 'Weekly.', changeSummary: 'x' }])).status; })()), 400);

  /* ===== 8. issues ===== */
  section = '8 UC8 requirement issues';
  eq('client cannot flag an issue', (await priya.post(`${V}/issues`, { requirementId: rid('REQ-001'), description: 'x' })).status, 403);
  eq('account manager cannot flag an issue', (await tom.post(`${V}/issues`, { requirementId: rid('REQ-001'), description: 'x' })).status, 403);
  eq('an issue needs a description', (await daniel.post(`${V}/issues`, { requirementId: rid('REQ-001'), description: '' })).status, 400);
  const iss = await daniel.post(`${V}/issues`, { requirementId: rid('REQ-001'), description: 'The form does not say which VAT formats are valid.' });
  check('specialist flags ISS-001', iss.status === 201 && iss.body.key === 'ISS-001', iss.text);
  eq('requirement shows Issue Open while its approved version stands', (await priya.get(`${V}/requirements`)).body.requirements.find((r) => r.key === 'REQ-001').displayStatus, 'issue_open');
  eq('client answers in the issue thread', (await priya.post(`${V}/issues/ISS-001/messages`, { body: 'EU formats only for now.' })).status, 201);
  eq('account manager cannot post', (await tom.post(`${V}/issues/ISS-001/messages`, { body: 'x' })).status, 403);
  eq('team replies', (await daniel.post(`${V}/issues/ISS-001/messages`, { body: 'Understood, EU formats.' })).status, 201);
  eq('issue moves to In Discussion', (await priya.get(`${V}/issues/ISS-001`)).body.status, 'in_discussion');
  eq('client cannot resolve', (await priya.patch(`${V}/issues/ISS-001`, { status: 'resolved', resolution: 'x' })).status, 403);
  const noRes = await daniel.patch(`${V}/issues/ISS-001`, { status: 'resolved', resolution: '' });
  check('resolving requires resolution text', noRes.status === 400 && noRes.fields.resolution, noRes.text);
  const vBefore = (await versionOf('REQ-001')).version;
  eq('specialist resolves with a resolution', (await daniel.patch(`${V}/issues/ISS-001`, { status: 'resolved', resolution: 'EU VAT formats only. Confirmed by Priya Nair.' })).status, 200);
  const issD = (await priya.get(`${V}/issues/ISS-001`)).body;
  check('resolution, resolver and the whole discussion are retained', issD.status === 'resolved' && issD.resolution.includes('EU VAT formats') && issD.messages.length === 2 && issD.messages[0].authorName === 'Priya Nair' && /Daniel Ortiz/.test(JSON.stringify(issD)), JSON.stringify(issD).slice(0, 200));
  eq('resolving an issue does not edit the approved requirement', (await versionOf('REQ-001')).version, vBefore);
  eq('requirement returns to Approved', (await priya.get(`${V}/requirements`)).body.requirements.find((r) => r.key === 'REQ-001').displayStatus, 'approved');

  /* ===== 9. assigned work ===== */
  section = '9 UC9 assigned work and dashboard metrics';
  const tasks0 = (await daniel.get(`${V}/tasks`)).body.tasks;
  const T1 = tasks0.find((t) => t.key === 'T-001'), T2 = tasks0.find((t) => t.key === 'T-002');
  eq('dashboard starts at 0 of 2 done', (({ total, done, blocked, percent }) => [total, done, blocked, percent])((await maya.get(`${V}/dashboard`)).body.work), [2, 0, 0, 0]);
  const up1 = await daniel.patch(`${V}/tasks/T-001`, { rowVersion: T1.rowVersion, status: 'in_progress', progressNote: 'Form fields built.' });
  check('specialist updates own task', up1.status === 200, up1.text);
  check('a stale task edit is refused', (await daniel.patch(`${V}/tasks/T-001`, { rowVersion: T1.rowVersion, status: 'done' })).code === 'stale_edit');
  const noBlocker = await daniel.patch(`${V}/tasks/T-001`, { rowVersion: up1.body.rowVersion, status: 'blocked' });
  check('Blocked requires a blocker description', noBlocker.status === 400 && noBlocker.fields.blocker, noBlocker.text);
  const up2 = await daniel.patch(`${V}/tasks/T-001`, { rowVersion: up1.body.rowVersion, status: 'blocked', blocker: 'Waiting for the VAT validation service key.' });
  eq('specialist records a blocker', up2.status, 200);
  eq('specialist cannot update a colleague\'s task', (await daniel.patch(`${V}/tasks/T-002`, { rowVersion: T2.rowVersion, status: 'done' })).status, 403);
  eq('specialist cannot reassign or retitle', (await daniel.patch(`${V}/tasks/T-001`, { rowVersion: up2.body.rowVersion, assigneeId: uid('Sam Rivera') })).status, 403);
  eq('client cannot update a task', (await priya.patch(`${V}/tasks/T-001`, { rowVersion: up2.body.rowVersion, status: 'done' })).status, 403);
  eq('account manager can view but not update', [(await tom.get(`${V}/tasks`)).status, (await tom.patch(`${V}/tasks/T-001`, { rowVersion: up2.body.rowVersion, status: 'done' })).status], [200, 403]);
  eq('the other specialist completes their task', (await sam.patch(`${V}/tasks/T-002`, { rowVersion: T2.rowVersion, status: 'done', progressNote: 'Export retired with REQ-002.' })).status, 200);
  const dash9 = (await maya.get(`${V}/dashboard`)).body;
  eq('dashboard work metrics follow the stored tasks', (({ total, done, blocked, inProgress, percent }) => [total, done, blocked, inProgress, percent])(dash9.work), [2, 1, 1, 0, 50]);
  check('dashboard lists the blocked task with its blocker and owner', dash9.blockedTasks.length === 1 && dash9.blockedTasks[0].key === 'T-001' && dash9.blockedTasks[0].blocker.includes('VAT validation') && dash9.blockedTasks[0].assigneeName === 'Daniel Ortiz');
  check('client dashboard has no task or risk detail', (await priya.get(`${V}/dashboard`)).body.blockedTasks == null && (await priya.get(`${V}/dashboard`)).body.risks == null);
  const up3 = await maya.patch(`${V}/tasks/T-001`, { rowVersion: up2.body.rowVersion, assigneeId: uid('Sam Rivera'), status: 'in_progress', blocker: null });
  check('manager reassigns and unblocks; filters reflect it', up3.status === 200 && (await maya.get(`${V}/tasks?assigneeId=${uid('Sam Rivera')}`)).body.tasks.length === 2 && (await maya.get(`${V}/tasks?status=blocked`)).body.tasks.length === 0 && (await daniel.get(`${V}/tasks?mine=true`)).body.tasks.length === 0, up3.text);

  /* ===== 10. risks, tracking, filters, team, activity ===== */
  section = '10 UC10/UC11 risks, tracking, filters, team, activity';
  eq('specialist cannot create a risk', (await daniel.post(`${V}/risks`, { title: 'x', description: 'y', severity: 'low' })).status, 403);
  const rk = await maya.post(`${V}/risks`, { title: 'VAT service key late', description: 'Without the key the VAT check cannot be tested.', severity: 'high', ownerId: uid('Daniel Ortiz'), requirementId: rid('REQ-001') });
  check('manager records RSK-001', rk.status === 201 && rk.body.key === 'RSK-001', rk.text);
  eq('a risk owner must be on the team', (await maya.post(`${V}/risks`, { title: 'x', description: 'y', severity: 'low', ownerId: uid('Priya Nair') })).status, 400);
  check('specialist and account manager see the risk with owner and link', [daniel, tom].length === 2 && (await daniel.get(`${V}/risks`)).body.risks[0].ownerName === 'Daniel Ortiz' && (await tom.get(`${V}/dashboard`)).body.risks[0].requirementKey === 'REQ-001');
  eq('dashboard counts one unresolved risk', (await maya.get(`${V}/dashboard`)).body.metrics.unresolvedRisks, 1);
  eq('manager edits to Mitigating', (await maya.patch(`${V}/risks/RSK-001`, { status: 'mitigating', severity: 'medium' })).status, 200);
  eq('resolving a risk requires a resolution', (await maya.patch(`${V}/risks/RSK-001`, { status: 'resolved' })).status, 400);
  eq('manager resolves the risk', (await maya.patch(`${V}/risks/RSK-001`, { status: 'resolved', resolution: 'Key delivered.' })).status, 200);
  eq('dashboard risk count returns to zero', (await maya.get(`${V}/dashboard`)).body.metrics.unresolvedRisks, 0);
  const all = (await priya.get(`${V}/requests`)).body.requests;
  eq('request list matches stored requests', all.length, await count('client_requests r JOIN projects p ON p.id = r.project_id WHERE p.code = $1', [code]));
  const byStatus = async (s) => (await priya.get(`${V}/requests?status=${s}`)).body.requests.map((r) => r.key).sort();
  eq('status filter: approved', await byStatus('approved'), all.filter((r) => r.status === 'approved').map((r) => r.key).sort());
  eq('status filter: rejected', await byStatus('rejected'), [kC, kD].sort());
  eq('search by text', (await priya.get(`${V}/requests?q=VAT`)).body.requests.map((r) => r.key), ['CR-001']);
  eq('search by request ID', (await priya.get(`${V}/requests?q=${kG}`)).body.requests.map((r) => r.key), [kG]);
  eq('My requests filter', (await laura.get(`${V}/requests?mine=true`)).body.requests.every((r) => r.submittedBy === 'Laura Kim' || r.submitterName === 'Laura Kim'), true);
  eq('submitter filter', (await maya.get(`${V}/requests?submitterId=${uid('Laura Kim')}`)).body.requests.length, (await laura.get(`${V}/requests?mine=true`)).body.requests.length);
  const onBehalf = await maya.post(`${V}/requests`, { requestedChange: 'Rename the onboarding form.', reason: 'Asked on a call.', onBehalfOf: uid('Laura Kim') });
  const dOB = (await maya.get(`${V}/requests/${onBehalf.body.key}`)).body;
  check('manager submission on behalf keeps the manager as the recorded submitter', dOB.submittedBy.name === 'Maya Chen' && dOB.onBehalfOf.name === 'Laura Kim');
  eq('submitting on behalf of a non-client is refused', (await maya.post(`${V}/requests`, { requestedChange: 'x', reason: 'y', onBehalfOf: uid('Daniel Ortiz') })).status, 400);
  // team
  eq('specialist cannot manage members', (await daniel.post(`${V}/members`, { userId: uid('Tom Becker'), role: 'specialist' })).status, 403);
  eq('manager changes a role', (await maya.patch(`${V}/members/${uid('Tom Becker')}`, { role: 'specialist' })).status, 200);
  eq('the changed role takes effect on the server', (await tom.post(`${V}/issues`, { requirementId: rid('REQ-003'), description: 'Which week definition?' })).status, 201);
  eq('a client-organisation person cannot be given a staff role', (await maya.patch(`${V}/members/${uid('Laura Kim')}`, { role: 'specialist' })).status, 400);
  const marcusId = (await sql(`SELECT id FROM users WHERE email = $1`, [EMAIL.marcus]))[0].id;
  eq('manager removes a member', (await maya.del(`${V}/members/${marcusId}`)).status, 200);
  eq('a removed member loses access immediately', (await marcus.get(`${V}/requests`)).status, 404);
  check('the last manager cannot be removed or demoted', [(await maya.del(`${V}/members/${uid('Maya Chen')}`)).status, (await maya.patch(`${V}/members/${uid('Maya Chen')}`, { role: 'specialist' })).status].every((s) => s >= 400));
  eq('manager edits project details', (await maya.patch(V, { phase: 'Build', nextMilestone: 'Sandbox ready', nextMilestoneDate: '2026-11-10' })).status, 200);
  eq('go-live before start is refused', (await maya.patch(V, { startDate: '2026-12-01', goLiveDate: '2026-11-01' })).status, 400);
  eq('client cannot edit project details', (await priya.patch(V, { phase: 'x' })).status, 403);
  // activity
  const actM = (await maya.get(`${V}/activity`)).body.events, actC = (await priya.get(`${V}/activity`)).body.events;
  check('activity log covers baseline, requests, decisions, approvals, scope changes, issues, tasks and risks', ['baseline.recorded', 'request.submitted', 'decision.clarify', 'decision.accept', 'decision.reject', 'approval.approved', 'approval.declined', 'scope.changed', 'proposal.stale'].every((a) => actM.some((e) => e.action === a)) && actM.some((e) => e.entityType === 'issue') && actM.some((e) => e.entityType === 'task') && actM.some((e) => e.entityType === 'risk'), [...new Set(actM.map((e) => e.action))].join(','));
  check('client activity leaves out tasks, risks and specialist input', actC.length > 0 && !actC.some((e) => e.entityType === 'task' || e.entityType === 'risk' || /specialist input/i.test(e.summary)));
  let auditBlocked = false;
  try { await sql(`UPDATE audit_events SET summary = 'x'`); } catch { auditBlocked = true; }
  check('the activity log is append-only at the database level', auditBlocked);

  /* ===== 11. reports ===== */
  section = '11 FR12 report';
  const today = new Date().toISOString().slice(0, 10);
  const rep = (await maya.get(`${V}/report?from=2026-01-01&to=2099-12-31`)).body;
  const dbStatus = await sql(`SELECT r.status, COUNT(*)::int AS n FROM client_requests r JOIN projects p ON p.id = r.project_id WHERE p.code = $1 GROUP BY r.status`, [code]);
  eq('report totals equal stored requests by status', Object.fromEntries(rep.totals.filter((t) => t.count).map((t) => [t.status, t.count]).sort()), Object.fromEntries(dbStatus.map((r) => [r.status, r.n]).sort()));
  eq('group rows reconcile with totals and included record count', [rep.groups.reduce((s, g) => s + g.requests.length, 0), rep.header.includedRecords], [rep.totals.reduce((s, t) => s + t.count, 0), rep.totals.reduce((s, t) => s + t.count, 0)]);
  eq('accepted + not-accepted sections cover every request once', rep.accepted.length + rep.notAccepted.length, rep.header.includedRecords);
  const dbChanges = await sql(`SELECT 'CR-' || lpad(r.seq::text, 3, '0') AS k, 'SC-' || lpad(c.seq::text, 3, '0') AS sc FROM scope_changes c JOIN client_requests r ON r.id = c.request_id JOIN projects p ON p.id = c.project_id WHERE p.code = $1 ORDER BY c.seq`, [code]);
  eq('every applied change in the report matches a stored scope change', rep.accepted.filter((x) => x.scopeChange).map((x) => ({ k: x.key, sc: x.scopeChange.key })).sort((a, b) => a.sc.localeCompare(b.sc)), dbChanges);
  const rA = rep.accepted.find((x) => x.key === 'CR-001');
  check('CR-001 traces request → assessment → decision → approvals → change → version', rA.scopeChange.versions.some((v) => v.requirementKey === 'REQ-001' && v.from === 'v1.0' && v.to === 'v1.1') && rA.approvalStatus === 'Complete: 2 of 2 approved' && rA.approvals.length === 2 && rA.assessment.effortHours === 5, JSON.stringify(rA.scopeChange));
  check('no request without a stored scope change is described as applied', rep.accepted.filter((x) => !x.scopeChange).every((x) => x.status !== 'approved') && rep.notAccepted.every((x) => !x.scopeChange));
  check('not assessed is distinct from zero effort', rep.notAccepted.find((x) => x.key === onBehalf.body.key).assessment === null && rep.accepted.find((x) => x.key === 'CR-002').assessment.effortHours === 0);
  const repC = await priya.get(`${V}/report?from=2026-01-01&to=2099-12-31`);
  check('client report has the same counts and no internal content', repC.status === 200 && repC.body.header.includedRecords === rep.header.includedRecords && !INTERNAL.test(repC.text) && !INTERNAL.test(JSON.stringify(rep)), 'internal content in report');
  eq('invalid period is refused', (await maya.get(`${V}/report?from=2026-12-01&to=2026-01-01`)).status, 400);
  eq('a future as-of date is refused', (await maya.get(`${V}/report?from=2026-01-01&to=2099-12-31&asOf=2099-01-01`)).status, 400);
  eq('a report before any request was submitted is empty, not today\'s state', (await maya.get(`${V}/report?from=2026-01-01&to=2026-09-30&asOf=2026-09-30`)).body.header.includedRecords, 0);
  // historical cutoff on the seeded project (which has history on different days)
  const P1 = '/projects/PRJ-001';
  const sep = (q) => maya.get(`${P1}/report?from=2026-09-01&to=2026-09-30${q}`);
  const histBefore = (await sep('&asOf=2026-09-30')).body;
  const cr5 = (await priya.get(`${P1}/requests/CR-005`)).body;
  await priya.post(`${P1}/requests/CR-005/approval`, { decisionId: cr5.openCycle.id, response: 'approved' });
  const fin = await laura.post(`${P1}/requests/CR-005/approval`, { decisionId: cr5.openCycle.id, response: 'approved' });
  eq('seeded CR-005 applies after both approvals', fin.body.applied, true);
  const histAfter = (await sep('&asOf=2026-09-30')).body, nowRep = (await sep('')).body;
  const st = (r, k) => [...r.accepted, ...r.notAccepted].find((x) => x.key === k);
  check('as of Sep 30 the report still shows CR-005 awaiting with scope unchanged', st(histAfter, 'CR-005').status === 'awaiting_client_approval' && !st(histAfter, 'CR-005').scopeChange && st(histAfter, 'CR-005').relatedRequirements.find((q) => q.key === 'REQ-005').versionAsOf === 'v1.1', JSON.stringify(st(histAfter, 'CR-005')).slice(0, 200));
  eq('the historical report is identical before and after the later approval', JSON.stringify({ ...histAfter, header: { ...histAfter.header, generatedOn: 0 } }), JSON.stringify({ ...histBefore, header: { ...histBefore.header, generatedOn: 0 } }));
  check('the current report shows CR-005 approved with REQ-005 v1.1 to v1.2', st(nowRep, 'CR-005').status === 'approved' && st(nowRep, 'CR-005').scopeChange.versions.some((v) => v.from === 'v1.1' && v.to === 'v1.2') && nowRep.header.historical === false && histAfter.header.historical === true);
  eq('an as-of date before the first decision shows the request as Pending', st((await sep('&asOf=2026-09-28')).body, 'CR-005').status, 'pending');

  /* ===== restart and persistence ===== */
  section = '12 persistence across restart';
  const paths = ['', '/scope', '/requirements', '/requirements/REQ-001', '/requirements/REQ-002', '/requests', '/requests/CR-001', `/requests/${kE}`, `/requests/${kD}`, '/tasks', '/issues', '/issues/ISS-001', '/risks', '/dashboard', '/activity', '/members', '/approvals'];
  const strip = (o) => JSON.stringify(o);
  const beforeRestart = {};
  for (const p of paths) beforeRestart[p] = strip((await maya.get(`${V}${p}`)).body);
  const clientBefore = strip((await priya.get(`${V}/requests/CR-001`)).body);
  await stopServer();
  let down = false;
  try { await fetch(`${BASE}/api/health`); } catch { down = true; }
  check('server is stopped', down);
  await startServer();
  eq('the existing session is still valid after the restart (sessions are stored in the database)', (await maya.get('/auth/me')).status, 200);
  let same = true, diff = '';
  for (const p of paths) if (strip((await maya.get(`${V}${p}`)).body) !== beforeRestart[p]) { same = false; diff += p + ' '; }
  check('every project record is identical after the restart', same, diff);
  eq('client view is identical after the restart', strip((await priya.get(`${V}/requests/CR-001`)).body), clientBefore);
  const fresh = await login('daniel');
  eq('a new sign-in after the restart sees the same approved scope', (await fresh.get(`${V}/requirements`)).body.requirements.map((r) => `${r.key} ${r.version}`), ['REQ-001 v1.1', 'REQ-002 v1.2', 'REQ-003 v1.2', 'REQ-004 v1.0']);
  eq('signing out ends the session on the server', [(await fresh.post('/auth/logout')).status, (await fresh.get(V)).status], [200, 401]);
  eq('requests without the app header are refused (CSRF guard)', (await fetch(`${BASE}/api${V}/requests`, { method: 'POST', headers: { cookie: maya.cookie(), 'content-type': 'application/json' }, body: '{}' })).status, 403);
  eq('unauthenticated access is refused', (await fetch(`${BASE}/api${V}`)).status, 401);

  /* ===== database reconnection ===== */
  section = '13 database reconnection';
  // Drop every connection the application holds, as a database restart or network blip would.
  await sql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()`);
  await new Promise((r) => setTimeout(r, 300));
  const after1 = await maya.get(`${V}/requirements`);
  const after2 = await maya.get(`${V}/requirements`);
  check('the application reconnects after its database connections are dropped', after2.status === 200 && after2.body.requirements.length === 4, `${after1.status} then ${after2.status}`);
  eq('the first request after the drop also succeeds', after1.status, 200);
  check('the server process is still running', server.exitCode === null);
  eq('closed requests refuse new messages', (await priya.post(`${V}/requests/CR-001/messages`, { body: 'Thanks.' })).status, 409);
  eq('writes work after reconnection', (await priya.post(`${V}/requests`, { requestedChange: 'Add a dark theme.', reason: 'Asked after reconnecting.' })).status, 201);
}

let crashed = null;
try {
  await main();
} catch (e) {
  crashed = e;
} finally {
  await stopServer().catch(() => {});
  await pool.end().catch(() => {});
}
const bySection = {};
for (const r of results) (bySection[r.section] ??= { pass: 0, fail: 0 })[r.ok ? 'pass' : 'fail']++;
console.log('\nSection                                                   pass  fail');
for (const [s, c] of Object.entries(bySection)) console.log(`${s.padEnd(58)}${String(c.pass).padStart(4)}  ${String(c.fail).padStart(4)}`);
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
if (process.env.VERIFY_OUT) writeFileSync(process.env.VERIFY_OUT, JSON.stringify(results, null, 1));
if (crashed) console.error('\nStopped early:', crashed);
process.exit(failed.length || crashed ? 1 : 0);
