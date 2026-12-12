import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export type Principal = { tenant: string; actor: string; write: boolean };
export type Order = {
  id: string;
  reference: string;
  quantity: number;
  status: 'draft' | 'approved' | 'on-hold';
  revision: number;
};
export type Values = Pick<Order, 'reference' | 'quantity' | 'status'>;
export type Change = { id: string; revision: number; changes: Partial<Values> };
export type Write =
  | { kind: 'create'; values: Values }
  | { kind: 'update' | 'remove'; change: Change };
export type Outcome =
  | { ok: true; entity: Order }
  | { ok: true; version: number }
  | { ok: false; kind: 'conflict'; remote?: Order }
  | {
      ok: false;
      kind: 'validation';
      issues: { code: string; fieldId?: string }[];
    };
export type Item = { key: string; outcome: Outcome };
const columns = 'id, reference, quantity, status, revision';
export const validId = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id);
export function fail(statusCode: number, message: string): never {
  throw Object.assign(new Error(message), { statusCode });
}
export function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    fail(400, 'An object is required.');
  return input as Record<string, unknown>;
}
export function values(input: unknown, create: true): Values;
export function values(input: unknown, create?: false): Partial<Values>;
export function values(input: unknown, create = false): Partial<Values> {
  const raw = object(input);
  const { reference, quantity, status } = raw;
  if (
    Object.keys(raw).some(
      (key) => !['reference', 'quantity', 'status'].includes(key),
    )
  )
    fail(400, 'Invalid order field.');
  const result: Partial<Values> = {};
  if (create || reference !== undefined) {
    if (typeof reference !== 'string')
      fail(400, 'A text reference is required.');
    result.reference = reference.trim();
  }
  if (create || quantity !== undefined) {
    if (typeof quantity !== 'number')
      fail(400, 'A numeric quantity is required.');
    result.quantity = quantity;
  }
  if (create || status !== undefined) {
    if (status !== 'draft' && status !== 'approved' && status !== 'on-hold')
      fail(400, 'Invalid order status.');
    result.status = status;
  }
  return result;
}
export function change(input: unknown): Change {
  const { id, revision, changes } = object(input);
  if (
    !validId(id) ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    revision > 2147483647
  )
    fail(400, 'Invalid identity or revision.');
  return { id, revision, changes: values(changes) };
}

export async function find(db: Pool | PoolClient, tenant: string, id: string) {
  const { rows } = await db.query<Order & { deleted: boolean }>(
    `SELECT ${columns}, deleted_at IS NOT NULL AS deleted FROM orders WHERE tenant=$1 AND id=$2`,
    [tenant, id],
  );
  const row = rows[0];
  if (!row) return { kind: 'unknown' } as const;
  const { deleted, ...entity } = row;
  return deleted
    ? ({ kind: 'absent', version: row.revision, authoritative: true } as const)
    : ({ kind: 'present', entity } as const);
}
export async function list(pool: Pool, tenant: string, after: string) {
  return (
    await pool.query<Order>(
      `SELECT ${columns} FROM orders WHERE tenant=$1 AND id>$2 AND deleted_at IS NULL ORDER BY id LIMIT 100`,
      [tenant, after],
    )
  ).rows;
}

export async function writeOrder(
  db: PoolClient,
  tenant: string,
  write: Write,
): Promise<Item> {
  const key = write.kind === 'create' ? randomUUID() : write.change.id;
  const { reference, quantity, status } =
    write.kind === 'create' ? write.values : write.change.changes;
  const issues = [];
  if (
    reference !== undefined &&
    (!reference || reference.length > 200 || reference.includes('\0'))
  )
    issues.push({ code: 'invalid-reference', fieldId: 'reference' });
  if (
    quantity !== undefined &&
    (!Number.isInteger(quantity) || quantity < 1 || quantity > 2147483647)
  )
    issues.push({ code: 'invalid-quantity', fieldId: 'quantity' });
  if (issues.length)
    return { key, outcome: { ok: false, kind: 'validation', issues } };
  const ids = [tenant, key];
  if (write.kind === 'create') {
    const { rows } = await db.query<Order>(
      `INSERT INTO orders (tenant,id,reference,quantity,status) VALUES ($1,$2,$3,$4,$5) RETURNING ${columns}`,
      [...ids, reference, quantity, status],
    );
    return { key, outcome: { ok: true, entity: rows[0]! } };
  }
  const condition =
    'WHERE tenant=$1 AND id=$2 AND revision=$3 AND deleted_at IS NULL';
  const expected = [...ids, write.change.revision];
  const result =
    write.kind === 'remove'
      ? await db.query<Order>(
          `UPDATE orders SET deleted_at=now(), updated_at=now(), revision=revision+1 ${condition} RETURNING revision`,
          expected,
        )
      : await db.query<Order>(
          `UPDATE orders SET reference=COALESCE($4,reference),quantity=COALESCE($5,quantity),status=COALESCE($6,status),revision=revision+1,updated_at=now() ${condition} RETURNING ${columns}`,
          [...expected, reference, quantity, status],
        );
  const row = result.rows[0];
  if (row)
    return {
      key,
      outcome:
        write.kind === 'remove'
          ? { ok: true, version: row.revision }
          : { ok: true, entity: row },
    };
  const current = await find(db, tenant, key);
  return {
    key,
    outcome: {
      ok: false,
      kind: 'conflict',
      ...(current.kind === 'present' && { remote: current.entity }),
    },
  };
}
