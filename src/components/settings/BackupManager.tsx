import { useState } from 'react';
import { toLocalIsoDate } from '@/utils/dates';
import { usePendingDeletes } from '@/context/useDeletions';
import { useFarm } from '@/store/farmStore';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Database, Download, Clock, AlertCircle, CalendarDays } from 'lucide-react';
import { toast } from 'sonner';
import { exportDataAsJson } from '@/utils/backup';
import { openSeasonRolloverModal } from '@/utils/seasonRollover';
import { CURRENT_BACKUP_VERSION } from '@/lib/backupCompatibility';
import { backupSchema } from '@/lib/backupSchema';
import { canRestoreFarmBackup, RESTORE_ROLE_DENIED } from '@/lib/backupRestorePolicy';

const LAST_BACKUP_KEY = 'acreledger_last_backup';

function loadLastBackup(): Date | null {
  try {
    const raw = localStorage.getItem(LAST_BACKUP_KEY);
    return raw ? new Date(raw) : null;
  } catch { return null; }
}

function saveLastBackup(): void {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString());
  } catch { /* ignore */ }
}

function formatLastBackup(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.floor(diffMs / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays} days ago`;
}

export default function BackupManager() {
  const {
    fields,
    bins,
    pendingSyncCount, failedSyncCount,
    plantRecords,
    sprayRecords,
    harvestRecords,
    hayHarvestRecords,
    customSprayRecords,
    fertilizerApplications,
    tillageRecords,
    grainMovements,
    savedSeeds,
    fertilizerRecipes,
    sprayRecipes,
    fsaTracts,
    cluAssignments,
    countyAssignments,
    workRequests,
    equipment,
    maintenanceSchedules,
    maintenanceLogs,
    cattleGroups,
    cattleMoves,
    cattleEvents,
    cattleTreatments,
    countyLoadFailed,
    runsCattle,
    activeSeason,
    initialFetchComplete,
    fetchError,
    equipmentLoadFailed,
    cattleLoadFailed,
    dataLoadSource,
    dataLoadedAt,
    farmRole,
    syncQueueReadFailed,
  } = useFarm();
  const [backingUp, setBackingUp] = useState(false);
  const [lastBackup, setLastBackup] = useState<Date | null>(loadLastBackup);

  const activeCounties = (countyAssignments ?? []).filter(row => !row.deletedAt);
  const cattleCount = (cattleGroups?.length ?? 0) + (cattleMoves?.length ?? 0)
    + (cattleEvents?.length ?? 0) + (cattleTreatments?.length ?? 0);
  const recordCount =
    (fields?.length ?? 0) +
    (bins?.length ?? 0) +
    (plantRecords?.length ?? 0) +
    (sprayRecords?.length ?? 0) +
    (harvestRecords?.length ?? 0) +
    (hayHarvestRecords?.length ?? 0) +
    (customSprayRecords?.length ?? 0) +
    (fertilizerApplications?.length ?? 0) +
    (tillageRecords?.length ?? 0) +
    (grainMovements?.length ?? 0) +
    (savedSeeds?.length ?? 0) +
    (fertilizerRecipes?.length ?? 0) +
    (sprayRecipes?.length ?? 0) +
    (fsaTracts?.length ?? 0) +
    (cluAssignments?.length ?? 0) +
    (workRequests?.length ?? 0) +
    (equipment?.length ?? 0) +
    (maintenanceSchedules?.length ?? 0) +
    (maintenanceLogs?.length ?? 0) +
    activeCounties.length + cattleCount;

  const hasData = recordCount > 0;
  const backupIsStale = lastBackup
    ? Date.now() - lastBackup.getTime() > 7 * 86_400_000
    : false;

  const deleting = usePendingDeletes();
  const backupBlocked = !initialFetchComplete || deleting;
  const restoreAllowed = canRestoreFarmBackup(farmRole);
  // An unreadable offline queue may hold changes the cloud snapshot lacks.
  const backupWarned = pendingSyncCount > 0 || failedSyncCount > 0 || fetchError || equipmentLoadFailed || cattleLoadFailed || countyLoadFailed || syncQueueReadFailed;
  const backupSource: 'cloud' | 'cache' = (!initialFetchComplete || backupWarned)
    ? 'cache'
    : (dataLoadSource ?? 'cloud');

  const handleBackup = async () => {
    if (!hasData) {
      toast.warning('Nothing to back up yet — add some records first.');
      return;
    }
    if (backupBlocked) {
      toast.error('Wait for farm records to finish loading before backing up.');
      return;
    }
    if (backupWarned) {
      toast.warning('Some records failed to load from the cloud. This backup is marked as a cache copy and may be incomplete.');
    }

    setBackingUp(true);
    try {
      const backupData = {
        backupVersion: CURRENT_BACKUP_VERSION,
        fields,
        bins,
        plantRecords,
        sprayRecords,
        harvestRecords,
        hayHarvestRecords,
        customSprayRecords,
        fertilizerApplications,
        tillageRecords,
        grainMovements,
        savedSeeds,
        fertilizerRecipes,
        sprayRecipes,
        fsaTracts,
        cluAssignments,
        // Manual county splits live only here; a re-lookup cannot recreate them.
        countyAssignments: activeCounties,
        workRequests,
        equipment,
        maintenanceSchedules,
        maintenanceLogs,
        cattleGroups,
        cattleMoves,
        cattleEvents,
        cattleTreatments,
        activeSeason,
        backupDate: new Date().toISOString(),
        source: backupSource,
        loadedAt: dataLoadedAt ?? new Date().toISOString(),
      };
      const filename = `acreledger-backup-${toLocalIsoDate(Date.now())}.json`;

      const validatedBackup = backupSchema.parse(backupData);
      const success = await exportDataAsJson(validatedBackup, filename);

      if (!success) {
        throw new Error('Export returned unsuccessful');
      }

      const now = new Date();
      saveLastBackup();
      setLastBackup(now);
      toast.success('Backup downloaded successfully.');
    } catch (error) {
      // Surface to error monitoring in production (e.g. Sentry.captureException(error))
      console.error('Backup error:', error);
      toast.error('Failed to create backup — please try again.');
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <Card className="border-border/30">
      <CardHeader className="pb-3">
        <CardTitle className="text-foreground text-lg flex items-center gap-2">
          <Database size={18} className="text-primary" />
          Backup Data
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground font-mono">
          Download a JSON backup of all your farm records. Keep a copy somewhere safe.
        </p>

        {/* Record summary */}
        {hasData ? (
          <div className="rounded-lg bg-muted border border-border px-3 py-2 font-mono text-xs text-muted-foreground space-y-1">
            <div className="flex justify-between">
              <span>Fields</span><span className="text-foreground">{fields?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Bins</span><span className="text-foreground">{bins?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Plant Records</span><span className="text-foreground">{plantRecords?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Spray Records</span><span className="text-foreground">{sprayRecords?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Custom Spray Records</span><span>{customSprayRecords?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Harvest Records</span><span className="text-foreground">{harvestRecords?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Hay Records</span><span className="text-foreground">{hayHarvestRecords?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Fertilizer Applications</span><span className="text-foreground">{fertilizerApplications?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Grain Movements</span><span className="text-foreground">{grainMovements?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Saved Seeds</span><span className="text-foreground">{savedSeeds?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Spray Recipes</span><span className="text-foreground">{sprayRecipes?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Fertilizer Recipes</span><span className="text-foreground">{fertilizerRecipes?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Tillage Records</span><span className="text-foreground">{tillageRecords?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>FSA Tracts</span><span className="text-foreground">{fsaTracts?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>CLU Assignments</span><span className="text-foreground">{cluAssignments?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Work Requests</span><span className="text-foreground">{workRequests?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Equipment</span><span className="text-foreground">{equipment?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Maintenance Tasks</span><span className="text-foreground">{maintenanceSchedules?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>Service & Repairs</span><span className="text-foreground">{maintenanceLogs?.length ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span>County assignments</span><span>{activeCounties.length}</span>
            </div>
            {(runsCattle || cattleCount > 0) && <>
              <div className="flex justify-between">
                <span>Cattle treatments</span><span>{cattleTreatments?.length ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Cattle Groups</span><span className="text-foreground">{cattleGroups?.length ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Cattle Moves</span><span className="text-foreground">{cattleMoves?.length ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Cattle Events</span><span className="text-foreground">{cattleEvents?.length ?? 0}</span>
              </div>
            </>}
            <div className="flex justify-between pt-1 border-t border-border font-bold">
              <span>Total Records</span><span className="text-foreground">{recordCount}</span>
            </div>
          </div>
        ) : (
          <div className="rounded-lg bg-muted border border-border px-3 py-2 font-mono text-xs text-muted-foreground text-center">
            No records yet — nothing to back up.
          </div>
        )}

        {runsCattle === false && (
          <p className="text-xs text-muted-foreground">Cattle tracking is off. Turn it on and sync before backing up if you have cattle records to include.</p>
        )}

        {/* Last backup + staleness warning */}
        <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <Clock size={12} />
            <span>Last backup: {lastBackup ? formatLastBackup(lastBackup) : 'Never'}</span>
          </div>
          {(backupIsStale || !lastBackup) && hasData && (
            <div className="flex items-center gap-1 text-amber-500 dark:text-amber-400">
              <AlertCircle size={12} />
              <span>{!lastBackup ? 'No backup on file' : 'Backup overdue'}</span>
            </div>
          )}
        </div>

        {(backupBlocked || backupWarned) && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 font-mono text-xs text-amber-700 dark:text-amber-400">
            {deleting ? 'Wait for pending deletions to finish or tap Undo.' : backupBlocked
              ? 'Wait for farm records to finish loading before backing up.'
              : countyLoadFailed
                ? 'County assignments did not fully load. A backup may omit manual splits.'
              : equipmentLoadFailed
                ? 'Equipment records did not load. A backup now may omit current equipment.'
                : cattleLoadFailed
                  ? 'Cattle records did not fully load. A backup now may omit current cattle data.'
                : 'Some records failed to load from the cloud. A backup now is a cache copy and may be incomplete.'}
          </div>
        )}

        <Button
          onClick={handleBackup}
          disabled={backingUp || !hasData || backupBlocked}
          variant="outline"
          className="w-full"
        >
          {backingUp ? (
            'Preparing Download...'
          ) : (
            <>
              <Download size={16} className="mr-2" />
              Download Backup JSON
            </>
          )}
        </Button>

        <Button
          type="button"
          onClick={openSeasonRolloverModal}
          variant="outline"
          className="w-full min-h-[44px]"
        >
          <CalendarDays size={16} className="mr-2" />
          {restoreAllowed ? 'Season rollover and restore' : 'Season rollover'}
        </Button>
        {!restoreAllowed && (
          <p className="text-xs font-mono text-muted-foreground">
            {RESTORE_ROLE_DENIED} You can still download a backup.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
