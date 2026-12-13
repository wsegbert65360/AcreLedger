import type { ReactNode } from 'react';
import { Deletions } from './useDeletions';
import { toast } from 'sonner';
import { useUndoDelete } from '@/hooks/useUndoDelete';
import { useFarm } from '@/store/farmStore';
import type { ActivityRecord } from '@/types/farm';

function useDeletionQueues() {
  const farm = useFarm();
  const { farm_id } = farm;
  const fields = useUndoDelete<string>({
    farm_id,
    onCommit: async (ids, _, requestedFarmId) => {
      if (!farm_id || farm_id !== requestedFarmId) return false;
      for (const id of ids) if (!await farm.deleteField(id)) return false;
      return true;
    },
    onError: () => toast.error('Failed to delete field. It remains visible.'),
  });
  const activity = useUndoDelete<ActivityRecord[]>({
    farm_id,
    onCommit: async (_, records, requestedFarmId) => {
      if (!farm_id || farm_id !== requestedFarmId) return false;
      const handlers = {
        harvest: farm.deleteHarvestRecords, grain: farm.deleteGrainMovements,
        plant: farm.deletePlantRecords, spray: farm.deleteSprayRecords,
        customSpray: farm.deleteCustomSprayRecords, hay: farm.deleteHayHarvestRecords,
        fertilizer: farm.deleteFertilizerApplications, tillage: farm.deleteTillageRecords,
      };
      const harvests = new Set(records.filter(r => r.type === 'harvest').map(r => r.data.id));
      const groups = new Map<ActivityRecord['type'], string[]>();
      for (const record of records) {
        if (record.type === 'grain' && record.data.harvestRecordId && harvests.has(record.data.harvestRecordId)) continue;
        const ids = groups.get(record.type) ?? [];
        ids.push(record.data.id);
        groups.set(record.type, ids);
      }
      // Harvest owns its linked movements. Settle that cascade before writing grain.
      const failed: string[] = [];
      let saved = 0;
      const remove = async (type: ActivityRecord['type'], ids: string[]) => {
        try {
          if (await handlers[type](ids)) {
            saved += ids.length;
            return;
          }
        } catch (error) {
          console.error('Delete failed', type, error);
        }
        failed.push(...ids);
      };
      if (harvests.size) await remove('harvest', [...harvests]);
      groups.delete('harvest');
      await Promise.all([...groups].map(([type, ids]) => remove(type, ids)));
      if (failed.length) {
        toast.error(saved + ' deleted. ' + failed.length + ' could not be confirmed. Review the remaining records before retrying.');
        return false;
      }
      return true;
    },
  });
  return { activity, fields };
}

// The timers and current store callbacks live above the router's page elements.
export function DeletionProvider({ children }: { children: ReactNode }) {
  const queues = useDeletionQueues();
  return <Deletions.Provider value={queues}>{children}</Deletions.Provider>;
}
