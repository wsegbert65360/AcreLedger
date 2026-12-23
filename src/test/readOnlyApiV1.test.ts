import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { API_V1_RESOURCES, FARM_ENTITY_NAMES, FARM_ENTITY_REGISTRY } from '../../server/ai-assistant-tools';

const mocks = vi.hoisted(() => {
  const rpc = vi.fn();
  const from = vi.fn();
  const createClient = vi.fn();
  return { rpc, from, createClient };
});

vi.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => mocks.createClient(...args),
}));

import handler from '../../api/v1';

type RequestInput = Parameters<typeof handler>[0];
type ResponseInput = Parameters<typeof handler>[1];

const TOKEN = `al_ro_${'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ'}`;
const TOKEN_HASH = createHash('sha256').update(TOKEN, 'utf8').digest('hex');
const AUTH_HEADER = `Bearer ${TOKEN}`;

const SEASON_RESOURCES = [
  'plantings',
  'harvests',
  'sprays',
  'custom-sprays',
  'fertilizer',
  'tillage',
  'hay',
  'grain-movements',
];

function createResponse() {
  const headers = new Map<string, string>();
  const state: { status: number; body?: unknown; ended: boolean } = {
    status: 200,
    ended: false,
  };
  const response: ResponseInput = {
    setHeader(name, value) {
      headers.set(name, value);
      return response;
    },
    status(code) {
      state.status = code;
      return response;
    },
    json(body) {
      state.body = body;
      return response;
    },
    end() {
      state.ended = true;
    },
  };
  return { response, headers, state };
}

async function invoke(overrides: Partial<RequestInput> = {}) {
  const request: RequestInput = {
    method: 'GET',
    url: '/api/v1/farm',
    headers: {},
    ...overrides,
  };
  const result = createResponse();
  await handler(request, result.response);
  return result;
}

function authHeaders(extra: Record<string, string> = {}) {
  return { authorization: AUTH_HEADER, ...extra };
}

function installRpc() {
  mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === 'api_v1_authenticate_and_rate_limit') {
      return {
        data: {
          ok: true,
          farm_id: 'farm-1',
          key_id: 'key-1',
          remaining_minute: 59,
          remaining_day: 1999,
        },
        error: null,
      };
    }
    if (name === 'api_v1_get_farm') {
      return { data: { id: args.p_farm_id, name: 'North Farm' }, error: null };
    }
    if (name === 'api_v1_get_summary') {
      return { data: { farm_id: args.p_farm_id, season: args.p_season }, error: null };
    }
    if (name === 'api_v1_get_fields') {
      return {
        data: {
          data: [],
          next_cursor: null,
          limit: args.p_limit,
          include_geometry: args.p_include_geometry,
        },
        error: null,
      };
    }
    if (name === 'api_v1_list_resource') {
      return {
        data: { data: [], next_cursor: null, limit: args.p_limit, resource: args.p_resource },
        error: null,
      };
    }
    return { data: null, error: { message: `unexpected rpc ${name}` } };
  });
}

