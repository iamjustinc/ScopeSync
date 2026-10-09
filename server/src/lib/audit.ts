import type { Db } from '../db/pool.js';
import { now } from './clock.js';

export interface AuditInput {
  projectId: number | null;
  entityType: string;
  entityId?: number | null;
  entityKey?: string | null;
  action: string;
  summary: string;
  actorId: number | null;
  clientVisible?: boolean;
  data?: Record<string, unknown>;
  at?: string | Date;
}

/** Append an event to the immutable activity log. */
export async function audit(db: Db, e: AuditInput): Promise<void> {
  await db.query(
    `INSERT INTO audit_events
       (project_id, entity_type, entity_id, entity_key, action, summary, actor_id, client_visible, data, occurred_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, $10::timestamptz)`,
    [
      e.projectId,
      e.entityType,
      e.entityId ?? null,
      e.entityKey ?? null,
      e.action,
      e.summary,
      e.actorId,
      e.clientVisible ?? true,
      e.data ? JSON.stringify(e.data) : null,
      e.at ?? now(),
    ],
  );
}
