import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { checkNewFarmMigrations } from './farm-table-migration-guard.mjs';

const root = resolve(import.meta.dirname, '..');
const migrationDir = resolve(root, 'supabase/migrations');
const config = await readFile(resolve(root, 'supabase/config.toml'), 'utf8');
const files = (await readdir(migrationDir)).filter((file) => file.endsWith('.sql')).sort();

assert(files.length > 0, 'No Supabase migrations were found.');
for (const file of files) {
  assert.match(file, /^\d{14}_[a-z0-9_]+\.sql$/, `Invalid migration filename: ${file}`);
}
assert.equal(new Set(files.map((file) => file.slice(0, 14))).size, files.length, 'Migration timestamps must be unique.');
assert.match(config, /\[db\.seed\][\s\S]*?enabled\s*=\s*false/, 'Seed execution must stay disabled until canonical seed data exists.');
assert.match(config, /\[db\.seed\][\s\S]*?sql_paths\s*=\s*\[\]/, 'Disabled seed configuration must not reference missing files.');

const migrationSql = new Map();
for (const file of files) {
  migrationSql.set(file, await readFile(resolve(migrationDir, file), 'utf8'));
}

const first = migrationSql.get(files[0]);
const createsCoreSchema = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:public\.)?harvest_records\b/i.test(first)
  && /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:public\.)?grain_movements\b/i.test(first);

if (!createsCoreSchema) {
  throw new Error(
    `Database bootstrap blocker: ${files[0]} mutates an assumed pre-existing schema. `
    + 'Obtain an authoritative schema-only dump from the linked production project, review it for secrets/ownership, '
    + 'and establish a reconciled baseline before claiming that `supabase db reset` is reproducible.',
  );
}

function stripSql(sql) {
  return sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

const created = new Set();
const altered = new Map();
const createRe = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+(?:ONLY\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi;
const alterRe = /ALTER\s+TABLE(?:\s+IF\s+EXISTS)?\s+(?:ONLY\s+)?(?:public\.)?([a-z_][a-z0-9_]*)/gi;
for (const file of files) {
  const sql = stripSql(migrationSql.get(file));
  for (const match of sql.matchAll(createRe)) created.add(match[1].toLowerCase());
  for (const match of sql.matchAll(alterRe)) {
    const table = match[1].toLowerCase();
    if (table === 'public' || altered.has(table)) continue;
    altered.set(table, file);
  }
}
const neverCreated = [...altered.keys()].filter((table) => !created.has(table)).sort();

const db = new PGlite();
let applied = 0;
let replayFailure = null;
try {
  // Supabase supplies these roles and auth helper before project migrations run.
  // Recreate only that platform bootstrap in the disposable PostgreSQL fixture.
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_app_meta_data jsonb DEFAULT '{}'::jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      'SELECT NULL::uuid';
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
  for (const file of files) {
    try {
      await db.exec(migrationSql.get(file));
      applied += 1;
    } catch (err) {
      const message = (err && err.message ? err.message : String(err)).split('\n')[0];
      replayFailure = { file, message };
      break;
    }
  }
  if (!replayFailure) {
    await db.exec(`
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        'SELECT ''10000000-0000-0000-0000-000000000001''::uuid';
      INSERT INTO auth.users(id, email) VALUES (auth.uid(), 'fixture@example.invalid');
      INSERT INTO public.farms(id, name) VALUES (auth.uid(), 'Fixture');
      UPDATE public.profiles SET farm_id = auth.uid(), farm_role = 'owner', active_season = 2026 WHERE id = auth.uid();
      INSERT INTO public.county_assignments(farm_id, subject_type, subject_key, tract_key, clu_number, method)
        VALUES (auth.uid(), 'clu', 'tract:1', 'tract', '1', 'unresolved');
      UPDATE public.county_assignments SET review_status='reviewed';
      UPDATE public.county_assignments SET deleted_at=now();
    `);
    assert.equal((await db.query("select count(*)::int as n from public.county_assignment_history")).rows[0].n, 3);
    const file = { _pre_season_reset: true, _rollback_tables: ['cattle_groups','equipment','county_assignments','cattle_treatments'],
      equipment: [], cattle_groups: [], cattle_treatments: [], county_assignments: [] };
    await db.query('select public.restore_farm_backup($1::jsonb, null)', [JSON.stringify(file)]);
    const undo = await db.query('select public._pre_season_payload_for_undo($1::jsonb, auth.uid()) as snapshot', [JSON.stringify(file)]);
    assert.equal('equipment' in undo.rows[0].snapshot, false);
  }
} finally {
  await db.close();
}

if (replayFailure || neverCreated.length > 0) {
  const replayText = replayFailure
    ? `Disposable PostgreSQL replay applied ${applied} migration(s), then ${replayFailure.file} failed: ${replayFailure.message}.`
    : 'Disposable PostgreSQL replay completed, but later migrations still alter relations that this history never creates.';
  const missingText = neverCreated.length > 0
    ? ` Relations altered without any CREATE TABLE in supabase/migrations: ${neverCreated.join(', ')}.`
    : '';
  throw new Error(
    'Database bootstrap blocker: `supabase db reset` is not reproducible. '
    + `${files[0]} reconstructs public.harvest_records and public.grain_movements only; it is not an authoritative schema-only dump. `
    + `${replayText}${missingText} `
    + 'Obtain a schema-only dump from the linked production project, review it for secrets and ownership, '
    + 'and replace the reconstruction before claiming that reset is reproducible.',
  );
}

const farmTableProblems = checkNewFarmMigrations(
  files.map((file) => ({ name: file, sql: migrationSql.get(file) })),
);
if (farmTableProblems.length > 0) {
  throw new Error(
    'New farm-owned tables after 20261110190000 must enable RLS, grant no DELETE to client roles, '
    + `grant nothing to anon, and keep deleted_at IS NULL on client SELECT policies.\n${farmTableProblems.join('\n')}`,
  );
}

console.log(`Verified ${files.length} ordered Supabase migrations, deterministic seed configuration, a disposable PostgreSQL replay, and the new-farm-table guard.`);
