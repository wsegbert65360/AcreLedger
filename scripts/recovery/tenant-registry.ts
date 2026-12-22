export type OwnershipKind =
  | "root"
  | "direct"
  | "user"
  | "indirect"
  | "global"
  | "derived";

export interface TenantTable {
  schema: string;
  table: string;
  ownership: OwnershipKind;
  farmColumn?: string;
  userColumn?: string;
  /** Additional user-referencing columns remapped during Auth-user recovery. */
  userColumns?: string[];
  via?: {
    schema: string;
    table: string;
    localColumn: string;
    parentColumn: string;
    parentFarmColumn?: string;
  };
  hasDeletedAt: boolean;
  restoreOrder: number;
  primaryKeys: string[];
  conflictKeys?: string[];
  includeInTenantBundle: boolean;
  /** Skip during apply-tenant-recovery even if the bundle still contains the table. */
  excludeFromApply?: boolean;
  excludeFromApplyReason?: string;
  notes: string;
}

export const TENANT_REGISTRY_VERSION = 6;

export function userIdColumns(entry: TenantTable): string[] {
  if (entry.userColumns && entry.userColumns.length > 0) return entry.userColumns;
  return entry.userColumn ? [entry.userColumn] : [];
}

export const TENANT_REGISTRY: TenantTable[] = [
  {
    schema: "trial_private",
    table: "identity_salt",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["singleton"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "private trial salt must never be rotated by tenant recovery",
    notes: "Secret installation salt. Preserve with claims in full-project recovery only; never include in customer or tenant exports.",
  },
  {
    schema: "public",
    table: "trial_claims",
    ownership: "direct",
    farmColumn: "farm_id",
    userColumn: "user_id",
    hasDeletedAt: false,
    restoreOrder: 30,
    primaryKeys: ["identity_hash"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "billing trial claims require operator reconciliation",
    notes: "Permanent salted-identity trial ledger; nullable user_id survives account deletion. Preserve in full-project backups; never reset through tenant or customer restore.",
  },
  {
    schema: "public",
    table: "farms",
    ownership: "root",
    farmColumn: "id",
    hasDeletedAt: true,
    restoreOrder: 10,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Authoritative tenant key. public.farms.id is farm_id everywhere else.",
  },
  {
    schema: "public",
    table: "profiles",
    ownership: "user",
    farmColumn: "farm_id",
    userColumn: "id",
    hasDeletedAt: false,
    restoreOrder: 20,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Security boundary. Maps auth.users.id to farm_id. Selective recovery must not reassign another farm's profile.",
  },
  {
    schema: "public",
    table: "fields",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Farm-owned field rows, including season-keyed crop plans and soft-deleted tombstones.",
  },
  {
    schema: "public",
    table: "farm_rainfall_slots",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: false,
    restoreOrder: 31,
    primaryKeys: ["farm_id", "slot"],
    includeInTenantBundle: true,
    notes: "Locked rainfall slots. Restore after fields. Not recomputed from current field age after a slot has been refilled.",
  },
  {
    schema: "public",
    table: "pre_season_reset_snapshots",
    ownership: "direct",
    farmColumn: "farm_id",
    userColumn: "user_id",
    hasDeletedAt: true,
    restoreOrder: 32,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "server-built pre-season undo snapshot; not a customer backup and clients have no grants",
    notes: "Server-side pre-season undo snapshot, not a customer backup. Soft-deleted when a newer snapshot replaces it. Never hard-deleted.",
  },
  {
    schema: "public",
    table: "bins",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Grain bins. Inventory is season-independent physical state.",
  },
  {
    schema: "public",
    table: "saved_seeds",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "User-managed seed reference data.",
  },
  {
    schema: "public",
    table: "fertilizer_recipes",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "User-managed fertilizer recipes.",
  },
  {
    schema: "public",
    table: "spray_recipes",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "User-managed spray recipes.",
  },
  {
    schema: "public",
    table: "fsa_tract_imports",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 30,
    primaryKeys: ["id"],
    conflictKeys: ["farm_id", "tract_key"],
    includeInTenantBundle: true,
    notes: "Restore with upsert on (farm_id, tract_key). Do not convert to a plain insert.",
  },
  {
    schema: "weather_proxy_private",
    table: "farm_daily_usage",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: false,
    restoreOrder: 30,
    primaryKeys: ["farm_id", "day"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "Daily weather quota counters are operational state.",
    notes: "Leave current usage intact during tenant recovery.",
  },
  {
    schema: "public",
    table: "entitlement_shadow_log",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: false,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "operational — shadow-mode entitlement log, not customer data",
    notes: "Service-only log of would-be Pro denials in shadow mode. Not restored; delete with the farm.",
  },
  {
    schema: "api_keys_private",
    table: "farm_api_keys",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: false,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "API key state; the owner creates a new key after recovery",
    notes: "Hashed read-only API keys. Never restore: an old copy could bring a revoked key back. Farm FK is RESTRICT; delete with the farm, after request_log and rate_limits.",
  },
  {
    schema: "api_keys_private",
    table: "request_log",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: false,
    restoreOrder: 31,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "API key state; the owner creates a new key after recovery",
    notes: "API request metadata, 30-day retention. Not restored; delete before farm_api_keys.",
  },
  {
    schema: "api_keys_private",
    table: "rate_limits",
    ownership: "indirect",
    via: {
      schema: "api_keys_private",
      table: "farm_api_keys",
      localColumn: "key_id",
      parentColumn: "id",
      parentFarmColumn: "farm_id",
    },
    hasDeletedAt: false,
    restoreOrder: 31,
    primaryKeys: ["key_id", "bucket_type", "bucket_start"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "API key state; the owner creates a new key after recovery",
    notes: "API rate-limit counters, owned through farm_api_keys. Not restored; delete before farm_api_keys.",
  },
  {
    schema: "public",
    table: "farm_comps",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "billing — reconcile with service-managed comp grants",
    notes: "Service-managed complimentary grants. Excluded from tenant restore; reconcile separately with the owner.",
  },
  {
    schema: "public",
    table: "billing_audit_log",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: false,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "billing — service-managed audit log, reconcile with farm_comps",
    notes: "Service-managed farm_comps insert/update/soft-delete audit. Excluded from tenant restore.",
  },
  {
    schema: "public",
    table: "farm_subscriptions",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 30,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "billing — reconcile from Stripe",
    notes: "Stripe entitlement mirror. Never apply from a tenant bundle; recreate billing in Stripe separately.",
  },
  {
    schema: "public",
    table: "field_clu_assignments",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 40,
    primaryKeys: ["id"],
    conflictKeys: ["farm_id", "tract_key", "clu_number"],
    includeInTenantBundle: true,
    notes: "Restore with upsert on (farm_id, tract_key, clu_number).",
  },
  {
    schema: "public",
    table: "plant_records",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 40,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Planting records, including FSA status fields.",
  },
  {
    schema: "public",
    table: "spray_records",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 40,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Compliance spray logs. Owner backup keeps embedded base64 attachments.",
  },
  {
    schema: "public",
    table: "custom_spray_records",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 40,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Outside-party spray log, not the compliance spray record.",
  },
  {
    schema: "public",
    table: "fertilizer_applications",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 40,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Fertilizer applications.",
  },
  {
    schema: "public",
    table: "tillage_records",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 40,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Tillage records.",
  },
  {
    schema: "public",
    table: "harvest_records",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 40,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Grain harvests. Linked grain movements restore after this table.",
  },
  {
    schema: "public",
    table: "hay_harvest_records",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 40,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Hay harvests.",
  },
  {
    schema: "public",
    table: "work_requests",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 40,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Outbound applicator work requests.",
  },
  {
    schema: "public",
    table: "equipment",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 42,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Farm machines. Continuous physical state, not season-scoped.",
  },
  {
    schema: "public",
    table: "maintenance_schedules",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 43,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Recurring maintenance tasks. Restore after equipment.",
  },
  {
    schema: "public",
    table: "maintenance_logs",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 44,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Service and repair history. Restore after schedules.",
  },
  {
    schema: "public",
    table: "cattle_groups",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 42,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Herd groups and current pasture state. Restore after fields.",
  },
  {
    schema: "public",
    table: "cattle_moves",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 43,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Pasture movement history. Restore after cattle groups and fields.",
  },
  {
    schema: "public",
    table: "cattle_events",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 43,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Count-based cattle event history. Restore after cattle groups.",
  },
  {
    schema: "public",
    table: "cattle_treatments",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 44,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Treatment and vaccine records (withdrawal_until is generated). Restore after cattle groups.",
  },
  {
    schema: "public",
    table: "county_assignments",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 42,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Physical county per field or CLU (geometry or manual correction). Restore after fields.",
  },
  {
    schema: "public",
    table: "county_assignment_history",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 43,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Server-recorded county changes, independent of crop rollover.",
  },
  {
    schema: "public",
    table: "county_boundaries",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["dataset_version", "fips"],
    includeInTenantBundle: false,
    excludeFromApply: true,
    excludeFromApplyReason: "shared Census reference data reloaded by scripts, not tenant data",
    notes: "US county boundaries (TIGER). Reload from source; never part of a tenant bundle.",
  },
  {
    schema: "public",
    table: "grain_movements",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: true,
    restoreOrder: 50,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Preserve version and harvest_record_id. Negative bushels are valid corrections.",
  },
  {
    schema: "public",
    table: "farm_rainfall_daily",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: false,
    restoreOrder: 50,
    primaryKeys: ["farm_id", "date_local"],
    includeInTenantBundle: true,
    notes: "Derived farm rainfall totals. May be restored or recomputed from hourly rows.",
  },
  {
    schema: "public",
    table: "field_rainfall_hourly",
    ownership: "indirect",
    via: {
      schema: "public",
      table: "fields",
      localColumn: "field_id",
      parentColumn: "id",
      parentFarmColumn: "farm_id",
    },
    hasDeletedAt: false,
    restoreOrder: 50,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Hourly radar rainfall. Owned through fields.field_id.",
  },
  {
    schema: "public",
    table: "field_rainfall_coverage",
    ownership: "indirect",
    via: {
      schema: "public",
      table: "fields",
      localColumn: "field_id",
      parentColumn: "id",
      parentFarmColumn: "farm_id",
    },
    hasDeletedAt: false,
    restoreOrder: 50,
    primaryKeys: ["field_id", "range_start_utc"],
    includeInTenantBundle: true,
    notes: "Rainfall coverage ranges owned through fields.",
  },
  {
    schema: "public",
    table: "field_rainfall_daily",
    ownership: "indirect",
    via: {
      schema: "public",
      table: "fields",
      localColumn: "field_id",
      parentColumn: "id",
      parentFarmColumn: "farm_id",
    },
    hasDeletedAt: false,
    restoreOrder: 50,
    primaryKeys: ["field_id", "date_local"],
    includeInTenantBundle: true,
    notes: "Legacy per-field daily rainfall if the table still exists.",
  },
  {
    schema: "public",
    table: "account_deletion_requests",
    ownership: "user",
    farmColumn: "farm_id",
    userColumn: "user_id",
    userColumns: ["user_id", "requested_by"],
    hasDeletedAt: false,
    restoreOrder: 60,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    excludeFromApply: true,
    excludeFromApplyReason: "account deletion requests — do not restore; never restore status 'pending'",
    notes: "Owned by the farm user. Extracted for inventory; excluded from apply by default. Never restore status 'pending'.",
  },
  {
    schema: "ai_assistant_private",
    table: "rate_limits",
    ownership: "user",
    userColumn: "user_id",
    hasDeletedAt: false,
    restoreOrder: 70,
    primaryKeys: ["user_id"],
    includeInTenantBundle: true,
    notes: "Ask-the-book quota. Restore only for the farm's user IDs.",
  },
  {
    schema: "ai_assistant_private",
    table: "turns",
    ownership: "user",
    farmColumn: "farm_id",
    userColumn: "user_id",
    hasDeletedAt: false,
    restoreOrder: 70,
    primaryKeys: ["id"],
    includeInTenantBundle: true,
    notes: "Ask-the-book audit turns. Filter by farm_id when present, otherwise by the farm's user IDs.",
  },
  {
    schema: "weather_proxy_private",
    table: "rate_limits",
    ownership: "user",
    userColumn: "user_id",
    hasDeletedAt: false,
    restoreOrder: 70,
    primaryKeys: ["user_id"],
    includeInTenantBundle: true,
    notes: "Weather-proxy quota. Restore only for the farm's user IDs.",
  },
  {
    schema: "usage_private",
    table: "provider_daily_usage",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["provider", "day"],
    includeInTenantBundle: false,
    notes: "Global weather/AI daily spend counters. Infrastructure; never include in a single-farm bundle.",
  },
  {
    schema: "public",
    table: "billing_webhook_events",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["stripe_event_id"],
    includeInTenantBundle: false,
    notes: "Stripe webhook idempotency ledger. Global infrastructure; never include in a single-farm bundle.",
  },
  {
    schema: "public",
    table: "mrms_ingestion_runs",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["target_hour"],
    includeInTenantBundle: false,
    notes: "MRMS scheduled-ingestion outcome ledger keyed by target hour. Global operational state; never include in a single-farm bundle.",
  },
  {
    schema: "public",
    table: "rainfall_settings",
    ownership: "direct",
    farmColumn: "farm_id",
    hasDeletedAt: false,
    restoreOrder: 30,
    primaryKeys: ["farm_id", "key"],
    includeInTenantBundle: true,
    notes: "Legacy per-farm key/value rainfall settings (PK farm_id, key). Its farm FK is RESTRICT: delete these rows before the farm.",
  },
  {
    schema: "auth",
    table: "users",
    ownership: "user",
    userColumn: "id",
    hasDeletedAt: false,
    restoreOrder: 5,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    notes: "Included in the full-project dump. Selective recovery reports associated users but does not insert auth.users into production.",
  },
  {
    schema: "auth",
    table: "identities",
    ownership: "user",
    userColumn: "user_id",
    hasDeletedAt: false,
    restoreOrder: 6,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    notes: "Full-project recovery only. Selective recovery never restores identities into live Auth.",
  },
  {
    schema: "auth",
    table: "sessions",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    notes: "Never restore sessions during selective recovery.",
  },
  {
    schema: "auth",
    table: "refresh_tokens",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["token"],
    includeInTenantBundle: false,
    notes: "Never restore refresh tokens during selective recovery.",
  },
  {
    schema: "storage",
    table: "buckets",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    notes: "Bucket configuration is global. Recreate buckets on full-project recovery.",
  },
  {
    schema: "storage",
    table: "objects",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["id"],
    includeInTenantBundle: false,
    notes: "Attribute objects to a farm only when the key or metadata is unambiguous. Otherwise list for manual review.",
  },
  {
    schema: "supabase_migrations",
    table: "schema_migrations",
    ownership: "global",
    hasDeletedAt: false,
    restoreOrder: 0,
    primaryKeys: ["version"],
    includeInTenantBundle: false,
    notes: "Platform migration history. Restore separately during full-project recovery.",
  },
];

export function registryKey(entry: TenantTable): string {
  return `${entry.schema}.${entry.table}`;
}

export function tenantBundleTables(): TenantTable[] {
  return TENANT_REGISTRY.filter((entry) => entry.includeInTenantBundle)
    .slice()
    .sort((a, b) => a.restoreOrder - b.restoreOrder || registryKey(a).localeCompare(registryKey(b)));
}

export function applySkipNotes(): Array<{ table: string; reason: string }> {
  return TENANT_REGISTRY
    .filter((entry) => entry.excludeFromApply)
    .map((entry) => ({
      table: registryKey(entry),
      reason: entry.excludeFromApplyReason ?? "excluded from apply",
    }));
}

export function extractSql(entry: TenantTable): { sql: string; params: "farm" | "farm+users" | "users" } {
  const qualified = `"${entry.schema}"."${entry.table}"`;
  if (entry.ownership === "root") {
    return { sql: `SELECT * FROM ${qualified} WHERE id = $1`, params: "farm" };
  }
  if (entry.ownership === "direct" && entry.farmColumn) {
    return { sql: `SELECT * FROM ${qualified} WHERE "${entry.farmColumn}" = $1`, params: "farm" };
  }
  if (entry.ownership === "indirect" && entry.via) {
    const parent = `"${entry.via.schema}"."${entry.via.table}"`;
    const parentFarm = entry.via.parentFarmColumn ?? "farm_id";
    return {
      sql: `SELECT t.* FROM ${qualified} t JOIN ${parent} p ON p."${entry.via.parentColumn}" = t."${entry.via.localColumn}" WHERE p."${parentFarm}" = $1`,
      params: "farm",
    };
  }
  if (entry.ownership === "user" && entry.farmColumn && entry.userColumn) {
    return {
      sql: `SELECT * FROM ${qualified} WHERE "${entry.farmColumn}" = $1 AND "${entry.userColumn}" = ANY($2::uuid[])`,
      params: "farm+users",
    };
  }
  if (entry.ownership === "user" && entry.userColumn) {
    return {
      sql: `SELECT * FROM ${qualified} WHERE "${entry.userColumn}" = ANY($1::uuid[])`,
      params: "users",
    };
  }
  throw new Error(`No extract SQL for ${registryKey(entry)}`);
}

export function assertFarmScopedWrite(sql: string): void {
  const normalized = sql.replace(/\s+/g, " ").toLowerCase().replace(/"/g, "");
  if (/\bdelete from\b/.test(normalized)) {
    throw new Error("Hard DELETE is forbidden during tenant recovery.");
  }
  const hasFarm =
    normalized.includes("farm_id") ||
    normalized.includes("where id = $1") ||
    normalized.includes("= any($") ||
    normalized.includes("(row_data->>'id')::uuid = $2");
  if (!hasFarm) {
    throw new Error("Refusing unscoped write SQL.");
  }
}
