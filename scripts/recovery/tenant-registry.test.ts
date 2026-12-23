import { describe, expect, it } from "vitest";
import {
  applySkipNotes,
  assertFarmScopedWrite,
  extractSql,
  TENANT_REGISTRY,
  tenantBundleTables,
  userIdColumns,
} from "./tenant-registry.js";

const KNOWN_FARM_OWNED = [
  "public.farms",
  "public.profiles",
  "public.fields",
  "public.farm_rainfall_slots",
  "public.pre_season_reset_snapshots",
  "public.bins",
  "public.plant_records",
  "public.spray_records",
  "public.custom_spray_records",
  "public.harvest_records",
  "public.hay_harvest_records",
  "public.fertilizer_applications",
  "public.tillage_records",
  "public.grain_movements",
  "public.saved_seeds",
  "public.fertilizer_recipes",
  "public.spray_recipes",
  "public.fsa_tract_imports",
  "public.field_clu_assignments",
  "public.work_requests",
  "public.equipment",
  "public.maintenance_schedules",
  "public.maintenance_logs",
  "public.cattle_groups",
  "public.cattle_moves",
  "public.cattle_events",
  "public.cattle_treatments",
  "public.farm_comps",
  "public.billing_audit_log",
  "public.farm_subscriptions",
  "public.trial_claims",
  "public.farm_rainfall_daily",
  "public.field_rainfall_hourly",
  "public.field_rainfall_coverage",
  "public.account_deletion_requests",
  "ai_assistant_private.rate_limits",
  "ai_assistant_private.turns",
  "weather_proxy_private.rate_limits",
  "api_keys_private.farm_api_keys",
  "api_keys_private.request_log",
  "api_keys_private.rate_limits",
];

describe("tenant registry", () => {
  it("never bundles API keys and deletes their children first", () => {
    const entries = TENANT_REGISTRY.filter((entry) => entry.schema === "api_keys_private");
    expect(entries).toHaveLength(3);
    const parent = entries.find((entry) => entry.table === "farm_api_keys");
    for (const entry of entries) {
      expect(entry.includeInTenantBundle).toBe(false);
      expect(entry.excludeFromApply).toBe(true);
      if (entry !== parent) expect(entry.restoreOrder).toBeGreaterThan(parent?.restoreOrder ?? Infinity);
    }
  });

  it("covers every current farm-owned and operational table", () => {
    const keys = new Set(TENANT_REGISTRY.map((entry) => `${entry.schema}.${entry.table}`));
    for (const key of KNOWN_FARM_OWNED) {
      expect(keys.has(key), `${key} missing from registry`).toBe(true);
    }
    expect(keys.has("public.billing_webhook_events")).toBe(true);
    expect(keys.has("usage_private.provider_daily_usage")).toBe(true);
    const billing = TENANT_REGISTRY.find((entry) => entry.table === "billing_webhook_events");
    expect(billing?.ownership).toBe("global");
    expect(billing?.includeInTenantBundle).toBe(false);
    const providerUsage = TENANT_REGISTRY.find((entry) => entry.table === "provider_daily_usage");
    expect(providerUsage?.ownership).toBe("global");
    expect(providerUsage?.includeInTenantBundle).toBe(false);
    const mrmsRuns = TENANT_REGISTRY.find((entry) => entry.table === "mrms_ingestion_runs");
    expect(mrmsRuns?.ownership).toBe("global");
    expect(mrmsRuns?.includeInTenantBundle).toBe(false);
  });

  it("preserves salted trial identity infrastructure outside tenant recovery", () => {
    const salt = TENANT_REGISTRY.find((entry) => entry.schema === "trial_private" && entry.table === "identity_salt");
    expect(salt?.ownership).toBe("global");
    expect(salt?.includeInTenantBundle).toBe(false);
    expect(salt?.excludeFromApply).toBe(true);
    const claims = TENANT_REGISTRY.find((entry) => entry.table === "trial_claims");
    expect(claims?.primaryKeys).toEqual(["identity_hash"]);
    expect(tenantBundleTables()).not.toContain(salt);
  });

  it("extract SQL is always farm or user scoped", () => {
    for (const entry of tenantBundleTables()) {
      const spec = extractSql(entry);
      expect(spec.sql.toLowerCase()).toMatch(/where/);
      expect(spec.sql).toMatch(/\$1/);
    }
  });

  it("requires both farm and user ownership when a table has both columns", () => {
    const profiles = TENANT_REGISTRY.find((entry) => entry.schema === "public" && entry.table === "profiles");
    expect(profiles).toBeDefined();
    expect(extractSql(profiles!).sql).toContain(" AND ");
    expect(extractSql(profiles!).sql).not.toContain(" OR ");
  });

  it("refuses unscoped writes and hard deletes", () => {
    expect(() => assertFarmScopedWrite("DELETE FROM public.fields")).toThrow(/Hard DELETE/);
    expect(() => assertFarmScopedWrite("UPDATE public.fields SET name = 'x'")).toThrow(/unscoped/);
    expect(() =>
      assertFarmScopedWrite("UPDATE public.fields SET deleted_at = now() WHERE farm_id = $1"),
    ).not.toThrow();
  });

  it("keeps farm_subscriptions out of the tenant bundle and lists billing skip notes", () => {
    const keys = tenantBundleTables().map((entry) => `${entry.schema}.${entry.table}`);
    expect(keys).not.toContain("public.farm_subscriptions");
    expect(keys).not.toContain("public.farm_comps");
    expect(keys).not.toContain("public.billing_audit_log");
    expect(keys).not.toContain("public.trial_claims");
    expect(keys).toContain("public.account_deletion_requests");
    const skipped = applySkipNotes();
    expect(skipped.some((item) => item.table === "public.farm_subscriptions" && /billing/i.test(item.reason))).toBe(true);
    expect(skipped.some((item) => item.table === "public.billing_audit_log" && /billing/i.test(item.reason))).toBe(true);
    expect(skipped.some((item) => item.table === "public.trial_claims" && /billing/i.test(item.reason))).toBe(true);
    expect(skipped.some((item) => item.table === "public.account_deletion_requests")).toBe(true);
  });

  it("remaps every declared userColumns entry", () => {
    const deletion = TENANT_REGISTRY.find((entry) => entry.table === "account_deletion_requests");
    expect(userIdColumns(deletion!)).toEqual(["user_id", "requested_by"]);
  });
});
