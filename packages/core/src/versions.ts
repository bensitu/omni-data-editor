import type {
  EditorOptions,
  EntityKey,
  EntityVersion,
  EntityVersionPolicy,
  ReflectionStatus,
  VersionNotice,
  VersionOrder,
} from './types.js';
import { configurationError, editorError } from './errors.js';

export function numericVersion<T>(
  getVersion: (entity: T) => number,
): EntityVersionPolicy<T, number> {
  return {
    getVersion,
    compare(incoming, current) {
      if (!Number.isSafeInteger(incoming) || !Number.isSafeInteger(current))
        return 'incomparable';
      return incoming === current
        ? 'equal'
        : incoming < current
          ? 'older'
          : 'newer';
    },
  };
}

export type SkipReason = Extract<
  ReflectionStatus,
  { status: 'skipped' }
>['reason'];
interface Entry<T> {
  version: EntityVersion;
  entity: T | undefined;
}
export interface Observation<T> {
  current: T | undefined;
  reason?: SkipReason;
}

export class VersionHistory<T> {
  private entries = new Map<EntityKey, Entry<T>>();
  private blocked = new Set<EntityKey>();
  private policy: EntityVersionPolicy<T>;

  constructor(
    private options: EditorOptions<T>,
    private emit: (
      type:
        | 'entity:stale-ignored'
        | 'entity:version-mismatch'
        | 'entity:reconciliation-required',
      data: VersionNotice,
    ) => void,
  ) {
    if (!options.identity)
      throw configurationError('Version comparison requires stable identity.');
    this.policy = options.versioning!;
  }

  latest(key: EntityKey) {
    return this.entries.get(key)?.entity;
  }
  check(key: EntityKey) {
    if (this.blocked.has(key))
      throw editorError(
        'reconciliation',
        'reconciliation-required',
        'Refresh the entity before saving.',
      );
  }

  open(entity: T): T {
    const key = this.options.identity!(entity);
    const { current } = this.observe(key, entity);
    this.check(key);
    if (current === undefined)
      throw editorError(
        'reconciliation',
        'entity-absent',
        'The entity has been removed.',
      );
    return current;
  }

  observe(key: EntityKey, entity?: T, version?: EntityVersion): Observation<T> {
    const saved = this.entries.get(key);
    const current = saved?.entity;
    let order: VersionOrder = 'incomparable';
    try {
      if (entity !== undefined) {
        if (this.options.identity!(entity) !== key)
          throw configurationError(
            'The incoming entity has a different identity.',
          );
        version = this.policy.getVersion(entity);
      }
      if (
        typeof version === 'string' ||
        (typeof version === 'number' && Number.isFinite(version))
      ) {
        order = this.policy.compare(version, saved?.version ?? version);
        if (saved && order === 'equal') {
          const same =
            entity === current ||
            (entity !== undefined &&
              current !== undefined &&
              (this.policy.equals?.(entity, current) ??
                this.options.fields.every((field) =>
                  (field.equals ?? Object.is)(
                    field.read(entity),
                    field.read(current),
                  ),
                )));
          if (same) return { current, reason: 'duplicate-version' };
        } else if (order === 'newer' || (!saved && order === 'equal')) {
          this.entries.set(key, { entity, version });
          this.blocked.delete(key);
          return { current: entity };
        }
      }
    } catch {
      order = 'incomparable';
    }
    const data = {
      entityKey: key,
      ...(saved && { currentVersion: saved.version }),
      ...(version !== undefined && { incomingVersion: version }),
    };
    if (order === 'older') {
      this.emit('entity:stale-ignored', data);
      return { current, reason: 'stale-version' };
    }
    this.blocked.add(key);
    if (order === 'equal') this.emit('entity:version-mismatch', data);
    this.emit('entity:reconciliation-required', data);
    return { current, reason: 'reconciliation-required' };
  }
}
