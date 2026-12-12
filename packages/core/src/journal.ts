import type {
  EntityKey,
  MutationReceipt,
  UncertainMutationRecord,
} from './types.js';

export interface MutationJournal<T> {
  guard(keys: readonly (EntityKey | undefined)[]): void;
  prepare(
    records: readonly UncertainMutationRecord[],
    originals: readonly T[],
    candidates: readonly T[],
    signal: AbortSignal,
  ): Promise<void>;
  finish(
    operationId: string,
    uncertain: readonly UncertainMutationRecord[],
  ): Promise<void>;
  resolve?: (
    operationId: string,
    keys: readonly EntityKey[],
    receipt: MutationReceipt<T>,
  ) => Promise<void>;
}
