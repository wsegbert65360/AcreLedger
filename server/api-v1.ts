import { API_V1_RESOURCES } from './ai-assistant-tools.js';

export const QUERY_API_KEY_ERROR =
  'API keys must be passed via the Authorization: Bearer header only.';

const FORBIDDEN_QUERY_KEYS = new Set([
  'api_key',
  'apikey',
  'key',
  'token',
  'access_token',
  'auth',
]);

const SEASON_MIN = 2000;
const SEASON_MAX = 2100;
const LIMIT_MIN = 1;
const LIMIT_MAX = 500;
const DEFAULT_LIMIT = 100;

const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-](\d{2}):(\d{2}))$/;

export interface PageQuery {
  limit: number;
  cursor: string | null;
}

export interface SummaryQuery {
  season: number | null;
}

export interface FieldsQuery extends PageQuery {
  includeGeometry: boolean;
}

export interface ListQuery extends PageQuery {
  season: number | null;
  updatedSince: string | null;
}

export type QueryParse<T> = { ok: true; value: T } | { ok: false; error: string };

export type ApiV1Route =
  | { kind: 'openapi'; endpoint: string }
  | { kind: 'farm'; endpoint: string }
  | { kind: 'summary'; endpoint: string }
  | { kind: 'fields'; endpoint: string }
  | { kind: 'resource'; endpoint: string; slug: string; supportsSeason: boolean; supportsUpdatedSince: boolean }
  | { kind: 'not_found'; endpoint: string };

export type AuthDecision =
  | { ok: true; farmId: string; remainingMinute: number; remainingDay: number }
  | { ok: false; status: 401 | 403 | 429; error: string; retryAfter?: number };

export type CorsDecision = { allowed: true; origin: string | null } | { allowed: false };

interface OpenApiResponseObject {
  description: string;
  headers?: Record<string, unknown>;
  content?: Record<string, unknown>;
}

interface OpenApiOperation {
  summary: string;
  description: string;
  operationId: string;
  security?: Array<Record<string, string[]>>;
  parameters?: unknown[];
  responses: Record<string, OpenApiResponseObject>;
}

export function getAllowedOrigins(): Set<string> {
  const raw = process.env.ALLOWED_ORIGINS;
  if (!raw) return new Set();
  return new Set(raw.split(',').map(part => part.trim()).filter(Boolean));
}

export function resolveCors(origin: string | undefined): CorsDecision {
  if (!origin) return { allowed: true, origin: null };
  if (getAllowedOrigins().has(origin)) return { allowed: true, origin };
  return { allowed: false };
}

export function queryCarriesApiKey(params: URLSearchParams): boolean {
  for (const key of params.keys()) {
    if (FORBIDDEN_QUERY_KEYS.has(key.toLowerCase())) return true;
  }
  for (const value of params.values()) {
    if (value.trim().startsWith('al_ro_')) return true;
  }
  return false;
}

function normalizePathname(pathname: string): string {
  const withSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const collapsed = withSlash.replace(/\/{2,}/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) return collapsed.replace(/\/+$/, '');
  return collapsed || '/';
}

export function parseRequestUrl(rawUrl: string | undefined): { pathname: string; searchParams: URLSearchParams } {
  const raw = rawUrl?.trim() ? rawUrl.trim() : '/';
  try {
    const url = new URL(raw, 'https://acreledger.app');
    return {
      pathname: normalizePathname(url.pathname),
      searchParams: url.searchParams,
    };
  } catch {
    const queryAt = raw.indexOf('?');
    const path = queryAt === -1 ? raw : raw.slice(0, queryAt);
    const search = queryAt === -1 ? '' : raw.slice(queryAt);
    return {
      pathname: normalizePathname(path),
      searchParams: new URLSearchParams(search),
    };
  }
}

