import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Copy, KeyRound, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ENTITLEMENT_COPY } from '@/copy/entitlements';
import {
  createFarmApiKey,
  getFarmApiKey,
  regenerateFarmApiKey,
  revokeFarmApiKey,
  type CreatedFarmApiKey,
  type FarmApiKeyMetadata,
  type FarmApiKeyStatus,
} from '@/lib/apiKeys';
import { isNativePlatform } from '@/lib/native';
import { useFarm } from '@/store/farmStore';

const DEFAULT_LABEL = 'Read-Only API Key';
const MAX_LABEL_LENGTH = 100;
const OPENAPI_PATH = '/api/v1/openapi.json';
// Keep the www: the bare domain redirects, and many programs drop the key on a redirect.
const API_ADDRESS = 'https://www.acreledger.app/api/v1';
const REVEAL_WARNING = "Copy this key now. You won't be able to see it again. If you lose it, replace it with a new one.";

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function toMetadata(created: CreatedFarmApiKey): FarmApiKeyMetadata {
  return {
    id: created.id,
    key_prefix: created.key_prefix,
    label: created.label,
    created_at: created.created_at,
    last_used_at: created.last_used_at,
  };
}

function KeyDetails({ apiKey }: { apiKey: FarmApiKeyMetadata }) {
  return (
    <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
      <div className="space-y-1">
        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Label</dt>
        <dd className="break-words text-foreground">{apiKey.label}</dd>
      </div>
      <div className="space-y-1">
        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Key prefix</dt>
        <dd className="break-all font-mono text-foreground">{apiKey.key_prefix}</dd>
      </div>
      <div className="space-y-1">
        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Created</dt>
        <dd className="text-foreground">
          <time dateTime={apiKey.created_at}>{formatTimestamp(apiKey.created_at)}</time>
        </dd>
      </div>
      <div className="space-y-1">
        <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Last used</dt>
        <dd className="text-foreground">
          {apiKey.last_used_at
            ? <time dateTime={apiKey.last_used_at}>{formatTimestamp(apiKey.last_used_at)}</time>
            : 'Never used'}
        </dd>
      </div>
    </dl>
  );
}

