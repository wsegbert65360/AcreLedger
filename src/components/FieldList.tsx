import { useMemo, useCallback, useState, useEffect } from 'react';
import { RefreshCw } from 'lucide-react';

import { usePullToRefresh } from '@/hooks/use-pull-refresh';
import { loadBundledFsaTracts, mergeBundledFsaTracts } from '@/lib/bundledFsaTracts';
import { getFieldPlantedCrop } from '@/lib/cropColors';
import { buildDisplayFieldAcreMap } from '@/lib/fieldAcreage';
import { getFieldThumbnailGeometry } from '@/lib/fieldThumbnail';
import { useFarm } from '@/store/farmStore';
import { Field } from '@/types/farm';

import FieldCard from './FieldCard';

interface FieldListProps {
  fields: Field[];
}

export default function FieldList({ fields }: FieldListProps) {
  const { plantRecords, sprayRecords, fertilizerApplications, cluAssignments, fsaTracts, viewingSeason, refresh } = useFarm();
  const [bundledTracts, setBundledTracts] = useState<Awaited<ReturnType<typeof loadBundledFsaTracts>>>([]);

  useEffect(() => {
    let cancelled = false;
    loadBundledFsaTracts()
      .then(tracts => {
        if (!cancelled) setBundledTracts(tracts);
      })
      .catch(err => {
        console.error('[FieldList] Failed to load bundled FSA tracts:', err);
        if (!cancelled) setBundledTracts([]);
      });
    return () => { cancelled = true; };
  }, []);

  const mergedTracts = useMemo(
    () => mergeBundledFsaTracts(fsaTracts, bundledTracts),
    [fsaTracts, bundledTracts],
  );

  const augmentedFields = useMemo(() => {
    const displayAcreMap = buildDisplayFieldAcreMap(fields, cluAssignments);

    const byField = <T extends { fieldId: string; seasonYear: number; deleted_at?: string | null }>(records: T[]) => {
      const indexed = new Map<string, T[]>();
      for (const row of records) {
        if (row.deleted_at || row.seasonYear !== viewingSeason) continue;
        const group = indexed.get(row.fieldId) ?? [];
        group.push(row);
        indexed.set(row.fieldId, group);
      }
      return indexed;
    };
    const plants = byField(plantRecords);
    const sprays = byField(sprayRecords);
    const fertilizers = byField(fertilizerApplications);
    return fields.map(field => {
      const summary = {
        planted: plants.has(field.id),
        crop: getFieldPlantedCrop(plants.get(field.id), field.id, viewingSeason),
        sprayed: sprays.get(field.id)?.length ?? 0,
        fertilized: fertilizers.get(field.id)?.length ?? 0,
      };
      return {
        ...field,
        activitySummary: summary,
        displayAcreage: displayAcreMap.get(field.id) ?? field.acreage,
        thumbnailGeometry: getFieldThumbnailGeometry(field, cluAssignments, mergedTracts),
      };
    });
  }, [fields, plantRecords, sprayRecords, fertilizerApplications, cluAssignments, mergedTracts, viewingSeason]);

  const handleRefresh = useCallback(async () => {
    if (refresh) await refresh();
  }, [refresh]);

  const { refreshing, pullStyle, handlers } = usePullToRefresh({ onRefresh: handleRefresh });

  return (
    <div className="relative">
      {/* Pull indicator */}
      {refreshing && (
        <div className="absolute -top-10 left-1/2 -translate-x-1/2 flex items-center gap-2 text-xs text-muted-foreground font-medium">
          <RefreshCw size={14} className="animate-spin text-primary" />
          Refreshing…
        </div>
      )}
      <div
        style={pullStyle}
        className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-x-5 lg:gap-3 2xl:grid-cols-3"
        {...handlers}
      >
        {augmentedFields.map(field => (
          <FieldCard key={field.id} field={field} />
        ))}
      </div>
    </div>
  );
}