export function matchApiV1Route(pathname: string): ApiV1Route {
  const normalized = normalizePathname(pathname);
  const prefix = '/api/v1';
  if (normalized !== prefix && !normalized.startsWith(`${prefix}/`)) {
    return { kind: 'not_found', endpoint: normalized || '/' };
  }
  const rest = normalized.slice(prefix.length);
  const segments = rest.split('/').filter(Boolean);
  if (segments.length !== 1) return { kind: 'not_found', endpoint: normalized };
  const segment = segments[0] ?? '';
  if (segment === 'openapi.json') return { kind: 'openapi', endpoint: normalized };
  if (segment === 'farm') return { kind: 'farm', endpoint: normalized };
  if (segment === 'summary') return { kind: 'summary', endpoint: normalized };
  if (segment === 'fields') return { kind: 'fields', endpoint: normalized };
  const resource = API_V1_RESOURCES.find(item => item.slug === segment);
  if (!resource) return { kind: 'not_found', endpoint: normalized };
  return {
    kind: 'resource',
    endpoint: normalized,
    slug: resource.slug,
    supportsSeason: resource.supportsSeason,
    supportsUpdatedSince: resource.supportsUpdatedSince,
  };
}

function singleValue(params: URLSearchParams, name: string): QueryParse<string | null> {
  const values = params.getAll(name);
  if (values.length === 0) return { ok: true, value: null };
  if (values.length > 1) return { ok: false, error: `Invalid ${name}. Pass it once.` };
  return { ok: true, value: values[0] ?? '' };
}

function parseSeason(params: URLSearchParams): QueryParse<number | null> {
  const raw = singleValue(params, 'season');
  if (!raw.ok) return raw;
  if (raw.value === null || raw.value === '') {
    if (raw.value === '') return { ok: false, error: 'Invalid season. Use an integer from 2000 to 2100.' };
    return { ok: true, value: null };
  }
  if (!/^\d{4}$/.test(raw.value)) {
    return { ok: false, error: 'Invalid season. Use an integer from 2000 to 2100.' };
  }
  const year = Number(raw.value);
  if (year < SEASON_MIN || year > SEASON_MAX) {
    return { ok: false, error: 'Invalid season. Use an integer from 2000 to 2100.' };
  }
  return { ok: true, value: year };
}

function parseLimit(params: URLSearchParams): QueryParse<number> {
  const raw = singleValue(params, 'limit');
  if (!raw.ok) return raw;
  if (raw.value === null || raw.value === '') {
    if (raw.value === '') return { ok: false, error: 'Invalid limit. Use an integer from 1 to 500.' };
    return { ok: true, value: DEFAULT_LIMIT };
  }
  if (!/^\d+$/.test(raw.value)) {
    return { ok: false, error: 'Invalid limit. Use an integer from 1 to 500.' };
  }
  const limit = Number(raw.value);
  if (!Number.isInteger(limit) || limit < LIMIT_MIN || limit > LIMIT_MAX) {
    return { ok: false, error: 'Invalid limit. Use an integer from 1 to 500.' };
  }
  return { ok: true, value: limit };
}

export function isIsoDateTime(value: string): boolean {
  const match = ISO_DATE_TIME.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 60) return false;
  if (match[8] !== 'Z') {
    const zoneHour = Number(match[9]);
    const zoneMinute = Number(match[10]);
    if (zoneHour > 23 || zoneMinute > 59) return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year
    || probe.getUTCMonth() !== month - 1
    || probe.getUTCDate() !== day
  ) return false;
  return Number.isFinite(Date.parse(value));
}

function parseUpdatedSince(params: URLSearchParams, supported: boolean): QueryParse<string | null> {
  const raw = singleValue(params, 'updated_since');
  if (!raw.ok) return raw;
  if (raw.value === null) return { ok: true, value: null };
  // Refuse rather than ignore: a caller polling for edits must not be told "nothing changed".
  if (!supported) {
    return { ok: false, error: 'updated_since is not supported here. Read the full list instead.' };
  }
  if (!isIsoDateTime(raw.value)) {
    return { ok: false, error: 'Invalid updated_since. Use an ISO 8601 date-time.' };
  }
  return { ok: true, value: raw.value };
}

function parseCursor(params: URLSearchParams): QueryParse<string | null> {
  const raw = singleValue(params, 'cursor');
  if (!raw.ok) return raw;
  if (raw.value === null) return { ok: true, value: null };
  const trimmed = raw.value.trim();
  return { ok: true, value: trimmed.length > 0 ? trimmed : null };
}

function parsePageQuery(params: URLSearchParams): QueryParse<PageQuery> {
  const limit = parseLimit(params);
  if (!limit.ok) return limit;
  const cursor = parseCursor(params);
  if (!cursor.ok) return cursor;
  return { ok: true, value: { limit: limit.value, cursor: cursor.value } };
}

