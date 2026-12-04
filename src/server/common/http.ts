import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, forbidden, validationError } from './errors';

/** JSON response that is never cached (responses contain per-user data). */
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function zodFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '_';
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}

/** Converts any thrown value into the standard error envelope without leaking internals. */
export function toErrorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return json(
      { error: { code: error.code, message: error.message, ...(error.fields ? { fields: error.fields } : {}) } },
      error.status,
    );
  }
  if (error instanceof z.ZodError) {
    return toErrorResponse(validationError(zodFields(error)));
  }
  // Log only the error name/message; never request bodies or personal data.
  console.error('[api] unexpected error:', error instanceof Error ? `${error.name}: ${error.message}` : 'unknown');
  return json({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } }, 500);
}

/** Next.js passes dynamic URL segments (e.g. [id]) in the second argument. */
export type RouteContext = { params: Record<string, string> };
type Handler = (request: Request, context: RouteContext) => Promise<Response>;

/** Wraps a route handler so every failure returns the standard error envelope. */
export function route(handler: Handler) {
  return async (request: Request, context: RouteContext = { params: {} }) => {
    try {
      return await handler(request, context);
    } catch (error) {
      return toErrorResponse(error);
    }
  };
}

/** Rejects state-changing requests that do not come from this site (basic CSRF protection). */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  let ok = false;
  if (origin) {
    try {
      ok = new URL(origin).host === new URL(request.url).host;
    } catch {
      ok = false;
    }
  }
  if (!ok) throw forbidden('Invalid request origin.');
}

/** Parses and validates a JSON body. An empty body is treated as {}. */
export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  const text = await request.text();
  let data: unknown = {};
  if (text.trim()) {
    try {
      data = JSON.parse(text);
    } catch {
      throw validationError({ _: 'Request body must be valid JSON.' });
    }
  }
  return schema.parse(data);
}

/** Validates URL query parameters. Empty values are treated as missing. */
export function parseQuery<T extends z.ZodType>(request: Request, schema: T): z.infer<T> {
  const params: Record<string, string> = {};
  new URL(request.url).searchParams.forEach((value, key) => {
    if (value !== '') params[key] = value;
  });
  return schema.parse(params);
}