function ApiAddress({ onCopy }: { onCopy: () => void }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">API address</p>
      <div className="flex items-center gap-2">
        <code
          data-testid="api-address"
          className="block min-w-0 flex-1 select-all break-all rounded-md border border-input bg-muted px-3 py-3 font-mono text-sm text-foreground"
        >
          {API_ADDRESS}
        </code>
        <Button
          type="button"
          variant="outline"
          className="h-11 w-11 shrink-0 p-0"
          aria-label="Copy API address"
          onClick={onCopy}
        >
          <Copy size={16} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function DeveloperReference() {
  // The iOS app is served from the device, so a relative path would not reach the server.
  const openApiUrl = isNativePlatform() ? `https://www.acreledger.app${OPENAPI_PATH}` : OPENAPI_PATH;
  return (
    <div className="space-y-2 border-t border-border/10 pt-4">
      <p className="font-mono text-xs leading-relaxed text-muted-foreground">
        GET-only. Authorization: Bearer {'<key>'}. Rate limits: 60 req/min, 2,000 req/day.
      </p>
      <a
        href={openApiUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center text-xs font-medium text-primary underline-offset-4 hover:underline"
      >
        Setup guide for programmers
      </a>
    </div>
  );
}

export default function ApiKeysManager() {
  const { farmRole, session } = useFarm();
  const userId = session?.user?.id ?? null;
  const isOwner = farmRole === 'owner';

  const [status, setStatus] = useState<FarmApiKeyStatus | null>(null);
  const [loading, setLoading] = useState(isOwner && Boolean(userId));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [label, setLabel] = useState(DEFAULT_LABEL);
  const [busy, setBusy] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  // Plaintext is held only until the reveal dialog is dismissed.
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!isOwner || !userId) {
      setStatus(null);
      setLoading(false);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setStatus(null);

    getFarmApiKey()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Failed to load farm API key', error);
        setLoadError('Could not check your key. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOwner, userId, reloadToken]);

  if (!isOwner) return null;

  const showProBadge = status != null && !status.is_pro;
  const activeKey = status?.active_key ?? null;

  const dismissReveal = () => setRevealedKey(null);

  const applyCreatedKey = (created: CreatedFarmApiKey) => {
    setStatus((current) => ({
      is_pro: current?.is_pro ?? true,
      active_key: toMetadata(created),
    }));
    if (created.key) setRevealedKey(created.key);
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    const trimmed = label.trim();
    if (trimmed.length > MAX_LABEL_LENGTH) return;

    busyRef.current = true;
    setBusy(true);
    try {
      const created = await createFarmApiKey(trimmed.length > 0 ? trimmed : undefined);
      applyCreatedKey(created);
    } catch (error) {
      console.error('Failed to create API key', error);
      toast.error('Could not create the key. Please try again.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleRegenerate = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const created = await regenerateFarmApiKey();
      applyCreatedKey(created);
      setConfirmRegenerate(false);
    } catch (error) {
      console.error('Failed to regenerate API key', error);
      toast.error('Could not replace the key. Please try again.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await revokeFarmApiKey();
      setStatus((current) => (current ? { ...current, active_key: null } : current));
      setRevealedKey(null);
      setConfirmRevoke(false);
      toast.success('Key shut off.');
    } catch (error) {
      console.error('Failed to revoke API key', error);
      toast.error('Could not shut off the key. Please try again.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const copyText = async (text: string, copied: string, failed: string) => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard is unavailable');
      }
      await navigator.clipboard.writeText(text);
      toast.success(copied);
    } catch (error) {
      console.error('Failed to copy from API key settings', error);
      toast.error(failed);
    }
  };

  const copyAddress = () => {
    void copyText(API_ADDRESS, 'Address copied.', 'Could not copy the address. Select it and copy it yourself.');
  };

  const copyKey = (key: string) => {
    void copyText(key, 'Key copied.', 'Could not copy the key. Select it and copy it yourself.');
  };

  const copyAddressAndKey = (key: string) => {
    void copyText(
      `API address: ${API_ADDRESS}\nAPI key: ${key}`,
      'Address and key copied.',
      'Could not copy them. Select each one and copy it yourself.',
    );
  };

  return (
    <>
      <Card className="border-border/30" data-testid="api-keys-manager">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between gap-2 text-lg text-foreground">
            <span className="flex items-center gap-2">
              <KeyRound size={18} className="text-primary" aria-hidden="true" />
              Share your records with another program
            </span>
            {showProBadge && (
              <Badge variant="outline" className="rounded-full font-medium">Pro</Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-foreground">
            A key lets another program, like your accountant's or crop advisor's software, read your farm's records. It can't change anything.
          </p>
          <p className="text-sm text-muted-foreground">
            Treat it like a password. Anyone who has it can see your records, so only give it to someone you trust. You can shut it off here any time.
          </p>
          {!userId && (
            <p className="text-sm text-muted-foreground">Sign in to manage your key.</p>
          )}

          {userId && loading && (
            <p className="text-sm text-muted-foreground">Loading your key…</p>
          )}

          {userId && !loading && loadError && (
            <div className="space-y-3">
              <p className="text-sm text-destructive">{loadError}</p>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setReloadToken((token) => token + 1)}
              >
                Try again
              </Button>
            </div>
          )}

          {userId && !loading && !loadError && status && !status.is_pro && (
            <div className="space-y-4">
              <p className="text-sm text-foreground">
                {ENTITLEMENT_COPY.apiKeysLocked}
              </p>
              {activeKey && (
                <div className="space-y-3 rounded-lg border border-border/40 p-3">
                  <p className="text-sm text-muted-foreground">
                    This farm still has an active key from a previous Pro plan. Shut it off to stop access.
                  </p>
                  <KeyDetails apiKey={activeKey} />
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full border-destructive/20 text-destructive hover:bg-destructive/10"
                    onClick={() => setConfirmRevoke(true)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    Shut off key
                  </Button>
                </div>
              )}
            </div>
          )}

          {userId && !loading && !loadError && status?.is_pro && !activeKey && (
            <form onSubmit={(event) => { void handleCreate(event); }} className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="api-key-label" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Label
                </label>
                <Input
                  id="api-key-label"
                  name="apiKeyLabel"
                  type="text"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  maxLength={MAX_LABEL_LENGTH}
                  placeholder={DEFAULT_LABEL}
                  autoComplete="off"
                  className="bg-background"
                />
                <p className="text-xs text-muted-foreground">Optional. Up to 100 characters.</p>
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? 'Creating…' : 'Create key'}
              </Button>
            </form>
          )}

          {userId && !loading && !loadError && status?.is_pro && activeKey && (
            <div className="space-y-4">
              <KeyDetails apiKey={activeKey} />
              <ApiAddress onCopy={copyAddress} />
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:flex-1"
                  onClick={() => setConfirmRegenerate(true)}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  Replace key
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full border-destructive/20 text-destructive hover:bg-destructive/10 sm:flex-1"
                  onClick={() => setConfirmRevoke(true)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  Shut off key
                </Button>
              </div>
            </div>
          )}

          <DeveloperReference />
        </CardContent>
      </Card>

      {revealedKey && (
        <Dialog open onOpenChange={(open) => { if (!open) dismissReveal(); }}>
          <DialogContent onInteractOutside={(event) => event.preventDefault()} className="max-w-sm border-border bg-card">
            <DialogHeader>
              <DialogTitle className="text-foreground">Your new key</DialogTitle>
              <DialogDescription className="text-sm font-medium text-destructive">
                {REVEAL_WARNING}
              </DialogDescription>
            </DialogHeader>
            <ApiAddress onCopy={copyAddress} />
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">API key</p>
              <div className="flex items-center gap-2">
                <code
                  data-testid="revealed-api-key"
                  className="block min-w-0 flex-1 select-all break-all rounded-md border border-input bg-muted px-3 py-3 font-mono text-sm text-foreground"
                >
                  {revealedKey}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-11 shrink-0 p-0"
                  aria-label="Copy API key"
                  onClick={() => copyKey(revealedKey)}
                >
                  <Copy size={16} aria-hidden="true" />
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Button type="button" className="h-11 w-full" onClick={() => copyAddressAndKey(revealedKey)}>
                <Copy size={16} aria-hidden="true" />
                Copy address and key
              </Button>
              <Button type="button" variant="outline" className="h-11 w-full" onClick={dismissReveal}>
                Done
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <AlertDialog open={confirmRegenerate} onOpenChange={setConfirmRegenerate}>
        <AlertDialogContent className="max-w-sm border-destructive/30 bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Replace this key?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              The old key stops working right away. Any program using it will need the new one.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="touch-target" disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="touch-target bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void handleRegenerate();
              }}
            >
              {busy ? 'Replacing…' : 'Replace key'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmRevoke} onOpenChange={setConfirmRevoke}>
        <AlertDialogContent className="max-w-sm border-destructive/30 bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Shut off this key?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Any program using this key will stop getting your records right away.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="touch-target" disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="touch-target bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void handleRevoke();
              }}
            >
              {busy ? 'Shutting off…' : 'Shut off key'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
