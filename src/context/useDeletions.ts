import { createContext, useContext } from 'react';
import type { useUndoDelete } from '@/hooks/useUndoDelete';
import type { ActivityRecord } from '@/types/farm';

interface Queues {
  fields: ReturnType<typeof useUndoDelete<string>>;
  activity: ReturnType<typeof useUndoDelete<ActivityRecord[]>>;
}
export const Deletions = createContext<Queues | null>(null);
export function usePendingDeletes() {
  const queues = useContext(Deletions);
  return Boolean(queues?.activity.pending.size || queues?.fields.pending.size);
}

export function useDeletions() {
  const queues = useContext(Deletions);
  if (!queues) throw new Error('Missing DeletionProvider');
  return queues;
}
