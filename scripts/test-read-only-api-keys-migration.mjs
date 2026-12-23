import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// Disposable PGlite: 20261223021643_read_only_api_keys.sql.
// Owner-only hashed keys, Pro gate, 1-active-key, soft-revoke, rate limits,
// read-only data RPCs, and no client access to api_keys_private.
const root = resolve(import.meta.dirname, '..');
const migrationDir = resolve(root, 'supabase/migrations');
const db = new PGlite();

const farmA = '11111111-1111-4111-8111-111111111111';
const farmB = '22222222-2222-4222-8222-222222222222';
const farmFree = '33333333-3333-4333-8333-333333333333';
const farmComp = '44444444-4444-4444-8444-444444444444';
const users = {
  ownerA: 'a1111111-1111-4111-8111-111111111111',
  adminA: 'a1111111-1111-4111-8111-111111111112',
  workerA: 'a1111111-1111-4111-8111-111111111113',
  ownerB: 'a2222222-2222-4222-8222-222222222221',
  ownerFree: 'a3333333-3333-4333-8333-333333333331',
  ownerComp: 'a4444444-4444-4444-8444-444444444441',
};
const fieldA1 = 'b1111111-1111-4111-8111-000000000001';
const fieldA2 = 'b1111111-1111-4111-8111-000000000002';
const fieldA3 = 'b1111111-1111-4111-8111-000000000003';
const fieldADeleted = 'b1111111-1111-4111-8111-000000000099';
const fieldB1 = 'b2222222-2222-4222-8222-000000000001';
const plantA = 'c1111111-1111-4111-8111-000000000001';
const plantADeleted = 'c1111111-1111-4111-8111-000000000099';
const plantB = 'c2222222-2222-4222-8222-000000000001';
const tractorA = 'a9111111-1111-4111-8111-000000000001';
const workB = 'd2222222-2222-4222-8222-000000000001';
const workA = 'd1111111-1111-4111-8111-000000000001';
const sprayA1 = 'aa111111-1111-4111-8111-000000000001';
const sprayA2 = 'aa111111-1111-4111-8111-000000000002';
const sprayADeleted = 'aa111111-1111-4111-8111-000000000099';
const sprayB = 'bb222222-2222-4222-8222-000000000001';

const as = async (who) => {
  await db.exec('RESET ROLE');
  await db.exec(`SELECT set_config('request.uid', '${users[who]}', false)`);
};
const asService = async () => {
  await db.exec('RESET ROLE');
  await db.exec(`SELECT set_config('request.uid', '', false)`);
};
const hashKey = async (key) => (
  await db.query(`SELECT encode(sha256(convert_to('${key}', 'UTF8')), 'hex') AS h`)
).rows[0].h;
const auth = async (key, endpoint = '/v1/farm') => (
  await db.query(
    `SELECT public.api_v1_authenticate_and_rate_limit('${await hashKey(key)}', '${endpoint}') AS r`,
  )
).rows[0].r;

const expectReject = async (fn, code, label) => {
  await assert.rejects(fn, (err) => err.code === code, label);
};

