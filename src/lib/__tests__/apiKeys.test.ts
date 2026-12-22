import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc, from },
}));

import {
  createFarmApiKey,
  getFarmApiKey,
  regenerateFarmApiKey,
  revokeFarmApiKey,
} from '../apiKeys';

const created = {
  id: 'key-1',
  key: 'al_ro_FULLSECRET',
  key_prefix: 'al_ro_FULLSECR',
  label: 'Read-Only API Key',
  created_at: '2026-12-22T00:00:00.000Z',
  last_used_at: null,
};

describe('apiKeys client', () => {
  beforeEach(() => {
    rpc.mockReset();
    from.mockReset();
  });

  it('loads status through get_farm_api_key only', async () => {
    const status = { is_pro: true, active_key: null };
    rpc.mockResolvedValue({ data: status, error: null });

    await expect(getFarmApiKey()).resolves.toEqual(status);
    expect(rpc).toHaveBeenCalledWith('get_farm_api_key');
    expect(from).not.toHaveBeenCalled();
  });

  it('creates and regenerates through the owner RPCs', async () => {
    rpc.mockResolvedValue({ data: created, error: null });

    await expect(createFarmApiKey('Harvest feed')).resolves.toEqual(created);
    expect(rpc).toHaveBeenCalledWith('create_farm_api_key', { p_label: 'Harvest feed' });

    await expect(regenerateFarmApiKey()).resolves.toEqual(created);
    expect(rpc).toHaveBeenCalledWith('regenerate_farm_api_key', { p_label: undefined });
    expect(from).not.toHaveBeenCalled();
  });

  it('revokes through revoke_farm_api_key and surfaces RPC errors', async () => {
    rpc.mockResolvedValueOnce({ data: { revoked: true }, error: null });
    await expect(revokeFarmApiKey()).resolves.toEqual({ revoked: true });
    expect(rpc).toHaveBeenCalledWith('revoke_farm_api_key');

    const error = { message: 'not owner' };
    rpc.mockResolvedValueOnce({ data: null, error });
    await expect(getFarmApiKey()).rejects.toBe(error);
    expect(from).not.toHaveBeenCalled();
  });
});