export function parseSummaryQuery(params: URLSearchParams): QueryParse<SummaryQuery> {
  const season = parseSeason(params);
  if (!season.ok) return season;
  return { ok: true, value: { season: season.value } };
}

export function parseFieldsQuery(params: URLSearchParams): QueryParse<FieldsQuery> {
  const page = parsePageQuery(params);
  if (!page.ok) return page;
  const updatedSince = parseUpdatedSince(params, false);
  if (!updatedSince.ok) return updatedSince;
  const raw = singleValue(params, 'include_geometry');
  if (!raw.ok) return raw;
  if (raw.value === null || raw.value === '') {
    if (raw.value === '') return { ok: false, error: 'Invalid include_geometry. Use true or false.' };
    return { ok: true, value: { ...page.value, includeGeometry: false } };
  }
  if (raw.value !== 'true' && raw.value !== 'false') {
    return { ok: false, error: 'Invalid include_geometry. Use true or false.' };
  }
  return { ok: true, value: { ...page.value, includeGeometry: raw.value === 'true' } };
}

export function parseListQuery(params: URLSearchParams, supportsUpdatedSince: boolean): QueryParse<ListQuery> {
  const season = parseSeason(params);
  if (!season.ok) return season;
  const page = parsePageQuery(params);
  if (!page.ok) return page;
  const updatedSince = parseUpdatedSince(params, supportsUpdatedSince);
  if (!updatedSince.ok) return updatedSince;
  return { ok: true, value: { season: season.value, ...page.value, updatedSince: updatedSince.value } };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      return asRecord(JSON.parse(value) as unknown);
    } catch {
      return null;
    }
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function readAuthResult(data: unknown): AuthDecision | null {
  const record = asRecord(data);
  if (!record) return null;
  if (record.ok === false) {
    const status = record.status;
    if (status !== 401 && status !== 403 && status !== 429) return null;
    const error = typeof record.error === 'string' && record.error.trim()
      ? record.error
      : 'Request failed';
    let retryAfter: number | undefined;
    if (typeof record.retry_after === 'number' && Number.isFinite(record.retry_after)) {
      retryAfter = Math.max(1, Math.ceil(record.retry_after));
    }
    return { ok: false, status, error, retryAfter };
  }
  if (record.ok !== true) return null;
  if (typeof record.farm_id !== 'string' || record.farm_id.length === 0) return null;
  if (typeof record.remaining_minute !== 'number' || !Number.isFinite(record.remaining_minute)) return null;
  if (typeof record.remaining_day !== 'number' || !Number.isFinite(record.remaining_day)) return null;
  return {
    ok: true,
    farmId: record.farm_id,
    remainingMinute: record.remaining_minute,
    remainingDay: record.remaining_day,
  };
}

export function readRpcFailure(error: unknown): { status: number; error: string } {
  const record = asRecord(error);
  const message = record && typeof record.message === 'string' ? record.message : '';
  const code = record && typeof record.code === 'string' ? record.code : '';
  if (code === '22023' || /invalid cursor/i.test(message)) {
    return { status: 400, error: 'Invalid cursor' };
  }
  if (/unknown resource/i.test(message)) {
    return { status: 404, error: 'Not found' };
  }
  return { status: 500, error: 'Internal server error' };
}

const errorSchema = { $ref: '#/components/schemas/Error' };

function jsonResponse(
  description: string,
  schema: Record<string, unknown>,
  headers?: Record<string, unknown>,
): OpenApiResponseObject {
  return {
    description,
    ...(headers ? { headers } : {}),
    content: { 'application/json': { schema } },
  };
}

function errorResponse(description: string, headers?: Record<string, unknown>): OpenApiResponseObject {
  return jsonResponse(description, errorSchema, headers);
}

