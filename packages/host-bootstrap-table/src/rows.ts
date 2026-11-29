import { configurationError, type EntityKey } from '@omnidataeditor/core';

export interface BootstrapTableRows<T, R> {
  toEntity(row: R): T;
  fromEntity(entity: T): R;
}

export function rowKey(row: object, field: string): EntityKey {
  const key: unknown = Reflect.get(row, field);
  if (
    typeof key !== 'string' &&
    !(typeof key === 'number' && Number.isFinite(key))
  )
    throw configurationError(
      'Each Bootstrap Table row must have a string or finite numeric unique ID.',
    );
  return key;
}

export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (a instanceof Date || b instanceof Date)
    return (
      a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
    );
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        sameData(Reflect.get(a, key), Reflect.get(b, key)),
    )
  );
}