try {
  const backup = await readFile(resolve(root, 'src/lib/backupSchema.ts'), 'utf8');
  assert.equal(backup.includes('api_keys_private'), false, 'backup schema excludes api_keys_private');
  assert.equal(backup.includes('farm_api_keys'), false, 'backup schema excludes farm_api_keys');

  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_app_meta_data jsonb DEFAULT '{}'::jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
      $jwt$ SELECT '{}'::jsonb $jwt$;
    CREATE SCHEMA cron;
    CREATE TABLE cron.job (jobid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, jobname text);
    CREATE FUNCTION cron.schedule(text, text, text) RETURNS bigint LANGUAGE sql AS
      'SELECT 1::bigint';
    CREATE FUNCTION cron.unschedule(text) RETURNS boolean LANGUAGE sql AS
      'SELECT true';
    CREATE PUBLICATION supabase_realtime;
    CREATE SCHEMA vault;
    CREATE TABLE vault.decrypted_secrets (name text PRIMARY KEY, decrypted_secret text NOT NULL);
    INSERT INTO vault.decrypted_secrets (name, decrypted_secret) VALUES
      ('mrms_automation_api_key', 'sb_secret_disposable_replay_only'),
      ('mrms_project_url', 'https://replay.supabase.co');
  `);

  const files = (await readdir(migrationDir)).filter((file) => file.endsWith('.sql')).sort();
  for (const file of files) {
    await db.exec(await readFile(resolve(migrationDir, file), 'utf8'));
  }

  await asService();
  await db.exec(`
    INSERT INTO auth.users (id, email) VALUES
      ('${users.ownerA}', 'ownera@example.invalid'),
      ('${users.adminA}', 'admina@example.invalid'),
      ('${users.workerA}', 'workera@example.invalid'),
      ('${users.ownerB}', 'ownerb@example.invalid'),
      ('${users.ownerFree}', 'free@example.invalid'),
      ('${users.ownerComp}', 'comp@example.invalid');
    INSERT INTO public.farms (id, name, fsa_operator_name, runs_cattle) VALUES
      ('${farmA}', 'Farm A', 'Operator A', true),
      ('${farmB}', 'Farm B', 'Operator B', false),
      ('${farmFree}', 'Free Farm', NULL, false),
      ('${farmComp}', 'Comp Farm', NULL, false);
    UPDATE public.profiles SET farm_id = '${farmA}', farm_role = 'owner', email = 'ownera@example.invalid' WHERE id = '${users.ownerA}';
    UPDATE public.profiles SET farm_id = '${farmA}', farm_role = 'admin', email = 'admina@example.invalid' WHERE id = '${users.adminA}';
    UPDATE public.profiles SET farm_id = '${farmA}', farm_role = 'worker', email = 'workera@example.invalid' WHERE id = '${users.workerA}';
    UPDATE public.profiles SET farm_id = '${farmB}', farm_role = 'owner', email = 'ownerb@example.invalid' WHERE id = '${users.ownerB}';
    UPDATE public.profiles SET farm_id = '${farmFree}', farm_role = 'owner', email = 'free@example.invalid' WHERE id = '${users.ownerFree}';
    UPDATE public.profiles SET farm_id = '${farmComp}', farm_role = 'owner', email = 'comp@example.invalid' WHERE id = '${users.ownerComp}';
    INSERT INTO public.farm_subscriptions (farm_id, owner_user_id, status, current_period_end)
      VALUES
        ('${farmA}', '${users.ownerA}', 'active', now() + interval '200 days'),
        ('${farmB}', '${users.ownerB}', 'active', now() + interval '200 days');
    INSERT INTO public.farm_comps (farm_id, reason) VALUES ('${farmComp}', 'test');
    INSERT INTO public.fields (id, farm_id, name, acreage, lat, lng, boundary) VALUES
      ('${fieldA1}', '${farmA}', 'North 40', 40, 40.1, -94.1, '{"type":"Polygon","coordinates":[[[0,0],[1,0],[1,1],[0,0]]]}'::jsonb),
      ('${fieldA2}', '${farmA}', 'South 20', 20, 40.2, -94.2, NULL),
      ('${fieldA3}', '${farmA}', 'East 10', 10, 40.3, -94.3, NULL),
      ('${fieldADeleted}', '${farmA}', 'Gone', 99, 40.9, -94.9, NULL),
      ('${fieldB1}', '${farmB}', 'Other Field', 50, 41.0, -95.0, NULL);
    UPDATE public.fields SET deleted_at = now() WHERE id = '${fieldADeleted}';
    UPDATE public.fields SET created_at = now() - interval '10 days' WHERE id = '${fieldA1}';
    INSERT INTO public.plant_records (id, farm_id, field_id, field_name, seed_variety, acreage, crop, season_year)
      VALUES
        ('${plantA}', '${farmA}', '${fieldA1}', 'North 40', 'P1197', 40, 'corn', 2026),
        ('${plantADeleted}', '${farmA}', '${fieldA2}', 'South 20', 'old', 20, 'soybeans', 2026),
        ('${plantB}', '${farmB}', '${fieldB1}', 'Other Field', 'B', 50, 'wheat', 2026);
    UPDATE public.plant_records SET deleted_at = now() WHERE id = '${plantADeleted}';
    INSERT INTO public.harvest_records (
      id, farm_id, field_id, field_name, destination, bushels, moisture_percent, landlord_split_percent, season_year
    ) VALUES (
      'e1111111-1111-4111-8111-000000000001', '${farmA}', '${fieldA1}', 'North 40', 'town', 1000, 15, 0, 2026
    );
    INSERT INTO public.work_requests (
      id, farm_id, request_number, customer_name, customer_phone, customer_billing_address, work_type, crop_year
    ) VALUES (
      '${workA}', '${farmA}', 'WR-1', 'Jane Farmer', '555-0100', '1 County Road', 'spraying', 2026
    ), (
      '${workB}', '${farmB}', 'WR-B', 'Farm B', NULL, NULL, 'spraying', 2026
    );
    INSERT INTO public.harvest_records (
      id, farm_id, field_id, field_name, destination, bushels, moisture_percent, landlord_split_percent, season_year
    ) VALUES (
      gen_random_uuid(), '${farmB}', '${fieldB1}', 'Other Field', 'town', 7, 15, 0, 2026
    );
    INSERT INTO public.equipment (id, farm_id, kind, make, model, meter_unit)
      VALUES (gen_random_uuid(), '${farmB}', 'tractor', 'Case', 'B', 'hours');
    INSERT INTO public.farm_rainfall_daily (farm_id, date_local, avg_rainfall_in)
      VALUES ('${farmB}', '2026-06-01', 1);
    INSERT INTO public.field_rainfall_daily (field_id, rain_date, rainfall_in)
      VALUES ('${fieldA1}', '2026-06-01', 1), ('${fieldB1}', '2026-06-01', 2);
    INSERT INTO public.bins (id, farm_id, name, capacity) VALUES
      ('f1111111-1111-4111-8111-000000000001', '${farmA}', 'Bin 1', 30000),
      (gen_random_uuid(), '${farmB}', 'Bin B', 1);
  `);

  // Match production spray_records: application_rate and rate_unit exist only
  // in the reconstructed baseline, which was never applied to production.
  await db.exec(`
    ALTER TABLE public.spray_records
      DROP COLUMN IF EXISTS application_rate,
      DROP COLUMN IF EXISTS rate_unit;
    INSERT INTO public.spray_records (
      id, farm_id, field_id, field_name, products, wind_speed, temperature, spray_date, season_year
    ) VALUES
      ('${sprayA1}', '${farmA}', '${fieldA1}', 'North 40', '[{"product":"Liberty"}]'::jsonb, 8, 72, '2026-05-01', 2026),
      ('${sprayA2}', '${farmA}', '${fieldA2}', 'South 20', '[{"product":"Roundup"}]'::jsonb, 6, 70, '2026-05-02', 2026),
      ('${sprayADeleted}', '${farmA}', '${fieldA3}', 'East 10', '[{"product":"old"}]'::jsonb, 5, 68, '2026-04-01', 2026),
      ('${sprayB}', '${farmB}', '${fieldB1}', 'Other Field', '[{"product":"B"}]'::jsonb, 4, 65, '2026-05-03', 2026);
    UPDATE public.spray_records SET deleted_at = now() WHERE id = '${sprayADeleted}';
  `);

  const mgmt = ['get_farm_api_key()', 'create_farm_api_key()', 'regenerate_farm_api_key()', 'revoke_farm_api_key()'];

  // 3. Non-owner rejection
  for (const who of ['adminA', 'workerA']) {
    await as(who);
    for (const fn of mgmt) {
      await expectReject(
        () => db.query(`SELECT public.${fn} AS r`),
        '42501',
        `${who} ${fn}`,
      );
    }
  }

  // 4. Free-tier rejection; complimentary works
  await as('ownerFree');
  await expectReject(() => db.query('SELECT public.create_farm_api_key() AS r'), '42501', 'free create');
  await expectReject(() => db.query('SELECT public.regenerate_farm_api_key() AS r'), '42501', 'free regenerate');
  const freeGet = (await db.query('SELECT public.get_farm_api_key() AS r')).rows[0].r;
  assert.equal(freeGet.is_pro, false);
  assert.equal(freeGet.active_key, null);

  await as('ownerComp');
  const compCreated = (await db.query(`SELECT public.create_farm_api_key('Comp Key') AS r`)).rows[0].r;
  assert.match(compCreated.key, /^al_ro_/);
  assert.equal(compCreated.key_prefix, compCreated.key.slice(0, 14));
  assert.equal(compCreated.label, 'Comp Key');
  assert.equal(compCreated.last_used_at, null);
  assert.equal('key_hash' in compCreated, false);

  // 5. 1-active-key, regenerate, soft-revoke
  await as('ownerA');
  const createdA = (await db.query(`SELECT public.create_farm_api_key('Farm A Key') AS r`)).rows[0].r;
  assert.match(createdA.key, /^al_ro_[A-Za-z0-9_-]+$/);
  assert.equal(createdA.key_prefix.length, 14);
  await expectReject(
    () => db.query('SELECT public.create_farm_api_key() AS r'),
    '23505',
    'second create',
  );

  const listed = (await db.query('SELECT public.get_farm_api_key() AS r')).rows[0].r;
  assert.equal(listed.is_pro, true);
  assert.equal(listed.active_key.id, createdA.id);
  assert.equal(listed.active_key.key_prefix, createdA.key_prefix);
  assert.equal('key' in listed.active_key, false);
  assert.equal('key_hash' in listed.active_key, false);

  await as('ownerB');
  const createdB = (await db.query('SELECT public.create_farm_api_key() AS r')).rows[0].r;

  await asService();
  const okA = await auth(createdA.key, '/v1/farm');
  assert.equal(okA.ok, true);
  assert.equal(okA.farm_id, farmA);
  assert.equal(okA.key_id, createdA.id);
  assert.equal(okA.remaining_minute, 59);

  // 1. Cross-farm isolation
  const farmJson = (await db.query(`SELECT public.api_v1_get_farm('${farmA}') AS r`)).rows[0].r;
  assert.equal(farmJson.id, farmA);
  assert.equal(farmJson.name, 'Farm A');
  assert.equal(farmJson.runs_cattle, true);
  assert.equal(farmJson.fsa_operator_name, 'Operator A');
  assert.equal(farmJson.member_count, 3);
  assert.equal(farmJson.roles.owner, 1);
  assert.equal(farmJson.roles.admin, 1);
  assert.equal(farmJson.roles.worker, 1);
  assert.equal('email' in farmJson, false);
  assert.equal(JSON.stringify(farmJson).includes('example.invalid'), false);
  assert.equal(farmJson.id === farmB, false);

  const farmBJson = (await db.query(`SELECT public.api_v1_get_farm('${farmB}') AS r`)).rows[0].r;
  assert.equal(farmBJson.name, 'Farm B');
  assert.equal(farmBJson.member_count, 1);

  const summaryA = (await db.query(`SELECT public.api_v1_get_summary('${farmA}', 2026) AS r`)).rows[0].r;
  assert.equal(summaryA.fields.count, 3);
  assert.equal(Number(summaryA.fields.total_acres), 70);
  assert.equal(summaryA.plantings.count, 1);
  assert.equal(Number(summaryA.plantings.planted_acres), 40);
  assert.equal(summaryA.harvests.count, 1);
  assert.equal(Number(summaryA.harvests.total_bushels), 1000);
  assert.equal(summaryA.work_requests.count, 1);
  assert.equal(summaryA.bins.count, 1);

  const summaryB = (await db.query(`SELECT public.api_v1_get_summary('${farmB}', 2026) AS r`)).rows[0].r;
  assert.equal(summaryB.fields.count, 1);
  assert.equal(summaryB.plantings.count, 1);
  assert.equal(Number(summaryB.plantings.planted_acres), 50);

  const fieldsA = (await db.query(
    `SELECT public.api_v1_get_fields('${farmA}', false, 100, NULL) AS r`,
  )).rows[0].r;
  const fieldIdsA = fieldsA.data.map((row) => row.id).sort();
  assert.deepEqual(fieldIdsA, [fieldA1, fieldA2, fieldA3].sort());
  assert.equal(fieldsA.data.some((row) => row.id === fieldADeleted), false);
  assert.equal(fieldsA.data.some((row) => row.id === fieldB1), false);

  const plantingsA = (await db.query(
    `SELECT public.api_v1_list_resource('${farmA}', 'plantings', 2026, 100, NULL, NULL) AS r`,
  )).rows[0].r;
  assert.equal(plantingsA.data.length, 1);
  assert.equal(plantingsA.data[0].id, plantA);
  assert.equal(plantingsA.data.some((row) => row.id === plantB || row.id === plantADeleted), false);

  const plantingsB = (await db.query(
    `SELECT public.api_v1_list_resource('${farmB}', 'plantings', NULL, 100, NULL, NULL) AS r`,
  )).rows[0].r;
  assert.equal(plantingsB.data.length, 1);
  assert.equal(plantingsB.data[0].id, plantB);

  // Production spray_records has no application_rate/rate_unit; listing with
  // limit=2 must succeed and omit those keys (the live 500).
  const sprayFnDef = (await db.query(
    `SELECT pg_get_functiondef('public.api_v1_list_resource(uuid, text, integer, integer, text, timestamptz)'::regprocedure) AS d`,
  )).rows[0].d;
  assert.equal(sprayFnDef.includes('application_rate'), false, 'function omits application_rate');
  assert.equal(sprayFnDef.includes('x.rate_unit'), false, 'function omits x.rate_unit');

  const spraysA = (await db.query(
    `SELECT public.api_v1_list_resource('${farmA}', 'sprays', NULL, 2, NULL, NULL) AS r`,
  )).rows[0].r;
  assert.equal(spraysA.data.length, 2);
  assert.equal(spraysA.limit, 2);
  const sprayIdsA = spraysA.data.map((row) => row.id).sort();
  assert.deepEqual(sprayIdsA, [sprayA1, sprayA2].sort());
  assert.equal(spraysA.data.some((row) => row.id === sprayADeleted), false);
  assert.equal(spraysA.data.some((row) => row.id === sprayB), false);
  for (const row of spraysA.data) {
    assert.equal('application_rate' in row, false, 'no application_rate key');
    assert.equal('rate_unit' in row, false, 'no rate_unit key');
    assert.equal('products' in row, true);
    assert.equal('water_rate' in row, true);
    assert.equal('pic' in row, true);
  }

  const spraysPage1 = (await db.query(
    `SELECT public.api_v1_list_resource('${farmA}', 'sprays', NULL, 1, NULL, NULL) AS r`,
  )).rows[0].r;
  assert.equal(spraysPage1.data.length, 1);
  assert.equal(typeof spraysPage1.next_cursor, 'string');
  assert.notEqual(spraysPage1.next_cursor, null);
  const spraysPage2 = (await db.query(
    `SELECT public.api_v1_list_resource('${farmA}', 'sprays', NULL, 1, '${spraysPage1.next_cursor}', NULL) AS r`,
  )).rows[0].r;
  assert.equal(spraysPage2.data.length, 1);
  const pagedSprayIds = [...spraysPage1.data, ...spraysPage2.data].map((row) => row.id).sort();
  assert.deepEqual(pagedSprayIds, [sprayA1, sprayA2].sort());
  assert.equal(pagedSprayIds.includes(sprayADeleted), false);
  assert.equal(pagedSprayIds.includes(sprayB), false);

  for (const resource of [
    'plantings', 'harvests', 'sprays', 'custom-sprays', 'fertilizer', 'tillage', 'hay',
    'grain-movements', 'bins', 'equipment', 'maintenance', 'cattle', 'rainfall', 'recipes',
    'seeds', 'fsa-tracts', 'work-requests', 'county-assignments',
  ]) {
    const listedResource = (await db.query(
      `SELECT public.api_v1_list_resource('${farmA}', '${resource}', 2026, 10, NULL, NULL) AS r`,
    )).rows[0].r;
    assert.equal(Array.isArray(listedResource.data), true, resource);
    assert.equal(listedResource.limit, 10, resource);
    assert.equal(listedResource.data.some((row) => row.farm_id && row.farm_id !== farmA), false, resource);
    const text = JSON.stringify(listedResource);
    assert.equal(text.includes(farmB) || text.includes(fieldB1), false, `${resource} leaks farm B`);
  }

  // Farm B's key opens farm B, and farm B's own rows are there to be seen.
  assert.equal((await auth(createdB.key)).farm_id, farmB);
  for (const resource of ['harvests', 'equipment', 'rainfall', 'work-requests', 'bins']) {
    const own = (await db.query(
      `SELECT public.api_v1_list_resource('${farmB}', '${resource}', NULL, 100, NULL, NULL) AS r`,
    )).rows[0].r;
    assert.equal(own.data.length > 0, true, `${resource} has farm B rows`);
    assert.equal(JSON.stringify(own).includes(farmA), false, `${resource} leaks farm A`);
  }

  // 2. Soft-delete filtering already covered by summary/fields/plantings counts.

  // 9. work_requests contact, geometry, pagination, updated_since
  const works = (await db.query(
    `SELECT public.api_v1_list_resource('${farmA}', 'work-requests', NULL, 100, NULL, NULL) AS r`,
  )).rows[0].r;
  assert.equal(works.data.length, 1);
  assert.equal(works.data[0].id, workA);
  assert.deepEqual(Object.keys(works.data[0]).filter((name) => name.startsWith('customer')), []);
  assert.doesNotMatch(JSON.stringify(works), /Jane Farmer|555-0100|County Road/);

  const noGeom = (await db.query(
    `SELECT public.api_v1_get_fields('${farmA}', false, 100, NULL) AS r`,
  )).rows[0].r;
  assert.equal(noGeom.data.every((row) => !('boundary' in row)), true);

  const withGeom = (await db.query(
    `SELECT public.api_v1_get_fields('${farmA}', true, 100, NULL) AS r`,
  )).rows[0].r;
  const north = withGeom.data.find((row) => row.id === fieldA1);
  assert.equal(north.boundary.type, 'Polygon');

  const page1 = (await db.query(
    `SELECT public.api_v1_get_fields('${farmA}', false, 2, NULL) AS r`,
  )).rows[0].r;
  assert.equal(page1.data.length, 2);
  assert.equal(page1.limit, 2);
  assert.equal(typeof page1.next_cursor, 'string');
  const page2 = (await db.query(
    `SELECT public.api_v1_get_fields('${farmA}', false, 2, '${page1.next_cursor}') AS r`,
  )).rows[0].r;
  assert.equal(page2.data.length, 1);
  assert.equal(page2.next_cursor, null);
  const pagedIds = [...page1.data, ...page2.data].map((row) => row.id);
  assert.deepEqual([...pagedIds].sort(), [fieldA1, fieldA2, fieldA3].sort());

  // updated_since: an edit moves a row into the window; tables without a
  // server-kept updated_at refuse the filter instead of hiding edits.
  await db.exec(`
    INSERT INTO public.equipment (id, farm_id, kind, make, model, meter_unit, created_at, updated_at)
    VALUES ('${tractorA}', '${farmA}', 'tractor', 'Deere', '8R', 'hours', now() - interval '10 days', now() - interval '10 days');
  `);
  const equipmentSince = async () => (await db.query(
    `SELECT public.api_v1_list_resource('${farmA}', 'equipment', NULL, 100, NULL, now() - interval '1 day') AS r`,
  )).rows[0].r.data.map((row) => row.id);
  assert.deepEqual(await equipmentSince(), []);
  await db.exec(`UPDATE public.equipment SET notes = 'new tires' WHERE id = '${tractorA}'`);
  assert.deepEqual(await equipmentSince(), [tractorA]);

  for (const resource of ['maintenance', 'cattle', 'county-assignments']) {
    await db.query(`SELECT public.api_v1_list_resource('${farmA}', '${resource}', NULL, 10, NULL, now())`);
  }
  for (const resource of [
    'plantings', 'harvests', 'sprays', 'custom-sprays', 'fertilizer', 'tillage', 'hay',
    'grain-movements', 'bins', 'rainfall', 'recipes', 'seeds', 'fsa-tracts', 'work-requests',
  ]) {
    await expectReject(
      () => db.query(`SELECT public.api_v1_list_resource('${farmA}', '${resource}', NULL, 10, NULL, now())`),
      '0A000',
      `updated_since on ${resource}`,
    );
  }

  // 8. Excluded tables and profiles.email
  for (const name of ['farm_subscriptions', 'farm_comps', 'profiles', 'county_boundaries', 'farm_api_keys', 'nope']) {
    await expectReject(
      () => db.query(`SELECT public.api_v1_list_resource('${farmA}', '${name}', NULL, 100, NULL, NULL)`),
      '22023',
      `unknown ${name}`,
    );
  }

  // 6. Write rejection + client table privileges
  await db.exec('BEGIN');
  await db.query(`SELECT public.api_v1_get_farm('${farmA}')`);
  await assert.rejects(
    () => db.exec(`INSERT INTO public.fields (id, farm_id, name, acreage) VALUES (gen_random_uuid(), '${farmA}', 'X', 1)`),
    /read-only transaction/,
    'get_farm marks the transaction read-only',
  );
  await db.exec('ROLLBACK');

  await db.exec('BEGIN');
  await db.query(`SELECT public.api_v1_get_fields('${farmA}', false, 10, NULL)`);
  await assert.rejects(
    () => db.exec(`UPDATE public.fields SET name = 'hack' WHERE id = '${fieldA1}'`),
    /read-only transaction/,
    'get_fields marks the transaction read-only',
  );
  await db.exec('ROLLBACK');

  await db.exec('BEGIN');
  await db.query(`SELECT public.api_v1_list_resource('${farmA}', 'plantings', NULL, 10, NULL, NULL)`);
  await assert.rejects(
    () => db.exec(`UPDATE public.plant_records SET crop = 'hack' WHERE id = '${plantA}'`),
    /read-only transaction/,
    'list_resource marks the transaction read-only',
  );
  await db.exec('ROLLBACK');

  const priv = (await db.query(`
    SELECT
      has_schema_privilege('anon', 'api_keys_private', 'USAGE') AS anon_schema,
      has_schema_privilege('authenticated', 'api_keys_private', 'USAGE') AS auth_schema,
      has_table_privilege('anon', 'api_keys_private.farm_api_keys', 'SELECT') AS anon_keys,
      has_table_privilege('authenticated', 'api_keys_private.farm_api_keys', 'SELECT') AS auth_keys,
      has_table_privilege('authenticated', 'api_keys_private.rate_limits', 'SELECT') AS auth_limits,
      has_table_privilege('authenticated', 'api_keys_private.request_log', 'SELECT') AS auth_log,
      has_function_privilege('authenticated', 'public.api_v1_get_farm(uuid)', 'EXECUTE') AS auth_get_farm,
      has_function_privilege('anon', 'public.create_farm_api_key(text)', 'EXECUTE') AS anon_create,
      has_function_privilege('authenticated', 'public.create_farm_api_key(text)', 'EXECUTE') AS auth_create
  `)).rows[0];
  assert.deepEqual(
    {
      anon_schema: priv.anon_schema,
      auth_schema: priv.auth_schema,
      anon_keys: priv.anon_keys,
      auth_keys: priv.auth_keys,
      auth_limits: priv.auth_limits,
      auth_log: priv.auth_log,
      auth_get_farm: priv.auth_get_farm,
      anon_create: priv.anon_create,
      auth_create: priv.auth_create,
    },
    {
      anon_schema: false,
      auth_schema: false,
      anon_keys: false,
      auth_keys: false,
      auth_limits: false,
      auth_log: false,
      auth_get_farm: false,
      anon_create: false,
      auth_create: true,
    },
  );

  await db.exec('SET ROLE authenticated');
  await assert.rejects(
    () => db.query('SELECT * FROM api_keys_private.farm_api_keys'),
    /permission denied/,
    'authenticated cannot read farm_api_keys',
  );
  await db.exec('RESET ROLE');
  await db.exec('SET ROLE anon');
  await assert.rejects(
    () => db.query('SELECT * FROM api_keys_private.farm_api_keys'),
    /permission denied/,
    'anon cannot read farm_api_keys',
  );
  await db.exec('RESET ROLE');

  // 7. Rate limit 60/min and 2000/day
  for (let i = 0; i < 58; i += 1) {
    const r = await auth(createdA.key, '/v1/ping');
    assert.equal(r.ok, true, `minute call ${i + 2}`);
  }
  const lastOk = await auth(createdA.key, '/v1/ping');
  assert.equal(lastOk.ok, true);
  assert.equal(lastOk.remaining_minute, 0);
  const minuteLimited = await auth(createdA.key, '/v1/ping');
  assert.equal(minuteLimited.ok, false);
  assert.equal(minuteLimited.status, 429);
  assert.equal(minuteLimited.retry_after > 0, true);

  await db.exec(`
    UPDATE api_keys_private.rate_limits
    SET request_count = 0
    WHERE key_id = '${createdA.id}' AND bucket_type = 'minute';
    UPDATE api_keys_private.rate_limits
    SET request_count = 2000
    WHERE key_id = '${createdA.id}' AND bucket_type = 'day';
  `);
  const dayLimited = await auth(createdA.key, '/v1/ping');
  assert.equal(dayLimited.ok, false);
  assert.equal(dayLimited.status, 429);
  assert.equal(dayLimited.retry_after > 0, true);

  await db.exec(`
    UPDATE api_keys_private.rate_limits
    SET request_count = 0
    WHERE key_id = '${createdA.id}';
  `);

  // regenerate: old key 401, new key works, prior label kept when p_label blank
  await as('ownerA');
  const regenerated = (await db.query('SELECT public.regenerate_farm_api_key() AS r')).rows[0].r;
  assert.match(regenerated.key, /^al_ro_/);
  assert.equal(regenerated.label, 'Farm A Key');
  assert.notEqual(regenerated.key, createdA.key);
  await asService();
  const oldAuth = await auth(createdA.key);
  assert.equal(oldAuth.ok, false);
  assert.equal(oldAuth.status, 401);
  const newAuth = await auth(regenerated.key);
  assert.equal(newAuth.ok, true);
  assert.equal(newAuth.key_id, regenerated.id);

  const keyRows = (await db.query(
    `SELECT id, revoked_at IS NOT NULL AS revoked FROM api_keys_private.farm_api_keys WHERE farm_id = '${farmA}' ORDER BY created_at`,
  )).rows;
  assert.equal(keyRows.length, 2);
  assert.equal(keyRows.filter((row) => row.revoked).length, 1);

  await as('ownerA');
  const revoked = (await db.query('SELECT public.revoke_farm_api_key() AS r')).rows[0].r;
  assert.equal(revoked.revoked, true);
  const stillThere = (await db.query(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE revoked_at IS NOT NULL)::int AS revoked_n
     FROM api_keys_private.farm_api_keys WHERE farm_id = '${farmA}'`,
  )).rows[0];
  assert.equal(stillThere.n, 2);
  assert.equal(stillThere.revoked_n, 2);
  await asService();
  const revokedAuth = await auth(regenerated.key);
  assert.equal(revokedAuth.ok, false);
  assert.equal(revokedAuth.status, 401);

  // Demote owner of farm B: existing key returns 403
  await db.exec(`UPDATE public.profiles SET farm_role = 'admin' WHERE id = '${users.ownerB}'`);
  const demoted = await auth(createdB.key);
  assert.equal(demoted.ok, false);
  assert.equal(demoted.status, 403);
  assert.match(demoted.error, /no longer the farm owner/);
  await db.exec(`UPDATE public.profiles SET farm_role = 'owner' WHERE id = '${users.ownerB}'`);

  // Downgrade complimentary farm to free: existing key returns 403
  await db.exec(`UPDATE public.farm_comps SET deleted_at = now() WHERE farm_id = '${farmComp}'`);
  const downgraded = await auth(compCreated.key);
  assert.equal(downgraded.ok, false);
  assert.equal(downgraded.status, 403);
  assert.match(downgraded.error, /active Pro plan/);

  // Free owner can still revoke after downgrade
  await as('ownerComp');
  const freeRevoke = (await db.query('SELECT public.revoke_farm_api_key() AS r')).rows[0].r;
  assert.equal(freeRevoke.revoked, true);

  // 10. 30-day retention prune
  await asService();
  await db.exec(`
    INSERT INTO api_keys_private.request_log (key_id, farm_id, endpoint, status_code, created_at)
    VALUES ('${createdA.id}', '${farmA}', '/old', 200, now() - interval '31 days');
    INSERT INTO api_keys_private.rate_limits (key_id, bucket_type, bucket_start, request_count)
    VALUES ('${createdA.id}', 'minute', now() - interval '3 days', 4)
    ON CONFLICT DO NOTHING;
  `);
  const before = (await db.query(`
    SELECT
      (SELECT count(*)::int FROM api_keys_private.request_log WHERE endpoint = '/old') AS old_logs,
      (SELECT count(*)::int FROM api_keys_private.rate_limits WHERE request_count = 4 AND bucket_start < now() - interval '2 days') AS old_limits
  `)).rows[0];
  assert.equal(before.old_logs, 1);
  assert.equal(before.old_limits, 1);
  await db.exec('SELECT api_keys_private.prune_old_request_logs()');
  const after = (await db.query(`
    SELECT
      (SELECT count(*)::int FROM api_keys_private.request_log WHERE endpoint = '/old') AS old_logs,
      (SELECT count(*)::int FROM api_keys_private.rate_limits WHERE request_count = 4 AND bucket_start < now() - interval '2 days') AS old_limits
  `)).rows[0];
  assert.equal(after.old_logs, 0);
  assert.equal(after.old_limits, 0);

  console.log('read-only API keys migration: all checks passed');
} finally {
  await db.close();
}
