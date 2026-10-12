import { useState, type FormEvent } from 'react';
import { del, patch, post } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Confirm, Field, FormError, fmtDate, Gate, PageHeader, ROLE_LABEL, useDocumentTitle, useToast } from '../ui';

export function TeamPage() {
  const ctx = useProject();
  useDocumentTitle('Team');
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Team']]);
  const members = useApi<{ members: any[] }>(`${ctx.api}/members`);
  const manage = ctx.permissions.manageMembers;
  const directory = useApi<{ people: any[] }>(manage ? `${ctx.api}/directory` : null);
  const toast = useToast();
  const m = useMutation();
  const [add, setAdd] = useState({ userId: '', role: '' });
  const reload = async () => {
    await Promise.all([members.reload(), ctx.refresh()]);
  };
  const rolesFor = (kind: string) => (kind === 'client' ? ['client'] : ['manager', 'specialist', 'account_manager']);

  async function addMember(e: FormEvent) {
    e.preventDefault();
    if (await m.run(() => post(`${ctx.api}/members`, { userId: Number(add.userId), role: add.role }))) {
      toast('Member added.');
      setAdd({ userId: '', role: '' });
      await reload();
    }
  }
  return (
    <>
      <PageHeader title="Team" subtitle={`Project memberships for ${ctx.project.name}. Access to every project record depends on membership.`} />
      <FormError error={m.error} />
      <Gate state={members}>
        {(d) => {
          const memberIds = new Set(d.members.map((x) => x.userId));
          const candidates = (directory.data?.people ?? []).filter((p) => !memberIds.has(p.id));
          const chosen = candidates.find((p) => String(p.id) === add.userId);
          return (
            <>
              <Card title={`${d.members.length} members`}>
                <table className="table">
                  <thead><tr><th>Name</th><th>Organization</th><th>Role</th><th>Joined</th>{manage && <th />}</tr></thead>
                  <tbody>
                    {d.members.map((x) => (
                      <tr key={x.userId}>
                        <td>{x.name}<div className="small muted">{x.title} · {x.email}</div></td>
                        <td>{x.organizationName}</td>
                        <td>
                          {manage ? (
                            <select
                              aria-label={`Role for ${x.name}`}
                              value={x.role}
                              onChange={async (e) => {
                                // Read the choice now: the controlled select snaps back until the reload.
                                const role = e.target.value;
                                if (await m.run(() => patch(`${ctx.api}/members/${x.userId}`, { role }))) {
                                  toast(`${x.name} is now ${ROLE_LABEL[role]}.`);
                                  await reload();
                                }
                              }}
                            >
                              {rolesFor(x.organizationKind).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                            </select>
                          ) : (
                            ROLE_LABEL[x.role]
                          )}
                        </td>
                        <td>{fmtDate(x.joinedAt)}</td>
                        {manage && (
                          <td className="right">
                            <Confirm
                              className="btn btn-small"
                              text={`Remove ${x.name} from this project? They will lose access to all of its records.`}
                              onConfirm={async () => {
                                if (await m.run(() => del(`${ctx.api}/members/${x.userId}`))) {
                                  toast(`${x.name} removed.`);
                                  await reload();
                                }
                              }}
                            >
                              Remove
                            </Confirm>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
              {manage && (
                <Card title="Add a member">
                  <form onSubmit={addMember} noValidate className="row row-end">
                    <Field label="Person" error={m.fieldError('userId')}>
                      {(p) => (
                        <select {...p} value={add.userId} onChange={(e) => {
                          const person = candidates.find((c) => String(c.id) === e.target.value);
                          setAdd({ userId: e.target.value, role: person ? rolesFor(person.organizationKind)[person.organizationKind === 'client' ? 0 : 1] : '' });
                        }}>
                          <option value="">Select a person</option>
                          {candidates.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.organizationName})</option>)}
                        </select>
                      )}
                    </Field>
                    <Field label="Role" error={m.fieldError('role')}>
                      {(p) => (
                        <select {...p} value={add.role} disabled={!chosen} onChange={(e) => setAdd((a) => ({ ...a, role: e.target.value }))}>
                          {chosen ? rolesFor(chosen.organizationKind).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>) : <option value="">—</option>}
                        </select>
                      )}
                    </Field>
                    <button className="btn btn-primary" disabled={!chosen || m.pending}>Add Member</button>
                  </form>
                </Card>
              )}
            </>
          );
        }}
      </Gate>
    </>
  );
}
