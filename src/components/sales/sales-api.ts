export async function salesRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers } });
  const body = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(body?.error || `Sales request failed (${response.status}).`);
  if (body === null) throw new Error('Sales returned an unreadable response.');
  return body;
}

export function errorText(error: unknown) { return error instanceof Error ? error.message : 'Sales data is temporarily unavailable.'; }