const errorResponses: Record<string, OpenApiResponseObject> = {
  '400': errorResponse('The query string is invalid.'),
  '401': errorResponse('Missing or invalid API key.', {
    'WWW-Authenticate': {
      description: 'Bearer challenge.',
      schema: { type: 'string', example: 'Bearer realm="AcreLedger Read-Only API"' },
    },
  }),
  '403': errorResponse('The origin is not allowed, or the key is not an active Pro owner key.'),
  '404': errorResponse('The path is not a read-only API resource.'),
  '405': errorResponse('Only GET and HEAD are allowed.', {
    Allow: {
      description: 'Allowed methods.',
      schema: { type: 'string', example: 'GET, HEAD' },
    },
  }),
  '429': errorResponse('Rate limit exceeded.', {
    'Retry-After': {
      description: 'Seconds to wait before retrying.',
      schema: { type: 'integer', minimum: 1 },
    },
  }),
  '500': errorResponse('The server could not complete the request.'),
};

function publish(operation: OpenApiOperation): { get: OpenApiOperation; head: OpenApiOperation } {
  const headResponses: Record<string, OpenApiResponseObject> = {};
  for (const [status, response] of Object.entries(operation.responses)) {
    headResponses[status] = {
      description: response.description,
      ...(response.headers ? { headers: response.headers } : {}),
    };
  }
  const headId = operation.operationId.startsWith('get')
    ? `head${operation.operationId.slice(3)}`
    : `head${operation.operationId}`;
  return {
    get: operation,
    head: {
      ...operation,
      operationId: headId,
      description: `${operation.description} HEAD returns the same status codes and headers with an empty body.`,
      responses: headResponses,
    },
  };
}

function parameterRef(name: string): { $ref: string } {
  return { $ref: `#/components/parameters/${name}` };
}

