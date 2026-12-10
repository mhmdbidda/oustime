import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface AiRouteResult {
  ok: boolean;
  code?: string;
  retryAfterSeconds?: number;
}

function statusForCode(code: string | undefined): number {
  switch (code) {
    case 'invalidInput':
      return 422;
    case 'notAuthenticated':
      return 401;
    case 'unauthorized':
      return 403;
    case 'notFound':
      return 404;
    case 'conflict':
      return 409;
    case 'aiRateLimited':
      return 429;
    case 'aiInvalidResponse':
    case 'aiUnavailable':
    case 'aiTimeout':
      return 502;
    case 'notConfigured':
    case 'aiNotConfigured':
      return 503;
    default:
      return 500;
  }
}

/**
 * Shared POST plumbing for the `/api/ai/*` handlers: parse the JSON body,
 * delegate to the same server action the UI uses (so auth, zod
 * validation, rate limiting, and audit logging live in exactly one
 * place), and map stable error codes to HTTP statuses.
 */
export async function postAiRoute(
  request: Request,
  run: (body: unknown) => Promise<AiRouteResult>,
): Promise<NextResponse> {
  const body: unknown = await request.json().catch(() => null);
  const result = await run(body);
  const headers: Record<string, string> = {};
  if (result.retryAfterSeconds !== undefined) {
    headers['Retry-After'] = String(Math.max(1, Math.trunc(result.retryAfterSeconds)));
  }
  return NextResponse.json(result, {
    status: result.ok ? 200 : statusForCode(result.code),
    headers,
  });
}
