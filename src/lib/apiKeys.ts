import { supabase } from '@/lib/supabase';

/**
 * Owner management for the farm read-only API key.
 * Calls the owner RPCs only. Never queries `api_keys_private` or any other table.
 */

export interface FarmApiKeyMetadata {
  id: string;
  key_prefix: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
}

export interface FarmApiKeyStatus {
  is_pro: boolean;
  active_key: FarmApiKeyMetadata | null;
}

export interface CreatedFarmApiKey extends FarmApiKeyMetadata {
  key: string;
}

interface RpcError {
  message: string;
}

function unwrap<T>(data: T | null, error: RpcError | null, rpcName: string): T {
  if (error) throw error;
  if (data == null) throw new Error(`${rpcName} returned no data`);
  return data;
}

export async function getFarmApiKey(): Promise<FarmApiKeyStatus> {
  const { data, error } = await supabase.rpc('get_farm_api_key');
  return unwrap(data as FarmApiKeyStatus | null, error, 'get_farm_api_key');
}

export async function createFarmApiKey(label?: string): Promise<CreatedFarmApiKey> {
  const { data, error } = await supabase.rpc('create_farm_api_key', { p_label: label });
  return unwrap(data as CreatedFarmApiKey | null, error, 'create_farm_api_key');
}

export async function regenerateFarmApiKey(label?: string): Promise<CreatedFarmApiKey> {
  const { data, error } = await supabase.rpc('regenerate_farm_api_key', { p_label: label });
  return unwrap(data as CreatedFarmApiKey | null, error, 'regenerate_farm_api_key');
}

export async function revokeFarmApiKey(): Promise<{ revoked: boolean }> {
  const { data, error } = await supabase.rpc('revoke_farm_api_key');
  return unwrap(data as { revoked: boolean } | null, error, 'revoke_farm_api_key');
}
