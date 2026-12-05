import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Beef, Download, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import BottomNav from '@/components/BottomNav';
import FieldBoundaryMap from '@/components/FieldBoundaryMap';
import FieldBoundaryThumbnail from '@/components/FieldBoundaryThumbnail';
import CattleGroupDialog from '@/components/cattle/CattleGroupDialog';
import CattleEventsSection from '@/components/cattle/CattleEventsSection';
import CattleMoveDialog from '@/components/cattle/CattleMoveDialog';
import CattleRemoveDialog from '@/components/cattle/CattleRemoveDialog';
import CattleWeanDialog from '@/components/cattle/CattleWeanDialog';
import CattleTreatmentsSection, { WithdrawalBadge } from '@/components/cattle/CattleTreatmentsSection';
import { PlanUpgradeLink } from '@/components/settings/PlanUpgradeLink';
import SyncStatusIndicator from '@/components/SyncStatusIndicator';
import { Button } from '@/components/ui/button';
import { ENTITLEMENT_COPY } from '@/copy/entitlements';
import { useEntitlement } from '@/hooks/useEntitlement';
import { useMergedFsaTracts } from '@/hooks/useMergedFsaTracts';
import {
  calvingStats, COUNT_CLASSES, COUNT_TITLES, countsSummary, femalesPerBull, groupCounts, pairCount,
} from '@/lib/cattle/counts';
import { daysOnCurrentPasture } from '@/lib/cattle/derived';
import { currentLocationKind, LOCATION_KIND_LABELS } from '@/lib/cattle/locations';
import { breedingSeasons, herdYearStats } from '@/lib/cattle/health';
import { buildCattleCsv, exportCattleCsv } from '@/lib/cattle/report';
import { exportTreatmentRecordPdf, treatmentYears } from '@/lib/cattle/treatmentRecordPdf';
import {
  CATTLE_CLASS_LABELS, PASTURE_REMOVED_LABEL, pastureLabel,
} from '@/lib/cattle/ui';
import { withAuthorizedReportExport } from '@/lib/authorizeReportExport';
import { isFreeTierLocked } from '@/lib/entitlements';
import { getFieldThumbnailGeometry } from '@/lib/fieldThumbnail';
import type { GeoJSONGeometry } from '@/lib/geoHelpers';
import { supabase } from '@/lib/supabase';
import { localTodayIso } from '@/lib/equipment';
import { formatIsoDate } from '@/utils/dates';
import { useFarm } from '@/store/farmStore';
import type { CattleGroup } from '@/types/cattle';

function dayText(days: number): string {
  return days === 1 ? '1 day' : `${days} days`;
}