describe('read-only API v1', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    process.env.ALLOWED_ORIGINS = 'https://acreledger.example,capacitor://localhost';
    mocks.rpc.mockReset();
    mocks.from.mockReset();
    mocks.createClient.mockReset();
    mocks.createClient.mockImplementation(() => ({ rpc: mocks.rpc, from: mocks.from }));
    installRpc();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    expect(mocks.from).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe('openapi.json', () => {
    it('returns an OpenAPI 3.1 document without auth', async () => {
      const { state, headers } = await invoke({ url: '/api/v1/openapi.json' });
      expect(state.status).toBe(200);
      expect(headers.get('Cache-Control')).toBe('public, max-age=300');
      expect(mocks.rpc).not.toHaveBeenCalled();
      expect(mocks.createClient).not.toHaveBeenCalled();

      const spec = state.body as {
        openapi: string;
        info: { title: string; version: string; description: string };
        servers: Array<{ url: string }>;
        components: {
          securitySchemes: { bearerAuth: { type: string; scheme: string; description?: string; bearerFormat?: string } };
          parameters: Record<string, { name: string; schema: Record<string, unknown> }>;
          responses: Record<string, { headers?: Record<string, unknown> }>;
        };
        paths: Record<string, { get?: { parameters?: Array<Record<string, unknown>>; responses?: Record<string, unknown> } }>;
      };

      expect(spec.openapi).toBe('3.1.0');
      expect(spec.info.title).toBe('AcreLedger Read-Only API');
      expect(spec.info.version).toBe('1.0.0');
      expect(spec.info.description).toMatch(/Pro \+ Owner-only/);
      expect(spec.info.description).toMatch(/read-only/i);
      expect(spec.info.description).toMatch(/60/);
      expect(spec.info.description).toMatch(/2,000/);
      expect(spec.servers).toEqual([{ url: 'https://www.acreledger.app' }]);
      expect(spec.components.securitySchemes.bearerAuth).toMatchObject({
        type: 'http',
        scheme: 'bearer',
      });
      expect(JSON.stringify(spec.components.securitySchemes.bearerAuth)).toContain('al_ro_');

      for (const path of ['/api/v1/openapi.json', '/api/v1/farm', '/api/v1/summary', '/api/v1/fields', '/api/v1/{resource}']) {
        expect(spec.paths[path]?.get, path).toBeTruthy();
      }

      const resourceParam = spec.paths['/api/v1/{resource}']?.get?.parameters?.find(param => param.name === 'resource');
      expect(resourceParam?.schema).toMatchObject({ enum: API_V1_RESOURCES.map(resource => resource.slug) });
      expect(spec.components.parameters.season?.name).toBe('season');
      expect(spec.components.parameters.include_geometry?.schema).toMatchObject({ type: 'boolean', default: false });
      expect(spec.components.parameters.limit?.schema).toMatchObject({
        type: 'integer',
        minimum: 1,
        maximum: 500,
        default: 100,
      });
      expect(spec.components.parameters.cursor?.name).toBe('cursor');
      expect(spec.components.parameters.updated_since?.schema).toMatchObject({ format: 'date-time' });

      const documented = JSON.stringify(spec);
      for (const code of ['400', '401', '403', '404', '405', '429', '500']) {
        expect(documented).toContain(`"${code}"`);
      }
      expect(documented).toContain('Retry-After');
      expect(spec.components.responses['429']?.headers).toHaveProperty('Retry-After');
    });

    it('answers HEAD with headers and an empty body', async () => {
      const { state, headers } = await invoke({ method: 'HEAD', url: '/api/v1/openapi.json' });
      expect(state.status).toBe(200);
      expect(state.ended).toBe(true);
      expect(state.body).toBeUndefined();
      expect(headers.get('Cache-Control')).toBe('public, max-age=300');
      expect(mocks.rpc).not.toHaveBeenCalled();
    });
  });

  describe('methods', () => {
    it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s returns 405 with Allow: GET, HEAD', async (method) => {
      const { state, headers } = await invoke({
        method,
        url: '/api/v1/farm',
        headers: authHeaders(),
      });
      expect(state.status).toBe(405);
      expect(state.body).toEqual({ error: 'Method not allowed' });
      expect(headers.get('Allow')).toBe('GET, HEAD');
      expect(mocks.rpc).not.toHaveBeenCalled();
    });
  });

  describe('query-string keys', () => {
    it.each(['api_key', 'apikey', 'key', 'token', 'access_token', 'auth'])(
      'rejects %s with 400',
      async (name) => {
        const { state } = await invoke({
          url: `/api/v1/openapi.json?${name}=secret`,
        });
        expect(state.status).toBe(400);
        expect(state.body).toEqual({
          error: 'API keys must be passed via the Authorization: Bearer header only.',
        });
        expect(mocks.rpc).not.toHaveBeenCalled();
      },
    );

    it('rejects any value that starts with al_ro_', async () => {
      const { state } = await invoke({ url: '/api/v1/farm?cursor=al_ro_not-a-header' });
      expect(state.status).toBe(400);
      expect(state.body).toEqual({
        error: 'API keys must be passed via the Authorization: Bearer header only.',
      });
      expect(mocks.createClient).not.toHaveBeenCalled();
    });
  });

  describe('CORS', () => {
    it('allows a request with no Origin', async () => {
      const { state, headers } = await invoke({ url: '/api/v1/openapi.json' });
      expect(state.status).toBe(200);
      expect(headers.get('Access-Control-Allow-Origin')).toBeUndefined();
    });

    it('echoes an allowed Origin', async () => {
      const { state, headers } = await invoke({
        url: '/api/v1/openapi.json',
        headers: { origin: 'https://acreledger.example' },
      });
      expect(state.status).toBe(200);
      expect(headers.get('Access-Control-Allow-Origin')).toBe('https://acreledger.example');
      expect(headers.get('Vary')).toBe('Origin');
    });

    it('rejects an unknown Origin', async () => {
      const { state, headers } = await invoke({
        url: '/api/v1/farm',
        headers: { origin: 'https://attacker.example', authorization: AUTH_HEADER },
      });
      expect(state.status).toBe(403);
      expect(state.body).toEqual({ error: 'Origin not allowed' });
      expect(headers.get('Access-Control-Allow-Origin')).toBeUndefined();
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it('rejects a browser Origin when the allowlist is empty', async () => {
      delete process.env.ALLOWED_ORIGINS;
      const { state } = await invoke({
        url: '/api/v1/openapi.json',
        headers: { origin: 'https://acreledger.example' },
      });
      expect(state.status).toBe(403);
    });

    it('answers allowed preflight with CORS headers', async () => {
      const { state, headers } = await invoke({
        method: 'OPTIONS',
        url: '/api/v1/farm',
        headers: { origin: 'capacitor://localhost' },
      });
      expect(state.status).toBe(204);
      expect(state.ended).toBe(true);
      expect(state.body).toBeUndefined();
      expect(headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost');
      expect(headers.get('Access-Control-Allow-Methods')).toBe('GET, HEAD, OPTIONS');
      expect(headers.get('Access-Control-Allow-Headers')).toBe('Authorization');
      expect(headers.get('Vary')).toBe('Origin');
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it('rejects preflight from an unknown Origin', async () => {
      const { state } = await invoke({
        method: 'OPTIONS',
        url: '/api/v1/farm',
        headers: { origin: 'https://attacker.example' },
      });
      expect(state.status).toBe(403);
    });
  });

  describe('authorization', () => {
    it.each([
      ['missing', {}],
      ['empty bearer', { authorization: 'Bearer ' }],
      ['wrong scheme', { authorization: `Basic ${TOKEN}` }],
      ['short token', { authorization: 'Bearer al_ro_abc' }],
      ['42 chars', { authorization: `Bearer al_ro_${'a'.repeat(42)}` }],
      ['44 chars', { authorization: `Bearer al_ro_${'a'.repeat(44)}` }],
      ['plus in token', { authorization: `Bearer al_ro_${'a'.repeat(42)}+` }],
    ])('rejects a %s header with 401', async (label, headers) => {
      const { state, headers: responseHeaders } = await invoke({
        url: '/api/v1/farm',
        headers,
      });
      expect(state.status, label).toBe(401);
      expect(state.body).toEqual({ error: 'Missing or invalid authorization header' });
      expect(responseHeaders.get('WWW-Authenticate')).toBe('Bearer realm="AcreLedger Read-Only API"');
      expect(mocks.rpc).not.toHaveBeenCalled();
      expect(mocks.createClient).not.toHaveBeenCalled();
    });

    it('hashes the bearer token and calls the auth and read RPCs', async () => {
      const { state, headers } = await invoke({
        url: '/api/v1/farm',
        headers: authHeaders(),
      });
      expect(state.status).toBe(200);
      expect(state.body).toEqual({ id: 'farm-1', name: 'North Farm' });
      expect(headers.get('Cache-Control')).toBe('no-store');
      expect(headers.get('X-RateLimit-Remaining-Minute')).toBe('59');
      expect(headers.get('X-RateLimit-Remaining-Day')).toBe('1999');
      expect(TOKEN_HASH).toMatch(/^[a-f0-9]{64}$/);
      expect(mocks.createClient).toHaveBeenCalledWith(
        'https://example.supabase.co',
        'service-role-key',
        {
          auth: {
            autoRefreshToken: false,
            persistSession: false,
            detectSessionInUrl: false,
          },
        },
      );
      expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'api_v1_authenticate_and_rate_limit', {
        p_key_hash: TOKEN_HASH,
        p_endpoint: '/api/v1/farm',
      });
      expect(mocks.rpc).toHaveBeenNthCalledWith(2, 'api_v1_get_farm', { p_farm_id: 'farm-1' });
      expect(mocks.from).not.toHaveBeenCalled();
    });

    it('returns the auth RPC status and error', async () => {
      mocks.rpc.mockResolvedValueOnce({
        data: { ok: false, status: 403, error: 'Read-only API access requires an active Pro plan' },
        error: null,
      });
      const { state, headers } = await invoke({ url: '/api/v1/farm', headers: authHeaders() });
      expect(state.status).toBe(403);
      expect(state.body).toEqual({ error: 'Read-only API access requires an active Pro plan' });
      expect(headers.get('Retry-After')).toBeUndefined();
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
    });

    it('sets Retry-After when the minute bucket is exhausted', async () => {
      mocks.rpc.mockResolvedValueOnce({
        data: { ok: false, status: 429, error: 'Rate limit exceeded', retry_after: 17 },
        error: null,
      });
      const { state, headers } = await invoke({ url: '/api/v1/summary', headers: authHeaders() });
      expect(state.status).toBe(429);
      expect(state.body).toEqual({ error: 'Rate limit exceeded' });
      expect(headers.get('Retry-After')).toBe('17');
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
    });

    it('defaults Retry-After to 60 seconds', async () => {
      mocks.rpc.mockResolvedValueOnce({
        data: { ok: false, status: 429, error: 'Rate limit exceeded' },
        error: null,
      });
      const { headers } = await invoke({ url: '/api/v1/fields', headers: authHeaders() });
      expect(headers.get('Retry-After')).toBe('60');
    });
  });

  describe('routes', () => {
    it('strips the query string and trailing slash from the auth endpoint', async () => {
      await invoke({ url: '/api/v1/farm/?unused=1', headers: authHeaders() });
      expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'api_v1_authenticate_and_rate_limit', {
        p_key_hash: TOKEN_HASH,
        p_endpoint: '/api/v1/farm',
      });
    });

    it('passes an optional season to the summary RPC', async () => {
      const withSeason = await invoke({ url: '/api/v1/summary?season=2026', headers: authHeaders() });
      expect(withSeason.state.status).toBe(200);
      expect(withSeason.state.body).toEqual({ farm_id: 'farm-1', season: 2026 });
      expect(mocks.rpc).toHaveBeenCalledWith('api_v1_get_summary', {
        p_farm_id: 'farm-1',
        p_season: 2026,
      });

      mocks.rpc.mockClear();
      installRpc();
      const withoutSeason = await invoke({ url: '/api/v1/summary', headers: authHeaders() });
      expect(withoutSeason.state.body).toEqual({ farm_id: 'farm-1', season: null });
      expect(mocks.rpc).toHaveBeenCalledWith('api_v1_get_summary', {
        p_farm_id: 'farm-1',
        p_season: null,
      });
    });

    it('defaults include_geometry to false and passes true when set', async () => {
      const defaults = await invoke({ url: '/api/v1/fields', headers: authHeaders() });
      expect(defaults.state.status).toBe(200);
      expect(mocks.rpc).toHaveBeenCalledWith('api_v1_get_fields', {
        p_farm_id: 'farm-1',
        p_include_geometry: false,
        p_limit: 100,
        p_cursor: null,
      });

      mocks.rpc.mockClear();
      installRpc();
      const withGeometry = await invoke({
        url: '/api/v1/fields?include_geometry=true&limit=25&cursor=field-9',
        headers: authHeaders(),
      });
      expect(withGeometry.state.status).toBe(200);
      expect(mocks.rpc).toHaveBeenCalledWith('api_v1_get_fields', {
        p_farm_id: 'farm-1',
        p_include_geometry: true,
        p_limit: 25,
        p_cursor: 'field-9',
      });
    });

    it('routes every resource slug and rejects unknown or excluded names', async () => {
      expect(API_V1_RESOURCES).toHaveLength(18);
      for (const resource of API_V1_RESOURCES) {
        mocks.rpc.mockClear();
        installRpc();
        const { state } = await invoke({
          url: `/api/v1/${resource.slug}`,
          headers: authHeaders(),
        });
        expect(state.status, resource.slug).toBe(200);
        expect(mocks.rpc).toHaveBeenCalledWith('api_v1_list_resource', {
          p_farm_id: 'farm-1',
          p_resource: resource.slug,
          p_season: null,
          p_limit: 100,
          p_cursor: null,
          p_updated_since: null,
        });
      }

      for (const name of ['farm_subscriptions', 'profiles', 'county_boundaries', 'cattle_groups', 'nope']) {
        mocks.rpc.mockClear();
        installRpc();
        const { state } = await invoke({ url: `/api/v1/${name}`, headers: authHeaders() });
        expect(state.status, name).toBe(404);
        expect(state.body).toEqual({ error: 'Not found' });
        expect(mocks.rpc).toHaveBeenCalledTimes(1);
        expect(mocks.rpc).toHaveBeenCalledWith('api_v1_authenticate_and_rate_limit', expect.objectContaining({
          p_endpoint: `/api/v1/${name}`,
        }));
      }
    });

    it('passes season, limit, cursor, and updated_since through to a resource', async () => {
      const { state } = await invoke({
        url: '/api/v1/equipment?season=2024&limit=10&cursor=rec-1&updated_since=2026-04-01T15:04:05-05:00',
        headers: authHeaders(),
      });
      expect(state.status).toBe(200);
      expect(mocks.rpc).toHaveBeenCalledWith('api_v1_list_resource', {
        p_farm_id: 'farm-1',
        p_resource: 'equipment',
        p_season: 2024,
        p_limit: 10,
        p_cursor: 'rec-1',
        p_updated_since: '2026-04-01T15:04:05-05:00',
      });
    });

    it.each([
      ['/api/v1/summary?season=1999', 'season'],
      ['/api/v1/summary?season=2101', 'season'],
      ['/api/v1/plantings?season=abc', 'season'],
      ['/api/v1/fields?limit=0', 'limit'],
      ['/api/v1/fields?limit=501', 'limit'],
      ['/api/v1/bins?limit=10.5', 'limit'],
      ['/api/v1/equipment?updated_since=2026-04-01', 'updated_since'],
      ['/api/v1/equipment?updated_since=not-a-date', 'updated_since'],
      ['/api/v1/fields?include_geometry=yes', 'include_geometry'],
    ])('%s returns 400', async (url, word) => {
      const { state } = await invoke({ url, headers: authHeaders() });
      expect(state.status).toBe(400);
      expect(JSON.stringify(state.body)).toContain(word === 'include_geometry' ? 'include_geometry' : `Invalid ${word}`);
      expect(mocks.rpc).not.toHaveBeenCalledWith('api_v1_get_fields', expect.anything());
      expect(mocks.rpc).not.toHaveBeenCalledWith('api_v1_get_summary', expect.anything());
      expect(mocks.rpc).not.toHaveBeenCalledWith('api_v1_list_resource', expect.anything());
    });

    it('refuses updated_since wherever edits would be missed', async () => {
      const supported = API_V1_RESOURCES.filter(resource => resource.supportsUpdatedSince).map(resource => resource.slug);
      expect(supported).toEqual(['equipment', 'maintenance', 'cattle', 'county-assignments']);
      const refused = ['fields', ...API_V1_RESOURCES.map(resource => resource.slug)]
        .filter(slug => !(supported as string[]).includes(slug));
      for (const slug of refused) {
        mocks.rpc.mockClear();
        const { state } = await invoke({
          url: `/api/v1/${slug}?updated_since=2026-04-01T00:00:00Z`,
          headers: authHeaders(),
        });
        expect(state.status, slug).toBe(400);
        expect(JSON.stringify(state.body), slug).toContain('updated_since is not supported');
        expect(mocks.rpc, slug).toHaveBeenCalledTimes(1);
      }
    });

    it('returns HEAD status and headers with an empty body', async () => {
      const { state, headers } = await invoke({
        method: 'HEAD',
        url: '/api/v1/fields?include_geometry=true',
        headers: authHeaders(),
      });
      expect(state.status).toBe(200);
      expect(state.ended).toBe(true);
      expect(state.body).toBeUndefined();
      expect(headers.get('Cache-Control')).toBe('no-store');
      expect(headers.get('X-RateLimit-Remaining-Minute')).toBe('59');
      expect(mocks.rpc).toHaveBeenCalledWith('api_v1_get_fields', expect.objectContaining({
        p_include_geometry: true,
      }));
    });
  });
});

describe('shared farm catalog', () => {
  it('keeps cattle out of Ask the Book and covers it in the shared registry', () => {
    expect(FARM_ENTITY_NAMES.some(name => /cattle/i.test(name))).toBe(false);
    expect(FARM_ENTITY_REGISTRY.cattle_groups).toMatchObject({
      table: 'cattle_groups',
      farmScope: 'farm_id',
      softDelete: true,
    });
    expect(FARM_ENTITY_REGISTRY.cattle_moves.table).toBe('cattle_moves');
    expect(FARM_ENTITY_REGISTRY.cattle_events.table).toBe('cattle_events');
    expect(FARM_ENTITY_REGISTRY.cattle_treatments.table).toBe('cattle_treatments');
    expect(FARM_ENTITY_REGISTRY.county_assignments).toMatchObject({
      table: 'county_assignments',
      farmScope: 'farm_id',
      softDelete: true,
    });
    expect(FARM_ENTITY_REGISTRY.farm_rainfall_slots).toMatchObject({
      table: 'farm_rainfall_slots',
      farmScope: 'farm_id',
    });
    expect(FARM_ENTITY_REGISTRY.field_rainfall_daily).toMatchObject({
      table: 'field_rainfall_daily',
      farmScope: 'field_relation',
    });
    expect(FARM_ENTITY_REGISTRY.farm_rainfall_daily.table).toBe('farm_rainfall_daily');
  });

  it('lists the 18 read-only resources and their season support', () => {
    expect(API_V1_RESOURCES.map(resource => resource.slug)).toEqual([
      'plantings',
      'harvests',
      'sprays',
      'custom-sprays',
      'fertilizer',
      'tillage',
      'hay',
      'grain-movements',
      'bins',
      'equipment',
      'maintenance',
      'cattle',
      'rainfall',
      'recipes',
      'seeds',
      'fsa-tracts',
      'work-requests',
      'county-assignments',
    ]);
    expect(API_V1_RESOURCES.filter(resource => resource.supportsSeason).map(resource => resource.slug))
      .toEqual(SEASON_RESOURCES);
    expect(API_V1_RESOURCES.find(resource => resource.slug === 'cattle')?.tables).toEqual([
      'cattle_groups',
      'cattle_moves',
      'cattle_events',
      'cattle_treatments',
    ]);
    expect(API_V1_RESOURCES.find(resource => resource.slug === 'rainfall')?.tables).toEqual([
      'farm_rainfall_slots',
      'farm_rainfall_daily',
      'field_rainfall_daily',
    ]);
    expect(API_V1_RESOURCES.find(resource => resource.slug === 'county-assignments')?.tables).toEqual([
      'county_assignments',
    ]);
    for (const resource of API_V1_RESOURCES) {
      expect(resource.description.length, resource.slug).toBeGreaterThan(0);
      expect(resource.tables.length, resource.slug).toBeGreaterThan(0);
    }
  });
});
