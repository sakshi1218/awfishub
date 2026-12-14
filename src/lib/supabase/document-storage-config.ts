import { isPrivilegedSupabaseKey } from './config';

export interface DocumentStorageConfig { url: string; secretKey: string; bucket: 'employee-documents' }
type Env = Record<string, string | undefined>;

/** Storage's privileged key is accepted only server-side and is never sourced from NEXT_PUBLIC. */
export function getDocumentStorageConfig(env: Env = process.env): DocumentStorageConfig | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const secretKey = env.SUPABASE_STORAGE_SECRET_KEY?.trim();
  if (!url || !secretKey) return null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  const localHttp = parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !localHttp) return null;
  if (!isPrivilegedSupabaseKey(secretKey)) return null;
  return { url: parsed.origin, secretKey, bucket: 'employee-documents' };
}
