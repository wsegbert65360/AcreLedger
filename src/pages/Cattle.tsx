import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Beef, Download, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import BottomNav from '@/components/BottomNav';
import Logo from '@/components/Logo';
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
  addCounts, calvingStats, COUNT_CLASSES, COUNT_TITLES, countsSummary, emptyCounts, femalesPerBull, groupCounts, pairCount,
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
  const onField = !!group.currentFieldId;
  const pillClass = removed
    ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
    : onField
      ? 'border-primary/20 bg-primary/10 text-primary'
      : 'border-border bg-muted text-muted-foreground';
  return (
    <Link
      to={`/cattle/${group.id}`}
      className="group relative flex min-h-[72px] w-full items-center gap-3 rounded-2xl border border-border/70 bg-card/90 p-3 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {geometry ? (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 p-1.5 text-primary transition-colors group-hover:bg-primary/15" data-testid="herd-field-thumbnail">
          <FieldBoundaryThumbnail geometry={geometry} />
        </span>
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary transition-colors group-hover:bg-primary/15"><Beef size={20} /></span>
      )}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 font-bold leading-tight text-foreground">{group.name}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={`max-w-full truncate rounded-full border px-2 py-0.5 text-xs font-semibold leading-none ${pillClass}`}>
            {onField ? `${pasture}${removed ? '' : ` · ${dayText(days)}`}` : 'Not on a pasture'}
          </span>
        </span>
        <span className="mt-1 block truncate text-xs text-muted-foreground">{countsSummary(groupCounts(group))}</span>
        <WithdrawalBadge groupId={group.id} className="mt-1" />
      </span>
      <span className="flex shrink-0 flex-col items-end self-center">
        <span className="font-mono text-lg font-bold leading-none text-foreground">{group.headCount}</span>
        <span className="font-mono text-xs font-medium text-muted-foreground">HEAD</span>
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

/** Herd totals at the top of the list, like the field total on the main page. */
function HerdTotals({ groups }: { groups: CattleGroup[] }) {
  const totals = groups.reduce((sum, group) => addCounts(sum, groupCounts(group)), emptyCounts());
  const head = groups.reduce((sum, group) => sum + group.headCount, 0);
  const classes = COUNT_CLASSES.filter(item => totals[item] > 0);
  return (
    <section className="space-y-3 rounded-2xl border border-border/70 bg-card/75 p-3.5 shadow-sm backdrop-blur-sm" data-testid="herd-totals">
      <div className="flex items-center justify-between gap-3 px-0.5">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">Your cattle</p>
          <p className="font-mono text-lg font-bold tracking-tight text-foreground">{head} head</p>
        </div>
        <span className="rounded-full border border-primary/15 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
          {groups.length} herd{groups.length === 1 ? '' : 's'}
        </span>
      </div>
      {classes.length > 0 && (
        <div className="no-scrollbar flex w-full items-center gap-2 overflow-x-auto py-0.5">
          {classes.map(item => (
            <span key={item} className="flex h-9 flex-none items-center whitespace-nowrap rounded-xl border border-border/50 bg-background px-3 text-xs font-semibold text-muted-foreground">
              {`${COUNT_TITLES[item]}: ${totals[item]}`}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function CattleList({ adding, setAdding }: { adding: boolean; setAdding: (open: boolean) => void }) {
  const { cattleGroups, cattleMoves, cattleEvents, cattleTreatments, fields, cluAssignments, farm_id, farmName } = useFarm();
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
        <section className="rounded-xl border-2 border-dashed border-border bg-muted/30 px-4 py-12 text-center">
          <Beef size={48} className="mx-auto mb-4 text-muted-foreground/30" />
          <p className="mb-1 text-lg font-bold text-foreground">Add your first herd to start tracking cattle.</p>
          <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted-foreground">One herd can hold cows, heifers, bulls, calves, steers and stockers.</p>
        </section>
      )}
      {hasRecords && <HerdTotals groups={groups} />}
      {hasRecords && <h2 className="px-1 text-sm font-bold tracking-tight text-foreground">Herds</h2>}
      <div className="grid gap-2 lg:grid-cols-2 lg:gap-3">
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
      {!hasRecords && <Button className="h-12 w-full" onClick={() => setAdding(true)}><Plus className="mr-2 h-4 w-4" />Add herd</Button>}
      {hasRecords && <h2 className="px-1 pt-2 text-sm font-bold tracking-tight text-foreground">Records</h2>}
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
  // A soft-deleted pasture never reaches currentField, so it stays "Pasture removed" with no panel.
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
      <section className="space-y-3 rounded-2xl border border-border/70 bg-card/90 p-4 shadow-sm">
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
        {!showMap && currentField && (
          <p
            data-testid="herd-location-missing"
            className="min-w-0 max-w-full overflow-hidden break-words rounded-lg border border-border bg-muted px-3 py-3 text-sm leading-snug text-muted-foreground"
          >
            No map for {currentField.name}. This field has no boundary or GPS location.
          </p>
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
        <h2 className="px-1 text-sm font-bold tracking-tight text-foreground">Moves</h2>
        {moves.length === 0 && <p className="text-sm text-muted-foreground">No moves yet.</p>}
        {moves.map(move => (
          <div key={move.id} className="flex min-h-14 items-center gap-3 rounded-2xl border border-border/70 bg-card/90 px-3 py-2 shadow-sm">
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
  const [adding, setAdding] = useState(false);

  // With the feature off the screen does not exist; wait for the saved setting before deciding.
  if (initialFetchComplete && !runsCattle) return <Navigate to="/" replace />;

  return (
    <div className="min-h-screen bg-background pb-[calc(7rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 shadow-sm backdrop-blur-xl print:hidden">
        <div className="mx-auto flex min-w-0 max-w-lg items-center justify-between gap-2 px-4 py-2.5 sm:max-w-3xl lg:max-w-5xl lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            {groupId ? (
              <Link
                to="/cattle"
                aria-label="Back to cattle"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-card/70 text-muted-foreground shadow-sm transition-all hover:bg-card hover:text-foreground active:scale-95"
              ><ArrowLeft size={18} /></Link>
            ) : (
              <Link to="/" aria-label="Back to farm overview" className="shrink-0"><Logo /></Link>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold tracking-tight text-foreground">{group ? group.name : 'Cattle'}</h1>
              <p className="truncate text-xs text-muted-foreground">
                {group ? `${group.headCount} head` : `${liveCount} herd${liveCount === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <SyncStatusIndicator />
            {!groupId && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                aria-label="Add herd"
                className="flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-primary/20 bg-primary/10 text-xs font-semibold text-primary shadow-sm transition-all hover:bg-primary/15 active:scale-95 sm:w-auto sm:px-3"
              >
                <Plus size={16} />
                <span className="hidden sm:inline">Add herd</span>
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-lg space-y-4 px-4 py-4 sm:max-w-3xl lg:max-w-5xl lg:px-8 lg:py-6">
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
          : <CattleList adding={adding} setAdding={setAdding} />}
      </main>
      <BottomNav />
    </div>
  );
}