function GroupCard({ group, pasture, days, geometry }: {
  group: CattleGroup; pasture: string; days: number; geometry: GeoJSONGeometry | null;
}) {
  const removed = pasture === PASTURE_REMOVED_LABEL;
  return (
    <Link
      to={`/cattle/${group.id}`}
      className="flex min-h-20 w-full items-center gap-3 rounded-2xl border bg-card p-3 text-left shadow-sm transition hover:border-primary/30"
    >
      {geometry ? (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 p-1.5 text-primary" data-testid="herd-field-thumbnail">
          <FieldBoundaryThumbnail geometry={geometry} />
        </span>
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Beef size={22} /></span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold leading-tight">{group.name} <span className="font-semibold text-muted-foreground">· {group.headCount} head</span></span>
        <span className="block truncate text-xs text-muted-foreground">{countsSummary(groupCounts(group))}</span>
        <span className={removed ? 'block truncate text-xs font-semibold text-amber-700 dark:text-amber-300' : 'block truncate text-xs text-muted-foreground'}>
          {group.currentFieldId ? `${pasture}${removed ? '' : ` · ${dayText(days)}`}` : 'Not on a pasture'}
        </span>
        <WithdrawalBadge groupId={group.id} className="mt-1" />
      </span>
    </Link>
  );
}

/** Per-class counts, cow-calf pairs, the bull ratio and this year's calving. */
function HerdBreakdown({ group }: { group: CattleGroup }) {
  const { cattleEvents } = useFarm();
  const counts = groupCounts(group);
  const classes = COUNT_CLASSES.filter(item => counts[item] > 0);
  const pairs = pairCount(counts);
  const perBull = femalesPerBull(counts);
  const year = localTodayIso().slice(0, 4);
  const stats = calvingStats({ id: group.id, counts }, cattleEvents, year);
  return (
    <div className="space-y-2" data-testid="herd-breakdown">
      {classes.length > 0 && (
        <dl className="grid grid-cols-3 gap-2">
          {classes.map(item => (
            <div key={item} className="rounded-xl bg-muted/60 px-2 py-1.5 text-center">
              <dt className="text-xs text-muted-foreground">{COUNT_TITLES[item]}</dt>
              <dd className="text-lg font-bold">{counts[item]}</dd>
            </div>
          ))}
        </dl>
      )}
      {(pairs > 0 || perBull !== null) && (
        <p className="text-sm text-muted-foreground">
          {[pairs > 0 ? `${pairs} pair${pairs === 1 ? '' : 's'}` : '', perBull !== null ? `1 bull to ${perBull} females` : '']
            .filter(Boolean).join(' · ')}
        </p>
      )}
      {(stats.calvesBorn > 0 || stats.calvesLost > 0) && (
        <p className="text-sm text-muted-foreground" data-testid="calving-stats">
          {year}: {stats.calvesBorn} calves born
          {stats.calvesLost > 0 ? ` · ${stats.calvesLost} lost` : ''}
          {stats.calvingPercent !== null ? ` · ${stats.calvingPercent}% of cows and heifers calved` : ''}
        </p>
      )}
      <BreedingSummary group={group} year={year} />
    </div>
  );
}

/** Bull seasons, the latest preg check and weaning results, with the percentages they give. */
function BreedingSummary({ group, year }: { group: CattleGroup; year: string }) {
  const { cattleEvents } = useFarm();
  const seasons = breedingSeasons(cattleEvents, group.id).slice(-2).reverse();
  const stats = herdYearStats(group, cattleEvents, year);
  const { preg } = stats;
  const basis = stats.exposedBasis === 'turnout'
    ? `${stats.exposed} exposed`
    : stats.exposedBasis === 'on_hand' ? `${stats.exposed} cows and heifers on hand` : '';
  const lines: string[] = [];
  for (const season of seasons) {
    const when = season.end
      ? `${formatIsoDate(season.start)} – ${formatIsoDate(season.end)}`
      : `since ${formatIsoDate(season.start)}`;
    lines.push(`Bulls in ${when}${season.exposed ? ` · ${season.exposed} exposed` : ''}`);
  }
  if (preg) {
    lines.push(preg.percent !== null
      ? `Preg check ${formatIsoDate(preg.date)}: ${preg.percent}% bred (${preg.bred} of ${preg.checked} checked${preg.notChecked ? `, ${preg.notChecked} not checked` : ''})`
      : `Preg check ${formatIsoDate(preg.date)}`);
  }
  if (stats.headWeaned > 0) {
    const weight = stats.avgWeaningWeight !== null ? ` · avg ${stats.avgWeaningWeight} lb` : '';
    const pct = stats.weaningPercent !== null ? ` · ${stats.weaningPercent}% weaned (of ${basis})` : '';
    lines.push(`${year}: ${stats.headWeaned} weaned${weight}${pct}`);
  }
  if (stats.weanedWeightPerExposed !== null) {
    lines.push(`${stats.weanedWeightPerExposed} lb weaned per cow exposed (of ${basis})`);
  }
  if (lines.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-sm text-muted-foreground" data-testid="breeding-summary">
      {lines.map(line => <li key={line}>{line}</li>)}
    </ul>
  );
}

function CattleList() {
  const { cattleGroups, cattleMoves, cattleEvents, cattleTreatments, fields, cluAssignments, farm_id, farmName } = useFarm();
  const [adding, setAdding] = useState(false);
  const tracts = useMergedFsaTracts();
  // The cattle CSV is a Pro export: hidden for a free farm, and the server
  // confirms Pro (assert_premium) before the file is built, like the other reports.
  const { entitlement, cachedEntitlement } = useEntitlement();
  const exportLocked = isFreeTierLocked(entitlement ?? cachedEntitlement);
  const today = localTodayIso();
  const groups = useMemo(
    () => cattleGroups.filter(group => !group.deleted_at).sort((a, b) => a.name.localeCompare(b.name)),
    [cattleGroups],
  );
  const hasRecords = groups.length > 0;
  // The outline of the field each herd is on, the same thumbnail the field list shows.
  const herdGeometry = useMemo(() => {
    const byGroup = new Map<string, GeoJSONGeometry | null>();
    for (const group of groups) {
      const field = group.currentFieldId
        ? fields.find(item => item.id === group.currentFieldId && !item.deleted_at)
        : undefined;
      byGroup.set(group.id, field ? getFieldThumbnailGeometry(field, cluAssignments, tracts) : null);
    }
    return byGroup;
  }, [groups, fields, cluAssignments, tracts]);

  const exportCsv = async () => {
    if (exportLocked) return;
    try {
      await withAuthorizedReportExport(supabase, farm_id, 'cattle-csv', () =>
        exportCattleCsv(buildCattleCsv(cattleGroups, cattleMoves, cattleEvents, fields, cattleTreatments), `AcreLedger-cattle-${today}.csv`));
    } catch (error) {
      console.error('Cattle CSV export failed:', error);
      toast.error('Could not export the cattle CSV.');
    }
  };

  const recordYears = useMemo(() => treatmentYears(cattleTreatments), [cattleTreatments]);
  const exportTreatmentPdf = async () => {
    if (exportLocked || recordYears.length === 0) return;
    const year = recordYears[0];
    try {
      await withAuthorizedReportExport(supabase, farm_id, 'cattle-treatment-record', async () =>
        exportTreatmentRecordPdf({
          treatments: cattleTreatments,
          groups: cattleGroups,
          farmName: farmName ?? '',
          year,
          reportDate: formatIsoDate(today),
          fileName: `AcreLedger-cattle-treatments-${year}.pdf`,
        }));
    } catch (error) {
      console.error('Treatment record export failed:', error);
      toast.error('Could not export the treatment record.');
    }
  };

  return (
    <>
      {!hasRecords && (
        <section className="rounded-2xl border-2 border-dashed p-10 text-center">
          <Beef className="mx-auto mb-3 h-12 w-12 text-muted-foreground" />
          <p className="font-semibold">Add your first herd to start tracking cattle.</p>
          <p className="mt-1 text-sm text-muted-foreground">One herd can hold cows, heifers, bulls, calves, steers and stockers.</p>
        </section>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {groups.map(group => (
          <GroupCard
            key={group.id}
            group={group}
            pasture={pastureLabel(group.currentFieldId, fields)}
            days={daysOnCurrentPasture(group, today)}
            geometry={herdGeometry.get(group.id) ?? null}
          />
        ))}
      </div>
      <Button className="h-12 w-full" onClick={() => setAdding(true)}><Plus className="mr-2 h-4 w-4" />Add herd</Button>
      {hasRecords && !exportLocked && (
        <Button variant="outline" className="h-11 w-full" onClick={() => void exportCsv()}>
          <Download className="mr-2 h-4 w-4" />Export cattle CSV
        </Button>
      )}
      {hasRecords && !exportLocked && recordYears.length > 0 && (
        <Button variant="outline" className="h-11 w-full" onClick={() => void exportTreatmentPdf()}>
          <Download className="mr-2 h-4 w-4" />Treatment record PDF ({recordYears[0]})
        </Button>
      )}
      {hasRecords && exportLocked && (
        <div className="space-y-1 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm" data-testid="cattle-csv-locked">
          <p className="font-semibold">{ENTITLEMENT_COPY.cattleCsvLocked}</p>
          <PlanUpgradeLink />
        </div>
      )}
      {adding && <CattleGroupDialog onClose={() => setAdding(false)} />}
    </>
  );
}

function GroupDetail({ group }: { group: CattleGroup }) {
  const navigate = useNavigate();
  const { entitlement, cachedEntitlement } = useEntitlement();
  const locked = isFreeTierLocked(entitlement ?? cachedEntitlement);
  const { cattleMoves, fields, cluAssignments, deleteCattleGroup, deleteCattleMove } = useFarm();
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [action, setAction] = useState<'sell' | 'death' | 'transfer' | 'wean' | null>(null);
  const today = localTodayIso();
  const moves = useMemo(() => cattleMoves
    .filter(move => move.groupId === group.id && !move.deleted_at)
    .sort((a, b) => b.movedOn.localeCompare(a.movedOn) || b.createdAt.localeCompare(a.createdAt)), [cattleMoves, group.id]);
  const pasture = pastureLabel(group.currentFieldId, fields);
  const locationKind = currentLocationKind(group.currentFieldId, [...fields]);
  const kindLabel = locationKind ? ` (${LOCATION_KIND_LABELS[locationKind].toLowerCase()})` : '';
  const currentField = group.currentFieldId
    ? fields.find(item => item.id === group.currentFieldId && !item.deleted_at)
    : undefined;
  // Same rule the field screen uses before it draws its satellite map.
  const showMap = !!currentField && (
    (currentField.lat != null && currentField.lng != null)
    || !!currentField.boundary
    || cluAssignments.some(item => item.fieldId === currentField.id && !item.deletedAt)
    || (!!currentField.fsaFarmNumber && (!!currentField.fsaTractNumber || currentField.fsaFarmNumber.includes('-')))
  );

  const remove = async () => {
    if (!window.confirm(`Delete ${group.name} and its move, event and treatment history?`)) return;
    if (await deleteCattleGroup(group.id)) navigate('/cattle', { replace: true });
    else toast.error('Could not delete the herd.');
  };

  return (
    <>
      <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{CATTLE_CLASS_LABELS[group.class]}</p>
            <p className="text-3xl font-black tracking-tight">{group.headCount} <span className="text-base font-bold text-muted-foreground">head</span></p>
          </div>
          <Button variant="outline" className="h-11 shrink-0" onClick={() => setEditing(true)}><Pencil className="mr-2 h-4 w-4" />Edit</Button>
        </div>
        <HerdBreakdown group={group} />
        <WithdrawalBadge groupId={group.id} />
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <MapPin className="h-4 w-4 shrink-0" />
          <span className="min-w-0 truncate">
            {group.currentFieldId
              ? `${pasture}${kindLabel}${pasture === PASTURE_REMOVED_LABEL ? '' : ` · ${dayText(daysOnCurrentPasture(group, today))}`}`
              : 'Not on a pasture'}
          </span>
        </p>
        {showMap && currentField && (
          <div data-testid="herd-location-map">
            <FieldBoundaryMap fieldId={currentField.id} />
          </div>
        )}
        {group.notes && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{group.notes}</p>}
        <Button className="h-14 w-full text-base font-bold" onClick={() => setMoving(true)}>Move</Button>
        {!locked && <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-12 font-semibold" onClick={() => setAction('sell')}>Sell</Button>
          <Button variant="outline" className="h-12 font-semibold" onClick={() => setAction('death')}>Death</Button>
          <Button variant="outline" className="h-12 font-semibold" onClick={() => setAction('transfer')}>Transfer</Button>
          <Button variant="outline" className="h-12 font-semibold" onClick={() => setAction('wean')}>Wean calves</Button>
        </div>}
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">Moves</h2>
        {moves.length === 0 && <p className="text-sm text-muted-foreground">No moves yet.</p>}
        {moves.map(move => (
          <div key={move.id} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{pastureLabel(move.fieldId, fields)}</span>
              <span className="block text-xs text-muted-foreground">{formatIsoDate(move.movedOn)} · {move.headCount} head</span>
              {move.notes && <span className="block truncate text-xs text-muted-foreground">{move.notes}</span>}
            </span>
            <Button
              variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label={`Delete move on ${move.movedOn}`}
              onClick={() => {
                if (!window.confirm('Delete this move?')) return;
                void deleteCattleMove(move.id).then(ok => { if (!ok) toast.error('Could not delete the move.'); });
              }}
            ><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
      </section>

      <CattleTreatmentsSection group={group} />

      <CattleEventsSection group={group} />

      <Button variant="destructive" className="h-11 w-full" onClick={() => void remove()}><Trash2 className="mr-2 h-4 w-4" />Delete herd</Button>
      {editing && <CattleGroupDialog group={group} onClose={() => setEditing(false)} />}
      {moving && <CattleMoveDialog group={group} onClose={() => setMoving(false)} />}
      {!locked && action === 'wean' && <CattleWeanDialog group={group} onClose={() => setAction(null)} />}
      {!locked && (action === 'sell' || action === 'death' || action === 'transfer') && (
        <CattleRemoveDialog group={group} mode={action} onClose={() => setAction(null)} />
      )}
    </>
  );
}

export default function Cattle() {
  const { groupId } = useParams();
  const { runsCattle, initialFetchComplete, cattleGroups, cattleLoadFailed } = useFarm();
  const group = groupId ? cattleGroups.find(item => item.id === groupId && !item.deleted_at) : undefined;
  const liveCount = cattleGroups.filter(item => !item.deleted_at).length;

  // With the feature off the screen does not exist; wait for the saved setting before deciding.
  if (initialFetchComplete && !runsCattle) return <Navigate to="/" replace />;

  return (
    <div className="min-h-screen bg-background pb-[calc(7rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-3 lg:max-w-5xl lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            {groupId && (
              <Button variant="ghost" size="icon" className="h-11 w-11" asChild aria-label="Back to cattle">
                <Link to="/cattle"><ArrowLeft /></Link>
              </Button>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold">{group ? group.name : 'Cattle'}</h1>
              <p className="text-xs text-muted-foreground">
                {group ? `${group.headCount} head` : `${liveCount} herd${liveCount === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>
          <SyncStatusIndicator />
        </div>
      </header>
      <main className="mx-auto max-w-lg space-y-4 px-4 py-4 lg:max-w-5xl lg:px-8">
        {cattleLoadFailed && (
          <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
            Cattle could not be refreshed. Showing what is saved on this device.
          </p>
        )}
        {groupId
          ? (group ? <GroupDetail key={group.id} group={group} /> : (
            <section className="rounded-2xl border-2 border-dashed p-10 text-center">
              <p className="font-semibold">This herd is no longer here.</p>
              <Button variant="outline" className="mt-4 h-11" asChild><Link to="/cattle">Back to cattle</Link></Button>
            </section>
          ))
          : <CattleList />}
      </main>
      <BottomNav />
    </div>
  );
}
