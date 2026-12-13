import RecordListItem from '@/components/RecordListItem';
import { grainCardText, harvestCardText } from '@/lib/activityDisplay';
import { useFarm } from '@/store/farmStore';
import { useAppPreferences, type LocaleCode } from '@/store/useAppPreferences';
import { ActivityRecord } from '@/types/farm';
import { formatIsoDate, formatDate } from '@/utils/dates';
import { cleanName } from '@/utils/text';


interface HistoryFeedProps {
  records: ActivityRecord[];
  selected: Set<string>;
  onToggle: (id: string, shift: boolean) => void;
  onEdit: (record: ActivityRecord) => void;
  onDuplicate?: (record: ActivityRecord) => void;
  /** binId -> display name so harvest cards can say which bin. */
  binNames?: Record<string, string>;
}

function getRecordInfo(record: ActivityRecord, binNames: Record<string, string> | undefined, locale: LocaleCode) {
  const { type, data } = record;
  
  switch (type) {
    case 'plant': {
      const r = data;
      return {
        title: cleanName(r.fieldName),
        subtitle: `${r.crop || 'UNSPECIFIED'} · ${r.seedVariety}`,
        details: `${r.acreage} AC · PLANTED`,
        date: formatIsoDate(r.plantDate) || formatDate(r.timestamp)
      };
    }
    case 'spray': {
      const r = data;
      const wind = r.windSpeed != null ? `${r.windSpeed} MPH ${r.windDirection || ''}`.trim() : null;
      const temp = r.temperature != null ? `${r.temperature}°F` : null;
      const details = [wind, temp].filter(Boolean).join(' · ') || '—';
      const subtitle = r.products?.map(p => p.product).filter(Boolean).join(', ') || 'No products recorded';
      return {
        title: cleanName(r.fieldName),
        subtitle,
        details,
        date: formatIsoDate(r.sprayDate) || formatDate(r.timestamp)
      };
    }
    case 'harvest':
      return harvestCardText(data, data.binId ? binNames?.[data.binId] : undefined, locale);
    case 'hay': {
      const r = data;
      return {
        title: cleanName(r.fieldName),
        subtitle: `${r.baleCount} Bales · ${r.baleType}`,
        details: `Cutting #${r.cuttingNumber}`,
        date: formatIsoDate(r.date) || formatDate(r.timestamp)
      };
    }
    case 'customSpray': {
      const r = data;
      const wind = r.windSpeed != null ? `${r.windSpeed} MPH ${r.windDirection || ''}`.trim() : null;
      const temp = r.temperature != null ? `${r.temperature}°F` : null;
      const conditions = [wind, temp].filter(Boolean).join(' · ');
      const displayDate = formatIsoDate(r.date) || formatDate(r.timestamp);
      return {
        title: cleanName(r.fieldName),
        subtitle: r.applicator || 'Custom spray',
        details: conditions ? `${r.recipe || 'No recipe'} · ${conditions}` : (r.recipe || 'No recipe'),
        date: r.applicationTime ? `${displayDate} ${r.applicationTime}` : displayDate
      };
    }
    case 'fertilizer': {
      const r = data;
      return {
        title: cleanName(r.fieldName),
        subtitle: r.fertilizer_formula,
        details: `${r.acres} AC · APPLIED`,
        date: formatIsoDate(r.date) || formatDate(r.timestamp)
      };
    }
    case 'grain':
      return grainCardText(data, locale);
    case 'tillage': {
      const r = data;
      return {
        title: cleanName(r.fieldName),
        subtitle: r.implementType,
        details: r.notes || 'No notes',
        date: formatIsoDate(r.date) || formatDate(r.timestamp)
      };
    }
    default:
      return {
        title: 'Unknown',
        subtitle: '',
        details: '',
        date: ''
      };
  }
}

export default function HistoryFeed({ records, selected, onToggle, onEdit, onDuplicate, binNames }: HistoryFeedProps) {
  const { session } = useFarm();
  const { preferences } = useAppPreferences(session?.user?.id ?? null);

  if (records.length === 0) {
    return (
      <p className="text-center text-muted-foreground text-sm py-8">
        No records found
      </p>
    );
  }

  return (
    <div className="grid min-w-0 gap-2 md:grid-cols-2 xl:gap-3">
      {records.map((record) => {
        const info = getRecordInfo(record, binNames, preferences.locale);
        const id = record.data.id;
        return (
          <RecordListItem
            key={`${record.type}-${id}`}
            id={id}
            type={record.type}
            title={info.title}
            subtitle={info.subtitle}
            details={info.details}
            date={info.date}
            isSelected={selected.has(id)}
            onToggle={onToggle}
            onEdit={() => onEdit(record)}
            onDuplicate={onDuplicate ? () => onDuplicate(record) : undefined}
          />
        );
      })}
    </div>
  );
}
