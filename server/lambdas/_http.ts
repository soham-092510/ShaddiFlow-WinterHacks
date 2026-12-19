import type { UserRole } from '../../shared/types.js';

export interface ApiGatewayHttpEvent {
  rawPath?: string;
  routeKey?: string;
  body?: string | Record<string, unknown> | null;
  isBase64Encoded?: boolean;
  pathParameters?: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined>;
  headers?: Record<string, string | undefined>;
  requestContext?: {
    http?: { method?: string; path?: string };
    authorizer?: {
      jwt?: {
        claims?: Record<string, string | string[] | undefined>;
      };
    };
  };
}

export interface LambdaHttpResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export interface AuthClaims {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
}

export function getCorsHeaders(origin?: string): Record<string, string> {
  const allowedBase = process.env.APP_BASE_URL || 'http://localhost:5173';
  const allowOrigin =
    origin && (origin === allowedBase || origin === 'http://localhost:5173' || origin === 'http://localhost:3001')
      ? origin
      : allowedBase;
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
}

export function jsonResponse(statusCode: number, data: unknown, origin?: string): LambdaHttpResult {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      ...getCorsHeaders(origin),
    },
    body: JSON.stringify(data),
  };
}

export function parseEventBody<T = Record<string, unknown>>(event: unknown): T {
  if (!event || typeof event !== 'object') return {} as T;
  const ev = event as ApiGatewayHttpEvent;
  if (ev.body !== undefined && ev.body !== null) {
    if (typeof ev.body === 'string') {
      const raw = ev.isBase64Encoded ? Buffer.from(ev.body, 'base64').toString('utf8') : ev.body;
      return raw ? (JSON.parse(raw) as T) : ({} as T);
    }
    return ev.body as T;
  }
  return event as T;
}

/**
 * Extracts verified Cognito JWT claims injected by API Gateway HTTP API Authorizer.
 * Never trusts unsigned Authorization headers on the client side.
 */
export function extractAuthClaims(event: ApiGatewayHttpEvent): AuthClaims | null {
  const claims = event?.requestContext?.authorizer?.jwt?.claims;
  if (!claims || !claims.sub) return null;

  const groupsRaw = claims['cognito:groups'];
  const groups = Array.isArray(groupsRaw)
    ? groupsRaw
    : typeof groupsRaw === 'string'
      ? groupsRaw.replace(/[\[\]]/g, '').split(/[,\s]+/).filter(Boolean)
      : [];
  const customRole = typeof claims['custom:role'] === 'string' ? claims['custom:role'] : '';
  const role: UserRole =
    groups.includes('organizer') || customRole === 'organizer'
      ? 'organizer'
      : groups.includes('coordinator') || customRole === 'coordinator'
        ? 'coordinator'
        : 'coordinator';

  return {
    userId: String(claims.sub),
    email: String(claims.email ?? ''),
    name: String(claims.name ?? claims.email ?? 'User'),
    role,
  };
}

export function requireAuthRole(
  event: ApiGatewayHttpEvent,
  allowedRoles: UserRole[]
): { ok: true; user: AuthClaims } | { ok: false; response: LambdaHttpResult } {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  const user = extractAuthClaims(event);
  if (!user) {
    return {
      ok: false,
      response: jsonResponse(401, { error: 'Authentication required. Valid Cognito JWT missing.' }, origin),
    };
  }
  if (!allowedRoles.includes(user.role)) {
    return {
      ok: false,
      response: jsonResponse(403, { error: 'Forbidden. Insufficient role permissions for this operation.' }, origin),
    };
  }
  return { ok: true, user };
}

/**
 * Production structured error wrapper for CloudWatch Logs.
 * Logs machine-readable JSON without exposing secrets or stack traces to callers.
 */
export async function withLambdaErrorHandling(
  handlerName: string,
  event: ApiGatewayHttpEvent,
  fn: () => Promise<LambdaHttpResult>
): Promise<LambdaHttpResult> {
  const origin = event?.headers?.origin || event?.headers?.Origin;
  try {
    return await fn();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected error';
    console.error(
      JSON.stringify({
        level: 'ERROR',
        handler: handlerName,
        path: event?.rawPath ?? event?.requestContext?.http?.path ?? 'direct',
        error: message,
        timestamp: new Date().toISOString(),
      })
    );
    return jsonResponse(500, { error: 'Internal server error. Please try again.' }, origin);
  }
}

export async function publishEventBridgeEvent(
  detailType: string,
  detail: Record<string, unknown>
): Promise<{ published: boolean; mode: 'eventbridge' | 'local_log' }> {
  const busName = process.env.EVENT_BUS_NAME;
  if (!busName || !process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return { published: false, mode: 'local_log' };
  }
  const sdkName = '@aws-sdk/client-eventbridge';
  const { EventBridgeClient, PutEventsCommand } = await import(/* @vite-ignore */ sdkName);
  const client = new EventBridgeClient({ region: process.env.AWS_REGION || 'ap-south-1' });
  await client.send(
    new PutEventsCommand({
      Entries: [
        {
          EventBusName: busName,
          Source: 'shaadiflow.platform',
          DetailType: detailType,
          Detail: JSON.stringify(detail),
        },
      ],
    })
  );
  return { published: true, mode: 'eventbridge' };
}
