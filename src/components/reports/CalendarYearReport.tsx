import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Beef, Tractor, MapPin, Download } from 'lucide-react';
import { toast } from 'sonner';
import { useFarm } from '@/store/farmStore';
import { supabase } from '@/lib/supabase';
import { fetchAllPages } from '@/lib/fetchAllPages';
import { describeEvent } from '@/lib/cattle/ui';
import { withAuthorizedReportExport } from '@/lib/authorizeReportExport';
import { downloadFile } from '@/lib/downloadFile';
import { sanitizeCsvValue } from '@/utils/csv';
import { formatIsoDate, toLocalIsoDate } from '@/utils/dates';
import { Button } from '@/components/ui/button';

interface CountyChange {
  id: string;
  recorded_at: string;
  action: string;
  subject: string;
  county: string;
  details: string;
}

const categories = { Cattle: Beef, Equipment: Tractor, Counties: MapPin };
type Category = keyof typeof categories;
type Entry = { id: string; date: string; category: Category; subject: string; detail: string };

export default function CalendarYearReport({ onPrint }: { onPrint?: () => void }) {
  const {
    farm_id, session, cattleGroups, cattleEvents, cattleMoves, cattleTreatments, fields,
    maintenanceLogs, equipment, cattleLoadFailed, equipmentLoadFailed, fetchError,
    pendingSyncCount, failedSyncCount, runsCattle,
  } = useFarm();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [filter, setFilter] = useState<Category | 'All'>('All');
  const { data, isError, isPending, refetch } = useQuery({
    queryKey: ['county-history', session?.user.id, farm_id, year],
    enabled: !!farm_id && !pendingSyncCount && !failedSyncCount,
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      const result = await fetchAllPages<CountyChange>((from, to) => supabase
        .from('county_assignment_history').select('id, recorded_at, action, subject, county, details')
        .eq('farm_id', farm_id).is('deleted_at', null)
        .gte('recorded_at', new Date(year, 0, 1).toISOString())
        .lt('recorded_at', new Date(year + 1, 0, 1).toISOString())
        .order('recorded_at').order('id').range(from, to));
      if (result.error) throw result.error;
      return result.rows;
    },
  });
  const entries = useMemo(() => {
    const rows: Entry[] = [];
    const herds = new Map(cattleGroups.map(group => [group.id, group.name]));
    const locations = new Map(fields.map(field => [field.id, field.name]));
    const machines = new Map(equipment.map(item => [item.id, [item.make, item.model].filter(Boolean).join(' ') || item.kind]));
    const add = (category: Category, id: string, date: string, subject: string, ...details: (string | undefined)[]) => {
      if (date.startsWith(year + '-')) rows.push({ id, category, date, subject, detail: details.filter(Boolean).join(' · ') });
    };
    if (runsCattle) {
      for (const event of cattleEvents) add('Cattle', event.id, event.eventDate, herds.get(event.groupId) ?? 'Herd',
        describeEvent(event, cattleEvents, cattleGroups), event.notes);
      for (const move of cattleMoves) add('Cattle', move.id, move.movedOn, herds.get(move.groupId) ?? 'Herd',
        move.headCount + ' head moved', move.fieldId ? locations.get(move.fieldId) ?? 'Former field' : 'Off farm', move.notes);
      for (const t of cattleTreatments) add('Cattle', t.id, t.treatedOn, herds.get(t.groupId) ?? 'Herd',
        t.product, t.headTreated + ' treated', t.withdrawalDays ? 'Withdrawal until ' + formatIsoDate(t.withdrawalUntil) : undefined, t.notes);
    }
    for (const log of maintenanceLogs) add('Equipment', log.id, log.performedOn, machines.get(log.equipmentId) ?? 'Machine',
      log.kind, log.description, log.vendor, log.costParts != null || log.costLabor != null
        ? '$' + ((log.costParts ?? 0) + (log.costLabor ?? 0)).toFixed(2) : undefined);
    for (const change of data ?? []) add('Counties', change.id, toLocalIsoDate(Date.parse(change.recorded_at)),
      change.subject, change.action, change.county, change.details);
    return rows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }, [year, cattleGroups, cattleEvents, cattleMoves, cattleTreatments, fields, equipment, maintenanceLogs, data, runsCattle]);
  const shown = filter === 'All' ? entries : entries.filter(row => row.category === filter);
  const incomplete = fetchError || (equipmentLoadFailed && (filter === 'All' || filter === 'Equipment'))
    || (cattleLoadFailed && (filter === 'All' || filter === 'Cattle'))
    || ((filter === 'All' || filter === 'Counties') && (isPending || isError || pendingSyncCount > 0 || failedSyncCount > 0));
  const exportCsv = () => void withAuthorizedReportExport(supabase, farm_id, 'calendar-year', async () => {
    const csv = ['Date,Category,Subject,Details', ...shown.map(row =>
      [row.date, row.category, row.subject, row.detail].map(sanitizeCsvValue).join(','))].join('\r\n');
    if (!await downloadFile(csv, 'AcreLedger_' + year + '_' + filter + '.csv', 'text/csv;charset=utf-8')) throw new Error('Share failed');
  }).catch(() => toast.error('Could not export year activity.'));
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-bold">Calendar year activity</h2>
          <p className="text-sm text-muted-foreground">January 1 – December 31, {year} · {shown.length} record{shown.length === 1 ? '' : 's'}</p></div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <label htmlFor="calendar-report-year" className="sr-only">Calendar year</label>
          <select id="calendar-report-year" name="calendarYear" className="h-11 rounded-lg border bg-background px-3" value={year}
            onChange={event => setYear(Number(event.target.value))}>
            {Array.from({ length: new Date().getFullYear() - 1898 }, (_, i) => new Date().getFullYear() + 1 - i)
              .map(value => <option key={value}>{value}</option>)}
          </select>
          {onPrint && <Button variant="outline" className="hidden h-11 lg:inline-flex" disabled={incomplete || !shown.length} onClick={onPrint}>Print</Button>}
          <Button className="h-11" onClick={exportCsv} disabled={incomplete || !shown.length}><Download size={16} /> Export CSV</Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 print:hidden">
        {(['All', 'Cattle', 'Equipment', 'Counties'] as const).map(key => (
          <Button key={key} className="h-11 px-2" variant={key === filter ? 'default' : 'outline'}
            aria-pressed={key === filter} onClick={() => setFilter(key)}>{key}</Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Includes herd events, moves, treatments, service and repairs, and synced county changes.
        County baselines show the last known assignment before history tracking began. {!runsCattle && 'Cattle tracking is off.'}</p>
      {incomplete && <p role="status" className="rounded-lg bg-muted px-3 text-sm">
        {isPending && !pendingSyncCount && !failedSyncCount ? 'Checking county history…' : 'Some records are missing or awaiting sync. Export is paused.'}
        {isError && <Button variant="link" className="h-11" onClick={() => void refetch()}>Retry history</Button>}
      </p>}
      {!shown.length && !incomplete && <p className="py-6 text-center text-sm">No matching activity for {year}.</p>}
      <ol className="divide-y">
        {shown.map(row => {
          const Icon = categories[row.category];
          return <li key={row.category + row.id} className="grid break-inside-avoid gap-1 py-3 text-sm sm:grid-cols-[10rem_1fr_2fr] sm:gap-4">
            <span className="flex items-center gap-2 text-muted-foreground"><Icon size={16} aria-label={row.category} />{formatIsoDate(row.date)}</span>
            <strong className="break-words">{row.subject}</strong><span className="break-words">{row.detail}</span>
          </li>;
        })}
      </ol>
    </section>
  );
}
