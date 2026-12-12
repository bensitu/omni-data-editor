import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { transaction } from './database.ts';
import {
  fail,
  find,
  writeOrder,
  type Item,
  type Principal,
  type Write,
} from './orders.ts';

export type RequestIdentity = Principal & {
  mutationId: string;
  operationId: string;
};
export type Mode = 'single' | 'atomic' | 'non-atomic';
type Receipt = { items: Item[] };

function fingerprint(mode: Mode, writes: Write[]) {
  return createHash('sha256')
    .update(JSON.stringify([mode, writes]))
    .digest('hex');
}

async function persist(
  db: PoolClient,
  request: RequestIdentity,
  target: string,
  writes: Write[],
  hashes: Record<string, string>,
) {
  const { tenant, actor, mutationId, operationId } = request;
  const scope = [tenant, actor, mutationId];
  const params = [...scope, target];
  await db.query(
    'INSERT INTO order_mutations (tenant,actor,id,requests) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [...scope, hashes],
  );
  const { requests, closed } = (
    await db.query<{ requests: Record<string, string>; closed: boolean }>(
      'SELECT requests,closed FROM order_mutations WHERE tenant=$1 AND actor=$2 AND id=$3 FOR UPDATE',
      scope,
    )
  ).rows[0]!;
  if (Object.entries(hashes).some(([name, hash]) => requests[name] !== hash))
    fail(
      409,
      'The mutation identifier is already bound to a different request.',
    );
  const match = 'tenant=$1 AND actor=$2 AND mutation_id=$3 AND target=$4';
  const receipt = (
    await db.query<Receipt>(
      'SELECT items FROM order_receipts WHERE ' + match,
      params,
    )
  ).rows[0];
  if (receipt) return receipt.items;
  const attempt = [...params, operationId];
  if (
    closed ||
    (
      await db.query(
        'SELECT 1 FROM order_attempts WHERE ' + match + ' AND operation_id=$5',
        attempt,
      )
    ).rowCount
  )
    fail(409, 'This operation has already ended.');

  // Roll back the business changes together while retaining the attempt identity.
  await db.query('SAVEPOINT order_changes');
  const items: Item[] = [];
  for (const write of writes) items.push(await writeOrder(db, tenant, write));
  const rejection = items.find((item) => !item.outcome.ok);
  if (rejection) {
    await db.query('ROLLBACK TO SAVEPOINT order_changes');
    for (const item of items)
      if (item.outcome.ok)
        item.outcome = {
          ok: false,
          kind: 'validation',
          issues: [{ code: 'batch-rolled-back' }],
        };
  } else {
    await db.query(
      'INSERT INTO order_receipts (tenant,actor,mutation_id,target,items) VALUES ($1,$2,$3,$4,$5)',
      [...params, JSON.stringify(items)],
    );
  }
  await db.query(
    'INSERT INTO order_attempts (tenant,actor,mutation_id,target,operation_id,result) VALUES ($1,$2,$3,$4,$5,$6)',
    [...attempt, rejection ? 'rejected' : 'committed'],
  );
  return items;
}

export async function mutate(
  pool: Pool,
  request: RequestIdentity,
  mode: Mode,
  writes: Write[],
) {
  const key = (write: Write) =>
    write.kind === 'create' ? '' : write.change.id;
  const ordered = [...writes].sort((a, b) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0,
  );
  const targets =
    mode === 'atomic'
      ? [{ target: '*', values: ordered }]
      : ordered.map((write) => ({ target: key(write), values: [write] }));
  const hashes = Object.fromEntries(
    targets.map(({ target, values }) => [target, fingerprint(mode, values)]),
  );
  const items: Item[] = [];
  for (const { target, values } of targets) {
    try {
      items.push(
        ...(await transaction(pool, (db) =>
          persist(db, request, target, values, hashes),
        )),
      );
    } catch (error) {
      // An earlier independent transaction may already have committed.
      if (items.length)
        throw new Error('Batch completion requires reconciliation.', {
          cause: error,
        });
      throw error;
    }
  }
  return items;
}

export async function lookup(
  pool: Pool,
  principal: Principal,
  id: string,
  target: string,
  close: boolean,
) {
  const scope = [principal.tenant, principal.actor, id];
  return transaction(pool, async (db) => {
    if (close)
      await db.query(
        `INSERT INTO order_mutations (tenant,actor,id,requests,closed)
      VALUES ($1,$2,$3,'{}',true) ON CONFLICT (tenant,actor,id) DO UPDATE SET closed=true
      WHERE order_mutations.requests ? $4`,
        [...scope, target],
      );
    const entry = (
      await db.query<{ closed: boolean; items: Item[] | null }>(
        `
      SELECT m.closed,r.items FROM order_mutations m
      LEFT JOIN order_receipts r ON (m.tenant,m.actor,m.id)=(r.tenant,r.actor,r.mutation_id) AND r.target=$4
      WHERE m.tenant=$1 AND m.actor=$2 AND m.id=$3
        AND (m.requests='{}' OR m.requests ? $4)`,
        [...scope, target],
      )
    ).rows[0];
    if (!entry) return { status: 'unknown' };
    if (!entry.items)
      return { status: entry.closed ? 'not-committed' : 'pending' };
    const items = [];
    for (const item of entry.items) {
      items.push({
        ...item,
        current: await find(db, principal.tenant, item.key),
      });
    }
    return { status: 'committed', items };
  });
}
