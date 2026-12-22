import { createHash } from 'node:crypto';

import {
  QUERY_API_KEY_ERROR,
  buildOpenApiDocument,
  matchApiV1Route,
  parseFieldsQuery,
  parseListQuery,
  parseRequestUrl,
  parseSummaryQuery,
  queryCarriesApiKey,
  readAuthResult,
  readRpcFailure,
  resolveCors,
  type ApiV1Route,
  type FieldsQuery,
  type ListQuery,
  type SummaryQuery,
} from '../server/api-v1.js';
import { createServiceRoleClient } from '../server/providerDailyUsage.js';

interface ApiRequest {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  setHeader(name: string, value: string): ApiResponse;
  status(code: number): ApiResponse;
  json(body: unknown): ApiResponse;
  end(): void;
}

const BEARER_TOKEN = /^Bearer (al_ro_[A-Za-z0-9_-]{43})$/;
const WWW_AUTHENTICATE = 'Bearer realm="AcreLedger Read-Only API"';

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0];
  return value;
}

function send(res: ApiResponse, method: string, status: number, body: unknown): void {
  res.status(status);
  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.json(body);
}

type ReadCall =
  | { name: 'api_v1_get_farm'; args: { p_farm_id: string } }
  | { name: 'api_v1_get_summary'; args: { p_farm_id: string; p_season: number | null } }
  | {
    name: 'api_v1_get_fields';
    args: {
      p_farm_id: string;
      p_include_geometry: boolean;
      p_limit: number;
      p_cursor: string | null;
      p_updated_since: string | null;
    };
  }
  | {
    name: 'api_v1_list_resource';
    args: {
      p_farm_id: string;
      p_resource: string;
      p_season: number | null;
      p_limit: number;
      p_cursor: string | null;
      p_updated_since: string | null;
    };
  };

function readCall(
  route: Exclude<ApiV1Route, { kind: 'openapi' } | { kind: 'not_found' }>,
  farmId: string,
  summary: SummaryQuery | null,
  fields: FieldsQuery | null,
  list: ListQuery | null,
): ReadCall | null {
  if (route.kind === 'farm') return { name: 'api_v1_get_farm', args: { p_farm_id: farmId } };
  if (route.kind === 'summary' && summary) {
    return { name: 'api_v1_get_summary', args: { p_farm_id: farmId, p_season: summary.season } };
  }
  if (route.kind === 'fields' && fields) {
    return {
      name: 'api_v1_get_fields',
      args: {
        p_farm_id: farmId,
        p_include_geometry: fields.includeGeometry,
        p_limit: fields.limit,
        p_cursor: fields.cursor,
        p_updated_since: fields.updatedSince,
      },
    };
  }
  if (route.kind === 'resource' && list) {
    return {
      name: 'api_v1_list_resource',
      args: {
        p_farm_id: farmId,
        p_resource: route.slug,
        p_season: list.season,
        p_limit: list.limit,
        p_cursor: list.cursor,
        p_updated_since: list.updatedSince,
      },
    };
  }
  return null;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const method = req.method ?? '';
  const origin = headerValue(req.headers, 'origin');
  if (origin) res.setHeader('Vary', 'Origin');

  const cors = resolveCors(origin);
  if (!cors.allowed) {
    res.setHeader('Cache-Control', 'no-store');
    send(res, method, 403, { error: 'Origin not allowed' });
    return;
  }
  if (cors.origin) res.setHeader('Access-Control-Allow-Origin', cors.origin);

  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Cache-Control', 'no-store');
    send(res, method, 405, { error: 'Method not allowed' });
    return;
  }

  const target = parseRequestUrl(req.url);
  if (queryCarriesApiKey(target.searchParams)) {
    res.setHeader('Cache-Control', 'no-store');
    send(res, method, 400, { error: QUERY_API_KEY_ERROR });
    return;
  }

  if (method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization');
    res.status(204).end();
    return;
  }

  const route = matchApiV1Route(target.pathname);
  if (route.kind === 'openapi') {
    res.setHeader('Cache-Control', 'public, max-age=300');
    send(res, method, 200, buildOpenApiDocument());
    return;
  }

  res.setHeader('Cache-Control', 'no-store');

  const authorization = headerValue(req.headers, 'authorization');
  const bearer = authorization?.match(BEARER_TOKEN);
  if (!bearer) {
    res.setHeader('WWW-Authenticate', WWW_AUTHENTICATE);
    send(res, method, 401, { error: 'Missing or invalid authorization header' });
    return;
  }
  const token = bearer[1] ?? '';
  const keyHash = createHash('sha256').update(token, 'utf8').digest('hex');

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('api/v1 missing Supabase service configuration');
    send(res, method, 500, { error: 'Internal server error' });
    return;
  }

  const service = createServiceRoleClient(supabaseUrl, serviceRoleKey);

  let authPayload: unknown;
  try {
    const authResult = await service.rpc('api_v1_authenticate_and_rate_limit', {
      p_key_hash: keyHash,
      p_endpoint: route.endpoint,
    });
    if (authResult.error) {
      console.error('api/v1 auth failed', authResult.error.message);
      send(res, method, 500, { error: 'Internal server error' });
      return;
    }
    authPayload = authResult.data;
  } catch {
    console.error('api/v1 auth failed');
    send(res, method, 500, { error: 'Internal server error' });
    return;
  }

  const auth = readAuthResult(authPayload);
  if (!auth) {
    console.error('api/v1 auth returned an unexpected payload');
    send(res, method, 500, { error: 'Internal server error' });
    return;
  }
  if (!auth.ok) {
    if (auth.status === 401) res.setHeader('WWW-Authenticate', WWW_AUTHENTICATE);
    if (auth.status === 429) res.setHeader('Retry-After', String(auth.retryAfter ?? 60));
    send(res, method, auth.status, { error: auth.error });
    return;
  }

  res.setHeader('X-RateLimit-Remaining-Minute', String(auth.remainingMinute));
  res.setHeader('X-RateLimit-Remaining-Day', String(auth.remainingDay));

  if (route.kind === 'not_found') {
    send(res, method, 404, { error: 'Not found' });
    return;
  }

  let summary: SummaryQuery | null = null;
  let fields: FieldsQuery | null = null;
  let list: ListQuery | null = null;
  if (route.kind === 'summary') {
    const parsed = parseSummaryQuery(target.searchParams);
    if (!parsed.ok) {
      send(res, method, 400, { error: parsed.error });
      return;
    }
    summary = parsed.value;
  } else if (route.kind === 'fields') {
    const parsed = parseFieldsQuery(target.searchParams);
    if (!parsed.ok) {
      send(res, method, 400, { error: parsed.error });
      return;
    }
    fields = parsed.value;
  } else if (route.kind === 'resource') {
    const parsed = parseListQuery(target.searchParams);
    if (!parsed.ok) {
      send(res, method, 400, { error: parsed.error });
      return;
    }
    list = parsed.value;
  }

  const call = readCall(route, auth.farmId, summary, fields, list);
  if (!call) {
    send(res, method, 500, { error: 'Internal server error' });
    return;
  }

  try {
    const result = await service.rpc(call.name, call.args);
    if (result.error) {
      const failure = readRpcFailure(result.error);
      if (failure.status === 500) console.error('api/v1 read failed', result.error.message);
      send(res, method, failure.status, { error: failure.error });
      return;
    }
    send(res, method, 200, result.data ?? null);
  } catch {
    console.error('api/v1 read failed');
    send(res, method, 500, { error: 'Internal server error' });
  }
}
