import { editorError } from './errors.js';
import type {
  EditorError,
  EntityKey,
  HostConnection,
  ReflectionStatus,
} from './types.js';
import type { SkipReason, VersionHistory } from './versions.js';

export interface Replacement<T> {
  key: EntityKey;
  previous: T;
  current: T;
  reason?: SkipReason;
}

interface Reflection<T> {
  reflectMany?(updates: readonly Replacement<T>[]): Promise<void>;
  reflectCreate(entity: T): Promise<void>;
  reflectUpdate(previous: T, current: T): Promise<void>;
  reflectRemove(entity: T): Promise<void>;
}

export function hostReflection<T>(
  connection: () => HostConnection<T> | undefined,
  identity: (entity: T) => EntityKey,
  history: VersionHistory<T> | undefined,
  failed: (sessionId: string, error: EditorError) => void,
) {
  const pending = new Map<EntityKey, Promise<void>>();
  const skipped = (reason?: SkipReason): ReflectionStatus => ({
    status: 'skipped',
    ...(reason && { reason }),
  });
  async function schedule(
    keys: EntityKey[],
    sessionId: string,
    write: (host: Reflection<T>) => Promise<void>,
  ): Promise<ReflectionStatus> {
    const owner = connection();
    const host = (
      owner?.capabilities as { reflection?: Reflection<T> } | undefined
    )?.reflection;
    if (!host) return skipped();
    let release: (() => void) | undefined;
    let done: Promise<void> | undefined;
    try {
      if (history) {
        const waiting = keys.map((key) => pending.get(key)).filter(Boolean);
        done = new Promise<void>((resolve) => {
          release = resolve;
        });
        for (const key of keys) pending.set(key, done);
        if (waiting.length) await Promise.all(waiting);
        if (connection() !== owner) return skipped();
      }
      await write(host);
      return { status: 'applied' };
    } catch (cause) {
      const error = editorError(
        'host',
        'reflection-failed',
        'The saved data could not be displayed by the host.',
        cause,
      );
      failed(sessionId, error);
      return { status: 'failed', error };
    } finally {
      if (done) {
        for (const key of keys)
          if (pending.get(key) === done) pending.delete(key);
        release!();
      }
    }
  }

  // An external replacement can finish before an outstanding host operation.
  async function repair(host: Reflection<T>, entity: T, removed = false) {
    if (!history) return;
    const key = identity(entity);
    let shown = removed ? undefined : entity;
    while (
      (connection()?.capabilities as { reflection?: Reflection<T> } | undefined)
        ?.reflection === host
    ) {
      const latest = history.latest(key);
      if (latest === shown) break;
      if (latest === undefined) await host.reflectRemove(shown!);
      else if (shown === undefined) await host.reflectCreate(latest);
      else await host.reflectUpdate(shown, latest);
      shown = latest;
    }
  }

  async function reflect(
    previous: T | null,
    current: T,
    sessionId: string,
    remove = false,
    reason?: SkipReason,
  ): Promise<ReflectionStatus> {
    if (reason) return skipped(reason);
    const keys = history
      ? [identity(current), ...(previous === null ? [] : [identity(previous)])]
      : [];
    let stale = false;
    const result = await schedule(keys, sessionId, async (host) => {
      if (
        history &&
        history.latest(keys[0]!) !== (remove ? undefined : current)
      ) {
        stale = true;
        return;
      }
      if (remove) await host.reflectRemove(current);
      else if (previous === null) await host.reflectCreate(current);
      else await host.reflectUpdate(previous, current);
      await repair(host, current, remove);
    });
    return stale ? skipped('stale-version') : result;
  }

  async function reflectMany(
    updates: readonly Replacement<T>[],
    sessionId: string,
  ) {
    const results = new Map<EntityKey, ReflectionStatus>();
    const active = updates.filter((item) => {
      if (item.reason) results.set(item.key, skipped(item.reason));
      return !item.reason;
    });
    const host = (
      connection()?.capabilities as { reflection?: Reflection<T> } | undefined
    )?.reflection;
    if (active.length && host?.reflectMany) {
      const keys = history
        ? active.flatMap((item) => [item.key, identity(item.current)])
        : [];
      const status = await schedule(keys, sessionId, async (port) => {
        const current = active.filter((item) => {
          if (
            !history ||
            history.latest(identity(item.current)) === item.current
          )
            return true;
          results.set(item.key, skipped('stale-version'));
          return false;
        });
        if (!current.length) return;
        await port.reflectMany!(current);
        if (history)
          for (const item of current) await repair(port, item.current);
      });
      for (const item of active)
        if (!results.has(item.key)) results.set(item.key, status);
    } else {
      for (const item of active)
        results.set(
          item.key,
          await reflect(item.previous, item.current, sessionId),
        );
    }
    return updates.map(({ key }) => ({ key, reflection: results.get(key)! }));
  }
  return { reflect, reflectMany };
}