export function buildOpenApiDocument(): {
  openapi: '3.1.0';
  info: { title: string; version: string; description: string };
  servers: Array<{ url: string }>;
  security: Array<{ bearerAuth: string[] }>;
  components: Record<string, unknown>;
  paths: Record<string, { get: OpenApiOperation; head: OpenApiOperation }>;
} {
  const resourceSlugs = API_V1_RESOURCES.map(resource => resource.slug);
  const seasonSlugs = API_V1_RESOURCES.filter(resource => resource.supportsSeason).map(resource => resource.slug);
  const updatedSinceSlugs = API_V1_RESOURCES.filter(resource => resource.supportsUpdatedSince).map(resource => resource.slug);
  const resourceCatalog = API_V1_RESOURCES.map(resource => {
    const season = resource.supportsSeason ? 'filtered by season' : 'not filtered by season';
    return `- ${resource.slug} (${resource.tables.join(', ')}): ${resource.description} ${season}.`;
  }).join('\n');

  const authenticated = (operation: OpenApiOperation) => publish(operation);

  return {
    openapi: '3.1.0',
    info: {
      title: 'AcreLedger Read-Only API',
      version: '1.0.0',
      description: [
        'Read-only API for one AcreLedger farm.',
        'Keys are Pro + Owner-only: the farm must be on an active Pro plan (paid or complimentary) and the key owner must still be that farm\'s owner.',
        'The API is read-only. GET and HEAD are the only methods.',
        'Rate limits: 60 requests per minute and 2,000 requests per day.',
        'Send the key as Authorization: Bearer al_ro_... Query parameters are rejected.',
        'Pass an ISO 8601 date-time for updated_since. Encode a timezone plus sign as %2B.',
      ].join(' '),
    },
    // Use www: the bare domain redirects there, and HTTP clients drop the Authorization header on a cross-host redirect.
    servers: [{ url: 'https://www.acreledger.app' }],
    security: [{ bearerAuth: [] }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'al_ro_<token>',
          description: 'Farm read-only API key. Send Authorization: Bearer al_ro_... The token is al_ro_ plus 43 base64url characters. The server stores only a SHA-256 hash.',
        },
      },
      parameters: {
        season: {
          name: 'season',
          in: 'query',
          required: false,
          description: `Season year from 2000 to 2100. Applied for: ${seasonSlugs.join(', ')}. Ignored by other resources, bins, equipment, and farm detail.`,
          schema: { type: 'integer', minimum: SEASON_MIN, maximum: SEASON_MAX },
        },
        include_geometry: {
          name: 'include_geometry',
          in: 'query',
          required: false,
          description: 'When true, each field includes its boundary geometry. Defaults to false.',
          schema: { type: 'boolean', default: false },
        },
        limit: {
          name: 'limit',
          in: 'query',
          required: false,
          description: 'Page size.',
          schema: { type: 'integer', minimum: LIMIT_MIN, maximum: LIMIT_MAX, default: DEFAULT_LIMIT },
        },
        cursor: {
          name: 'cursor',
          in: 'query',
          required: false,
          description: 'Opaque next_cursor from the previous page. Union resources use record_type|id.',
          schema: { type: 'string' },
        },
        updated_since: {
          name: 'updated_since',
          in: 'query',
          required: false,
          description: [
            `Return rows changed at or after this ISO 8601 date-time. Supported for: ${updatedSinceSlugs.join(', ')}. Any other path returns 400.`,
            'Deleted rows are never returned, and a record made offline carries the time it was made, not the time it synced. Run a full read regularly.',
            'Encode a plus in the offset as %2B.',
          ].join(' '),
          schema: { type: 'string', format: 'date-time' },
        },
      },
      schemas: {
        Error: {
          type: 'object',
          additionalProperties: false,
          required: ['error'],
          properties: { error: { type: 'string' } },
        },
        Farm: {
          type: 'object',
          required: ['id', 'name', 'runs_cattle', 'member_count', 'roles'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            runs_cattle: { type: 'boolean' },
            fsa_operator_name: { type: ['string', 'null'] },
            member_count: { type: 'integer' },
            roles: { type: 'object', additionalProperties: { type: 'integer' } },
          },
        },
        Summary: {
          type: 'object',
          required: ['farm_id', 'season'],
          properties: {
            farm_id: { type: 'string', format: 'uuid' },
            season: { type: ['integer', 'null'] },
          },
          additionalProperties: true,
        },
        Page: {
          type: 'object',
          required: ['data', 'next_cursor', 'limit'],
          properties: {
            data: { type: 'array', items: { type: 'object', additionalProperties: true } },
            next_cursor: { type: ['string', 'null'] },
            limit: { type: 'integer', minimum: LIMIT_MIN, maximum: LIMIT_MAX },
          },
        },
      },
      responses: errorResponses,
    },
    paths: {
      '/api/v1/openapi.json': publish({
        summary: 'OpenAPI document',
        description: 'Public OpenAPI 3.1 document for this API. No API key is required.',
        operationId: 'getOpenApi',
        security: [],
        responses: {
          '200': jsonResponse('The OpenAPI document.', { type: 'object', additionalProperties: true }),
          '400': errorResponses['400']!,
          '403': errorResponses['403']!,
          '405': errorResponses['405']!,
        },
      }),
      '/api/v1/farm': authenticated({
        summary: 'Farm profile',
        description: 'The key\'s farm: name, cattle flag, FSA operator, member count, and role counts.',
        operationId: 'getFarm',
        responses: {
          '200': jsonResponse('The farm.', { $ref: '#/components/schemas/Farm' }),
          ...errorResponses,
        },
      }),
      '/api/v1/summary': authenticated({
        summary: 'Season summary',
        description: 'Counts and totals for the farm. Pass season to limit seasonal records.',
        operationId: 'getSummary',
        parameters: [parameterRef('season')],
        responses: {
          '200': jsonResponse('Farm summary counts.', { $ref: '#/components/schemas/Summary' }),
          ...errorResponses,
        },
      }),
      '/api/v1/fields': authenticated({
        summary: 'Fields',
        description: 'Active fields for the farm. Boundary geometry is omitted unless include_geometry is true.',
        operationId: 'getFields',
        parameters: [
          parameterRef('include_geometry'),
          parameterRef('limit'),
          parameterRef('cursor'),
        ],
        responses: {
          '200': jsonResponse('A page of fields.', { $ref: '#/components/schemas/Page' }),
          ...errorResponses,
        },
      }),
      '/api/v1/{resource}': authenticated({
        summary: 'List a farm resource',
        description: `One page of a read-only resource.\n\n${resourceCatalog}`,
        operationId: 'getResource',
        parameters: [
          {
            name: 'resource',
            in: 'path',
            required: true,
            description: 'Resource slug. Table names that are not in this enum are not served.',
            schema: { type: 'string', enum: resourceSlugs },
          },
          parameterRef('season'),
          parameterRef('limit'),
          parameterRef('cursor'),
          parameterRef('updated_since'),
        ],
        responses: {
          '200': jsonResponse('A page of records.', { $ref: '#/components/schemas/Page' }),
          ...errorResponses,
        },
      }),
    },
  };
}
