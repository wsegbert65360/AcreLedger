# Read-Only API

<!-- contents:start -->

<!-- contents:end -->

Owner-only, Pro-only, `GET`/`HEAD` only. Code: `api/v1.ts`, `server/api-v1.ts`, `API_V1_RESOURCES` in `server/ai-assistant-tools.ts`, `src/components/settings/ApiKeysManager.tsx`, `supabase/migrations/20261223021643_read_only_api_keys.sql`.

- One active key per farm. Only the SHA-256 hash is stored; the full key is shown once. Revoke is soft (`revoked_at`).
- Settings shows the API address (`https://www.acreledger.app/api/v1`) with the new key and beside an existing one. Keep the `www`: the bare domain redirects, and many programs drop the `Authorization` header on a redirect.
- The key stops working when its owner loses the owner role or the farm leaves Pro. The owner can still revoke it on Free.
- `api/v1.ts` calls the `api_v1_*` `SECURITY DEFINER` functions only. Never read a farm table directly there. Those functions are granted to `service_role` only, and each lists its columns explicitly. Sprays omits legacy `application_rate`/`rate_unit` because production `spray_records` lacks them.
- `updated_since` works only on resources with `supportsUpdatedSince` (equipment, maintenance, cattle, county-assignments), whose `updated_at` a trigger maintains. Every other path returns 400, because `created_at` or `timestamp` would silently hide edits. Before adding one, give its tables an `updated_at` trigger, then change the flag and the list in `api_v1_list_resource` together.
- A key reads its own farm only: the farm id comes from the key, never from the caller. `work-requests` leaves out the `customer_*` columns (owner decision, 2026-12-22); do not add them back.
- The `api_keys_private` tables are never in a customer backup or tenant bundle. Tenant deletion removes `request_log` and `rate_limits`, then `farm_api_keys`, then the farm.
- The migration has been live in production since 2026-12-23. Do not edit it or apply it again; fix forward with a new one.

Tests: `src/test/readOnlyApiV1.test.ts`, `src/components/settings/__tests__/ApiKeysManager.test.tsx`, `scripts/test-read-only-api-keys-migration.mjs`.
