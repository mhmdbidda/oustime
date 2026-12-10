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
    case 'requestTooLarge':
      return 413;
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

async function readTextWithLimit(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }

  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(output);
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
  options: { maxBytes?: number } = {},
): Promise<NextResponse> {
  const maxBytes = Math.max(1, Math.trunc(options.maxBytes ?? 1_048_576));
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return NextResponse.json({ ok: false, code: 'requestTooLarge' }, { status: 413 });
  }

  const raw = await readTextWithLimit(request, maxBytes).catch(() => '');
  if (raw === null) {
    return NextResponse.json({ ok: false, code: 'requestTooLarge' }, { status: 413 });
  }

  let body: unknown = null;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    body = null;
  }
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
