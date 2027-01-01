import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Disposable PGlite. get_field_rainfall_daily raises PT402 for a free farm's
// non-slot field. PGlite does not run PostgREST, so this asserts the SQLSTATE
// and applies the mapping PostgREST documents. It does not perform an HTTP call.
//
// PostgREST references/errors.rst:
//   * P0001 -> HTTP 400; other P0* (including P0402) -> HTTP 500.
//   * SQLSTATE PTxyz is returned as HTTP xyz. PT402 -> HTTP 402, body code PT402.
// https://docs.postgrest.org/en/stable/references/errors.html
const db = new PGlite();
const uid = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const farm = uid(1);
const paidFarm = uid(2);
const otherFarm = uid(3);
const user = uid(11);
const paidUser = uid(12);
const slotA = uid(101);
const slotB = uid(102);
const plain = uid(103);
const paidExtra = uid(203);
const otherField = uid(301);
const mig = (f) => readFile(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8');
const svc = (sql) => db.exec(`RESET ROLE; SELECT set_config('request.uid', '', false); SET ROLE service_role; ${sql}; RESET ROLE`);
const mode = (m) => svc(`UPDATE public.entitlement_config SET mode = '${m}'`);
const asUser = (id = user) => db.exec(`RESET ROLE; SELECT set_config('request.uid', '${id}', false); SET ROLE authenticated`);

// Documented PostgREST status for a SQLSTATE. PTxyz wins over the P0* row.
function documentedPostgrestStatus(sqlstate) {
  const custom = /^PT(\d{3})$/.exec(sqlstate);
  if (custom) {
    const status = Number(custom[1]);
    if (status >= 100 && status <= 599) return status;
  }
  if (sqlstate === 'P0001') return 400;
  if (typeof sqlstate === 'string' && sqlstate.startsWith('P0')) return 500;
  return 400;
}

const fnSecurity = async () => {
  await db.exec('RESET ROLE');
  const row = (await db.query(`
    SELECT p.prosecdef, p.provolatile, p.proconfig::text AS proconfig, p.proowner::text AS owner, l.lanname,
      has_function_privilege('public', 'public.get_field_rainfall_daily(uuid, date, date)', 'EXECUTE') AS public_exec,
      has_function_privilege('anon', 'public.get_field_rainfall_daily(uuid, date, date)', 'EXECUTE') AS anon_exec,
      has_function_privilege('authenticated', 'public.get_field_rainfall_daily(uuid, date, date)', 'EXECUTE') AS auth_exec,
      has_function_privilege('service_role', 'public.get_field_rainfall_daily(uuid, date, date)', 'EXECUTE') AS svc_exec
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_language l ON l.oid = p.prolang
    WHERE n.nspname = 'public' AND p.proname = 'get_field_rainfall_daily'
  `)).rows[0];
  await db.exec('RESET ROLE');
  return row;
};

const fnDef = async () => {
  await db.exec('RESET ROLE');
  const def = (await db.query(`
    SELECT pg_get_functiondef('public.get_field_rainfall_daily(uuid, date, date)'::regprocedure) AS def
  `)).rows[0].def;
  await db.exec('RESET ROLE');
  return def;
};

try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated, service_role;
    CREATE TABLE public.farms (id uuid PRIMARY KEY, trial_ends_at timestamptz);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, farm_id uuid REFERENCES public.farms);
    CREATE TABLE public.farm_subscriptions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid NOT NULL REFERENCES public.farms,
      status text NOT NULL, current_period_end timestamptz, deleted_at timestamptz);
    CREATE TABLE public.farm_comps (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid NOT NULL REFERENCES public.farms,
      reason text NOT NULL, expires_at timestamptz, deleted_at timestamptz);
    CREATE TABLE public.fields (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid NOT NULL REFERENCES public.farms,
      name text, lat numeric, lng numeric, deleted_at timestamptz);
    INSERT INTO public.farms VALUES ('${farm}'), ('${paidFarm}'), ('${otherFarm}');
    INSERT INTO public.profiles VALUES ('${user}', '${farm}'), ('${paidUser}', '${paidFarm}');
    INSERT INTO public.farm_subscriptions (farm_id, status, current_period_end)
      VALUES ('${paidFarm}', 'active', now() + interval '200 days');
    GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    GRANT SELECT, INSERT, UPDATE ON public.fields TO authenticated;
  `);
  await db.exec(await mig('20261107000000_entitlements_core.sql'));
  await db.exec(await mig('20261107040000_rainfall_tiering.sql'));
  await svc(`
    INSERT INTO public.fields (id, farm_id, name, lat, lng, created_at) VALUES
      ('${slotA}', '${farm}', 'slot-a', 38.5, -93.5, '2020-01-01T00:00:00Z'),
      ('${slotB}', '${farm}', 'slot-b', 38.6, -93.6, '2021-01-01T00:00:00Z'),
      ('${plain}', '${farm}', 'plain', 38.7, -93.7, '2022-01-01T00:00:00Z'),
      ('${uid(201)}', '${paidFarm}', 'paid-1', 40.1, -90.1, '2020-01-01T00:00:00Z'),
      ('${uid(202)}', '${paidFarm}', 'paid-2', 40.2, -90.2, '2021-01-01T00:00:00Z'),
      ('${paidExtra}', '${paidFarm}', 'paid-extra', 40.3, -90.3, '2022-01-01T00:00:00Z'),
      ('${otherField}', '${otherFarm}', 'other', 41, -91, '2020-01-01T00:00:00Z')
  `);
  await db.exec(await mig('20261110170000_rainfall_locked_slots.sql'));
  await db.exec(await mig('20261113120000_review_1112_field_cap_restore_and_rainfall_slot.sql'));

  const beforeSecurity = await fnSecurity();
  const beforeDef = await fnDef();
  assert.match(beforeDef, /ERRCODE = 'P0402'/);
  assert.equal(beforeSecurity.prosecdef, true);
  assert.equal(beforeSecurity.provolatile, 's');
  // proconfig text is {search_path=""} (quotes vary by how PGlite renders the array).
  assert.equal(String(beforeSecurity.proconfig).replace(/[{}"\\]/g, ''), 'search_path=');
  assert.equal(beforeSecurity.lanname, 'plpgsql');
  assert.equal(beforeSecurity.public_exec, false);
  assert.equal(beforeSecurity.anon_exec, false);
  assert.equal(beforeSecurity.auth_exec, true);
  assert.equal(beforeSecurity.svc_exec, true);

  const fix = await mig('20270101120000_get_field_rainfall_daily_http_402.sql');
  await db.exec(fix);
  await db.exec(fix);
  const afterSecurity = await fnSecurity();
  const afterDef = await fnDef();
  assert.deepEqual(afterSecurity, beforeSecurity);
  assert.equal(beforeDef.replaceAll("ERRCODE = 'P0402'", "ERRCODE = 'PT402'"), afterDef);
  assert.match(afterDef, /ERRCODE = 'PT402'/);
  assert.doesNotMatch(afterDef, /P0402/);
  assert.equal(documentedPostgrestStatus('PT402'), 402);
  assert.equal(documentedPostgrestStatus('P0402'), 500);

  await svc(`
    INSERT INTO public.field_rainfall_daily (field_id, rain_date, rainfall_in, finalized) VALUES
      ('${slotA}', '2026-07-14', 0.4, true),
      ('${slotB}', '2026-07-15', 1.25, true),
      ('${plain}', '2026-07-15', 9, true),
      ('${paidExtra}', '2026-07-15', 0.7, true)
  `);

  const readDaily = (field) => db.query(`
    SELECT rain_date::text AS rain_date, rainfall_in::float AS rainfall_in, finalized
    FROM public.get_field_rainfall_daily('${field}', '2026-07-01', '2026-07-31')
  `);

  // Off: a free non-slot field is not refused.
  await asUser();
  assert.deepEqual((await readDaily(plain)).rows, [{ rain_date: '2026-07-15', rainfall_in: 9, finalized: true }]);

  await mode('enforce');
  await asUser();
  await assert.rejects(readDaily(plain), (err) => {
    assert.equal(err.code, 'PT402');
    assert.notEqual(err.code, 'P0402');
    assert.match(err.message, /premium_required:rainfall/);
    assert.equal(documentedPostgrestStatus(err.code), 402);
    assert.notEqual(documentedPostgrestStatus(err.code), 500);
    return true;
  });
  assert.deepEqual((await readDaily(slotA)).rows, [{ rain_date: '2026-07-14', rainfall_in: 0.4, finalized: true }]);

  // Clearing coordinates drops the field from the client slot list and keeps the reading.
  await db.exec(`UPDATE public.fields SET lat = NULL, lng = NULL WHERE id = '${slotB}'`);
  const listed = (await db.query(`SELECT public.farm_rainfall_field_ids('${farm}') AS id`)).rows.map((row) => row.id);
  assert.deepEqual(listed, [slotA]);
  assert.deepEqual((await readDaily(slotB)).rows, [{ rain_date: '2026-07-15', rainfall_in: 1.25, finalized: true }]);
  assert.deepEqual((await readDaily(otherField)).rows, []);
  await db.exec('RESET ROLE');

  // A paid farm still reads a field that does not hold a slot.
  await asUser(paidUser);
  assert.deepEqual((await readDaily(paidExtra)).rows, [{ rain_date: '2026-07-15', rainfall_in: 0.7, finalized: true }]);
  await db.exec('RESET ROLE');

  await db.exec('RESET ROLE; SET ROLE anon');
  await assert.rejects(
    db.query(`SELECT * FROM public.get_field_rainfall_daily('${slotA}', '2026-07-01', '2026-07-31')`),
    /permission denied/,
  );
  await db.exec('RESET ROLE');

  console.log('get_field_rainfall_daily raises PT402 (PostgREST HTTP 402; this PGlite run did not call PostgREST). Slot fields with cleared coordinates still return readings.');
} finally {
  await db.close();
}
