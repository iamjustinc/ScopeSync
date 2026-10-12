import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { post } from '../api';
import { useAuth } from '../auth';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs } from '../layout';
import { Card, Field, FormError, Gate, PageHeader, ROLE_LABEL, useDocumentTitle, useToast } from '../ui';

const PROVIDER_ROLES = ['manager', 'specialist', 'account_manager'];

export function CreateProjectPage() {
  useDocumentTitle('Create Project Workspace');
  useBreadcrumbs([['Projects', '/projects'], ['Create Project Workspace']]);
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState({ name: '', description: '', clientOrgId: '', status: 'planning', startDate: '', goLiveDate: '' });
  const [selected, setSelected] = useState<Record<number, string>>({});
  const options = useApi<{ clientOrganizations: any[]; people: any[] }>(`/projects/new/options${form.clientOrgId ? `?clientOrgId=${form.clientOrgId}` : ''}`);
  const m = useMutation();

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const members = Object.entries(selected).map(([userId, role]) => ({ userId: Number(userId), role }));
    let code = '';
    const ok = await m.run(async () => {
      const r = await post<{ code: string }>('/projects', { ...form, clientOrgId: form.clientOrgId ? Number(form.clientOrgId) : 0, members });
      code = r.code;
    });
    if (ok) {
      toast(`Workspace ${code} created.`);
      navigate(`/p/${code}/scope`);
    }
  }

  return (
    <>
      <PageHeader title="Create Project Workspace" subtitle="Set up the workspace, then record the approved scope." />
      <Gate state={options}>
        {(d) => {
          const people = d.people.filter((p) => p.organizationKind === 'provider' || form.clientOrgId);
          return (
            <form onSubmit={submit} noValidate>
              <FormError error={m.error} />
              <div className="grid-2 grid-wide-right">
                <Card title="Project details">
                  <Field label="Project name" required error={m.fieldError('name')}>
                    {(p) => <input {...p} value={form.name} onChange={set('name')} />}
                  </Field>
                  <Field label="Description" hint="A short summary the whole team will see." error={m.fieldError('description')}>
                    {(p) => <textarea {...p} rows={3} value={form.description} onChange={set('description')} />}
                  </Field>
                  <Field label="Client organization" required error={m.fieldError('clientOrgId')}>
                    {(p) => (
                      <select
                        {...p}
                        value={form.clientOrgId}
                        onChange={(e) => {
                          // Client stakeholders from another organization no longer apply.
                          setSelected((s) => Object.fromEntries(Object.entries(s).filter(([, r]) => r !== 'client')));
                          set('clientOrgId')(e);
                        }}
                      >
                        <option value="">Select a client organization</option>
                        {d.clientOrganizations.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <div className="row row-3">
                    <Field label="Status">
                      {(p) => (
                        <select {...p} value={form.status} onChange={set('status')}>
                          <option value="planning">Planning</option>
                          <option value="active">Active</option>
                          <option value="on_hold">On Hold</option>
                          <option value="completed">Completed</option>
                        </select>
                      )}
                    </Field>
                    <Field label="Start date" error={m.fieldError('startDate')}>
                      {(p) => <input {...p} type="date" value={form.startDate} onChange={set('startDate')} />}
                    </Field>
                    <Field label="Go-live date" error={m.fieldError('goLiveDate')}>
                      {(p) => <input {...p} type="date" value={form.goLiveDate} onChange={set('goLiveDate')} />}
                    </Field>
                  </div>
                </Card>
                <Card title="Team members and roles" note={`${Object.keys(selected).length + 1} selected`}>
                  {m.fieldError('members') && <p className="field-error">{m.fieldError('members')}</p>}
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Add</th>
                        <th>Name</th>
                        <th>Organization</th>
                        <th>Assigned role</th>
                      </tr>
                    </thead>
                    <tbody>
                      {people.map((p) => {
                        const isMe = p.id === user!.id;
                        const isClient = p.organizationKind === 'client';
                        const checked = isMe || p.id in selected;
                        return (
                          <tr key={p.id}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`Add ${p.name}`}
                                checked={checked}
                                disabled={isMe}
                                onChange={(e) =>
                                  setSelected((s) => {
                                    const n = { ...s };
                                    if (e.target.checked) n[p.id] = isClient ? 'client' : 'specialist';
                                    else delete n[p.id];
                                    return n;
                                  })
                                }
                              />
                            </td>
                            <td>
                              {p.name}
                              <div className="small muted">{p.email}</div>
                            </td>
                            <td>{p.organizationName}</td>
                            <td>
                              {isMe ? (
                                <span>Project Manager (you)</span>
                              ) : (
                                <select
                                  aria-label={`Role for ${p.name}`}
                                  disabled={!checked}
                                  value={selected[p.id] ?? (isClient ? 'client' : 'specialist')}
                                  onChange={(e) => setSelected((s) => ({ ...s, [p.id]: e.target.value }))}
                                >
                                  {(isClient ? ['client'] : PROVIDER_ROLES).map((r) => (
                                    <option key={r} value={r}>
                                      {ROLE_LABEL[r]}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!form.clientOrgId && <p className="hint">Select a client organization to add its stakeholders.</p>}
                </Card>
              </div>
              <div className="form-actions">
                <button className="btn btn-primary" disabled={m.pending}>
                  {m.pending ? 'Creating…' : 'Create Workspace'}
                </button>
                <button type="button" className="btn" onClick={() => navigate('/projects')}>
                  Cancel
                </button>
              </div>
            </form>
          );
        }}
      </Gate>
    </>
  );
}
