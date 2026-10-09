import type { Db } from '../db/pool.js';

const SEQ_TABLES = new Set([
  'requirements',
  'deliverables',
  'client_requests',
  'scope_changes',
  'requirement_issues',
  'implementation_tasks',
  'project_risks',
]);

/**
 * Next project-scoped sequence number. Locks the project row so concurrent inserts
 * in the same project serialize; callers must be inside a transaction.
 */
export async function nextSeq(db: Db, table: string, projectId: number): Promise<number> {
  if (!SEQ_TABLES.has(table)) throw new Error(`nextSeq: unsupported table ${table}`);
  await db.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
  const res = await db.query<{ next: number }>(
    `SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM ${table} WHERE project_id = $1`,
    [projectId],
  );
  return res.rows[0].next;
}
