import { useApi } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Gate, PageHeader, useDocumentTitle } from '../ui';
import { ActivityList } from './Dashboard';

export function ActivityPage() {
  const ctx = useProject();
  useDocumentTitle('Activity');
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Activity']]);
  const state = useApi<{ events: any[] }>(`${ctx.api}/activity`);
  return (
    <>
      <PageHeader title="Activity history" subtitle="Append-only record of significant actions on this project (most recent 100)." />
      <Card>
        <Gate state={state}>{(d) => <ActivityList events={d.events} base={ctx.base} />}</Gate>
      </Card>
    </>
  );
}
