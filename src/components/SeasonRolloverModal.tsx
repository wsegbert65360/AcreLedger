import { useState, useEffect, useRef, useCallback } from 'react';

import { AlertTriangle, ArrowRight, History as HistoryIcon, Upload, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';

import { native } from '@/lib/native';
import { assertSupportedBackupVersion, normalizeBackupForRestore } from '@/lib/backupCompatibility';
import { backupCollectionCounts, backupSchema, type BackupData } from '@/lib/backupSchema';
import {
  BACKUP_KEY_TO_TABLE,
  canRestoreFarmBackup,
  isPreSeasonResetBackup,
  PRE_SEASON_RESET_WARNING,
  preSeasonRollbackTables,
  RESTORE_RESURRECT_WARNING,
  RESTORE_ROLE_DENIED,
} from '@/lib/backupRestorePolicy';
import { readPreSeasonSnapshot, type PreSeasonSnapshotRef } from '@/lib/preSeasonSnapshot';
import { usePendingDeletes } from '@/context/useDeletions';
import { useFarm } from '@/store/farmStore';
import {
  clearRolloverDismiss,
  dismissRolloverPrompt,
  getNextRolloverSeason,
  isRolloverDismissed,
} from '@/utils/seasonRollover';

export default function SeasonRolloverModal() {
  const {
    session, activeSeason, rolloverToNewSeason, restoreFromBackup, undoPreSeasonReset, loading,
    initialFetchComplete, fetchError, pendingSyncCount, failedSyncCount, syncQueueLocked, farmRole, farm_id,
  } = useFarm();
  const [open, setOpen] = useState(false);
  const [serverSnapshot, setServerSnapshot] = useState<PreSeasonSnapshotRef | null>(null);
  const [undoConfirmOpen, setUndoConfirmOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreSuccess, setRestoreSuccess] = useState(false);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);
  const [pendingBackup, setPendingBackup] = useState<BackupData | null>(null);
  const [pendingPreSeason, setPendingPreSeason] = useState(false);
  const [switchActiveSeason, setSwitchActiveSeason] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const currentYear = new Date().getFullYear();
  const targetSeason = getNextRolloverSeason(activeSeason, currentYear);
  const userId = session?.user?.id ?? null;
  const busy = loading || restoring;

  const resetFileInput = useCallback(() => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  useEffect(() => {
    const handleManualOpen = () => setOpen(true);
    window.addEventListener('open-rollover', handleManualOpen);
    return () => window.removeEventListener('open-rollover', handleManualOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    setServerSnapshot(readPreSeasonSnapshot(userId, farm_id));
  }, [open, userId, farm_id]);

  useEffect(() => {
    if (activeSeason >= currentYear) return;
    if (targetSeason == null || isRolloverDismissed(userId, targetSeason)) return;
    setOpen(true);
  }, [activeSeason, currentYear, targetSeason, userId]);

  const handleNotNow = () => {
    if (targetSeason != null) dismissRolloverPrompt(userId, targetSeason);
    setOpen(false);
  };

  const handleRollover = async () => {
    if (targetSeason == null) return;
    const success = await rolloverToNewSeason(targetSeason);
    if (success) {
      native.haptic.success();
      clearRolloverDismiss(userId, targetSeason);
      setServerSnapshot(readPreSeasonSnapshot(userId, farm_id));
      setOpen(false);
    } else {
      native.haptic.error();
    }
  };

  const handleUndo = async () => {
    const success = await undoPreSeasonReset();
    setServerSnapshot(readPreSeasonSnapshot(userId, farm_id));
    setUndoConfirmOpen(false);
    if (success) {
      native.haptic.success();
      setOpen(false);
    } else {
      native.haptic.error();
    }
  };

  const deleting = usePendingDeletes();
  const restoreBlocked = !initialFetchComplete || fetchError || pendingSyncCount > 0 || failedSyncCount > 0 || syncQueueLocked || deleting;
  const restoreAllowed = canRestoreFarmBackup(farmRole);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!restoreAllowed) {
      toast.error(RESTORE_ROLE_DENIED);
      resetFileInput();
      return;
    }
    if (restoreBlocked) {
      toast.error('Wait for cloud data and pending changes to finish syncing before restore.');
      resetFileInput();
      return;
    }
    const MAX_BACKUP_SIZE = 50 * 1024 * 1024;
    if (file.size > MAX_BACKUP_SIZE) {
      toast.error('Backup file is too large. Maximum size is 50 MB.');
      resetFileInput();
      return;
    }
    try {
      const data = JSON.parse(await file.text());
      assertSupportedBackupVersion(data?.backupVersion);
      const backup = backupSchema.parse(normalizeBackupForRestore(data));
      const preSeason = isPreSeasonResetBackup(file.name, backup);
      const seasonDiffers = backup.activeSeason !== undefined && backup.activeSeason !== activeSeason;
      setPendingRestoreFile(file);
      setPendingBackup(backup);
      setPendingPreSeason(preSeason);
      setSwitchActiveSeason(preSeason && seasonDiffers);
      setRestoreConfirmOpen(true);
    } catch (err) {
      console.error('Failed to read backup:', err);
      if (err instanceof SyntaxError) {
        toast.error('Invalid backup file — could not parse JSON.');
      } else if (err instanceof Error) {
        toast.error(err.message.startsWith('This backup was made by a newer')
          ? err.message
          : 'Could not read this backup file.');
      } else {
        toast.error('Could not read this backup file.');
      }
      resetFileInput();
    }
  };

  const runRestore = async () => {
    if (!pendingRestoreFile || !pendingBackup) return;

    setRestoring(true);
    try {
      const text = await pendingRestoreFile.text();
      const data = JSON.parse(text);
      const seasonDiffers = pendingBackup.activeSeason !== undefined
        && pendingBackup.activeSeason !== activeSeason;
      const success = await restoreFromBackup(data, {
        switchActiveSeason: seasonDiffers && switchActiveSeason,
        preSeasonReset: pendingPreSeason,
        rollbackTables: pendingPreSeason ? preSeasonRollbackTables(data) : undefined,
      });
      if (success) {
        native.haptic.success();
        setRestoreSuccess(true);
        setTimeout(() => {
          setRestoreSuccess(false);
          setOpen(false);
        }, 2000);
      } else {
        native.haptic.error();
      }
    } catch (err) {
      native.haptic.error();
      console.error('Failed to restore:', err);
      if (err instanceof SyntaxError) {
        toast.error('Invalid backup file — could not parse JSON.');
      } else {
        toast.error('Restore failed. Please try again.');
      }
    } finally {
      setRestoring(false);
      setPendingRestoreFile(null);
      setPendingBackup(null);
      setPendingPreSeason(false);
      setSwitchActiveSeason(false);
      setRestoreConfirmOpen(false);
      resetFileInput();
    }
  };

  const handleRestoreCancel = () => {
    setRestoreConfirmOpen(false);
    setPendingRestoreFile(null);
    setPendingBackup(null);
    setPendingPreSeason(false);
    setSwitchActiveSeason(false);
    resetFileInput();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto max-w-md bg-card border-amber-500/30">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-500">
              <AlertTriangle size={24} />
              {targetSeason == null ? 'Season rollover' : `Season rollover — ${targetSeason}`}
            </DialogTitle>
            <DialogDescription className="font-mono text-xs pt-2">
              Start the new crop year when you are ready. A JSON snapshot downloads first so you can keep a safe copy of your records.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="bg-muted p-3 rounded-lg border border-border/50">
              <div className="flex items-center justify-center gap-4 py-2">
                <div className="text-center">
                  <div className="text-xs text-muted-foreground font-mono">Current active season</div>
                  <div className="text-xl font-bold font-mono opacity-50">{activeSeason}</div>
                </div>
                <ArrowRight className="text-muted-foreground" size={20} />
                <div className="text-center">
                  <div className="text-xs text-amber-500 font-mono">New active season</div>
                  <div className="text-2xl font-bold font-mono text-amber-500">{targetSeason ?? 'At limit'}</div>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold font-mono flex items-center gap-1.5 text-foreground/80">
                <HistoryIcon size={14} />
                What rollover does
              </h4>
              <ul className="text-xs space-y-2 text-muted-foreground font-mono list-disc pl-4">
                <li>
                  <span className="text-foreground">Snapshot download:</span> Saves crop records only. Use Settings for a full backup including cattle, equipment and county assignments.
                </li>
                <li>
                  <span className="text-foreground">Active season update:</span> {targetSeason == null ? 'The active season is already at the latest allowed year.' : `Sets your active season to ${targetSeason} in the cloud and on this device.`}
                </li>
                <li>
                  <span className="text-foreground">Prior-year records:</span> {activeSeason} activity stays in your database; use the season selector in the sidebar to view it.
                </li>
                <li>
                  <span className="text-foreground">New-year dashboard:</span> {targetSeason == null ? (restoreAllowed ? 'No season change is available yet. Restore remains available below.' : 'No season change is available yet.') : `Lists and stats default to ${targetSeason} until you add records for this season. Nothing is deleted.`}
                </li>
              </ul>
            </div>

            <div className="pt-2 border-t border-border/50">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <h4 className="text-xs font-semibold font-mono text-muted-foreground">Restore from backup</h4>
                  <p className="text-xs font-mono text-muted-foreground/70">
                    {!restoreAllowed
                      ? `${RESTORE_ROLE_DENIED} You can still download a backup.`
                      : restoreBlocked
                        ? 'Wait for cloud data and pending changes to finish syncing before restore.'
                        : 'Merges backup rows into your cloud farm, then reloads from the cloud.'}
                  </p>
                </div>
                {restoreAllowed && (
                <div className="relative shrink-0">
                  <input
                    ref={fileInputRef}
                    id="restoreFile"
                    name="restoreFile"
                    type="file"
                    accept=".json"
                    onChange={handleFileSelected}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    disabled={busy || restoreBlocked}
                    aria-label="Upload backup JSON file"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 min-h-[44px] text-xs font-mono gap-1.5 border-dashed"
                    disabled={busy || restoreBlocked}
                    type="button"
                  >
                    {restoring ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : restoreSuccess ? (
                      <CheckCircle2 size={12} className="text-green-500" />
                    ) : (
                      <Upload size={12} />
                    )}
                    {restoring ? 'Restoring…' : restoreSuccess ? 'Done' : 'Upload JSON'}
                  </Button>
                </div>
                )}
              </div>
            </div>

            {serverSnapshot && (
              <div className="space-y-1">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full min-h-[44px] text-xs font-mono"
                  disabled={busy || restoreBlocked}
                  onClick={() => setUndoConfirmOpen(true)}
                >
                  Undo pre-season reset
                </Button>
                <p className="text-xs font-mono text-muted-foreground/70">
                  Puts the active season back to {serverSnapshot.fromSeason} using the latest reset stored for this farm.
                </p>
              </div>
            )}
          </div>

          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              variant="ghost"
              onClick={handleNotNow}
              className="text-xs font-mono min-h-[44px]"
              disabled={busy}
            >
              Not now
            </Button>
            <Button
              onClick={handleRollover}
              disabled={busy || restoreBlocked || targetSeason == null}
              className="bg-amber-500 text-amber-950 hover:bg-amber-600 font-bold min-w-[140px] min-h-[44px]"
            >
              {loading ? (
                <>
                  <Loader2 size={16} className="mr-2 animate-spin" />
                  Rolling over…
                </>
              ) : (
                targetSeason == null ? 'Latest season active' : `Start ${targetSeason} season`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={restoreConfirmOpen} onOpenChange={(next) => { if (!next) handleRestoreCancel(); }}>
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto bg-card border-amber-500/30 max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Restore backup?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="text-muted-foreground font-mono text-xs space-y-2">
                {pendingRestoreFile && (
                  <p>
                    <span className="text-foreground">{pendingRestoreFile.name}</span>
                    {pendingBackup?.backupDate ? ` · ${pendingBackup.backupDate.slice(0, 10)}` : ''}
                    {pendingBackup?.activeSeason != null ? ` · season ${pendingBackup.activeSeason}` : ''}
                  </p>
                )}
                {pendingBackup && (
                  <ul className="max-h-40 overflow-y-auto space-y-0.5">
                    {backupCollectionCounts(pendingBackup).filter(({ key }) => !pendingPreSeason || key in BACKUP_KEY_TO_TABLE).map(({ key, label, count }) => (
                      <li key={key} className="flex justify-between gap-3">
                        <span>{label}</span>
                        <span className="text-foreground">{count}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {!pendingPreSeason && <p>{RESTORE_RESURRECT_WARNING}</p>}
                {pendingPreSeason && (
                  <p className="text-amber-700 dark:text-amber-400">{PRE_SEASON_RESET_WARNING}</p>
                )}
                {pendingBackup?.activeSeason != null && pendingBackup.activeSeason !== activeSeason && (
                  <label className="flex items-start gap-2 text-foreground pt-1">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4"
                      checked={switchActiveSeason}
                      onChange={(event) => setSwitchActiveSeason(event.target.checked)}
                    />
                    <span>
                      Backup season {pendingBackup.activeSeason} differs from current {activeSeason} — also switch active season?
                    </span>
                  </label>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              className="touch-target border-border text-muted-foreground min-h-[44px]"
              disabled={restoring}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void runRestore();
              }}
              className="touch-target bg-amber-500 text-amber-950 hover:bg-amber-600 min-h-[44px]"
              disabled={restoring}
            >
              {restoring ? 'Restoring…' : 'Restore backup'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={undoConfirmOpen} onOpenChange={setUndoConfirmOpen}>
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto bg-card border-amber-500/30 max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Undo pre-season reset?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground font-mono text-xs">
              This puts the active season back to {serverSnapshot?.fromSeason ?? 'the previous year'} and rolls the records from that reset back to the snapshot. New crop records are hidden. Cattle, equipment and county assignments stay unchanged. On a free farm, Pro data is left as it is. Uploading a backup file is a separate Pro restore.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="touch-target border-border text-muted-foreground min-h-[44px]" disabled={busy}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void handleUndo();
              }}
              className="touch-target bg-amber-500 text-amber-950 hover:bg-amber-600 min-h-[44px]"
              disabled={busy}
            >
              Undo reset
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
