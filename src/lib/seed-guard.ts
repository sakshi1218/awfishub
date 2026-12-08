// Phase A: the fail-closed target guard of prisma/seed.ts, extracted unchanged so it can be tested offline.
// The seed may only ever run against the local awfishub_dev PostgreSQL database, and only when explicitly allowed.
// Two steps, in this order (prisma/seed.ts calls them around loading .env):
//   1. checkSeedOptIn   BEFORE .env is loaded, so a .env file can never supply the opt-in itself.
//   2. checkSeedTarget  AFTER .env is loaded: DATABASE_URL must be the local awfishub_dev database.
// Reasons never contain the URL, its credentials or its host.

export type SeedGuardResult = { ok: true } | { ok: false; reason: string };
export type SeedTargetResult = { ok: true; target: string } | { ok: false; reason: string };

export interface SeedGuardEnv {
  ALLOW_LOCAL_SEED?: string;
  NODE_ENV?: string;
  DATABASE_URL?: string;
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];
// Any of these anywhere in the raw URL means a hosted database, whatever the parsed host says.
const NON_LOCAL_MARKERS = [/supabase/i, /pooler/i];

export function checkSeedOptIn(env: SeedGuardEnv): SeedGuardResult {
  if (env.ALLOW_LOCAL_SEED !== '1') return { ok: false, reason: 'set ALLOW_LOCAL_SEED=1 to confirm a local demo seed.' };
  if (env.NODE_ENV === 'production') return { ok: false, reason: 'NODE_ENV is production.' };
  return { ok: true };
}

export function checkSeedTarget(env: SeedGuardEnv): SeedTargetResult {
  const optIn = checkSeedOptIn(env);
  if (!optIn.ok) return optIn;
  const raw = env.DATABASE_URL;
  if (!raw) return { ok: false, reason: 'DATABASE_URL is not set.' };
  if (NON_LOCAL_MARKERS.some((marker) => marker.test(raw))) return { ok: false, reason: 'DATABASE_URL points at a hosted (Supabase/pooler) database.' };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'DATABASE_URL is not a valid URL.' };
  }
  if (!['postgresql:', 'postgres:'].includes(url.protocol)) return { ok: false, reason: 'DATABASE_URL is not a PostgreSQL URL.' };
  // WHATWG URL keeps IPv6 brackets for postgresql: URLs, so ::1 parses as "[::1]".
  if (!LOCAL_HOSTS.includes(url.hostname)) return { ok: false, reason: 'DATABASE_URL host is not localhost.' };
  // An omitted port means the PostgreSQL default, 5432.
  if (!['5432', ''].includes(url.port)) return { ok: false, reason: 'DATABASE_URL port is not 5432.' };
  if (url.pathname !== '/awfishub_dev') return { ok: false, reason: 'DATABASE_URL database is not awfishub_dev.' };
  let login: string;
  try {
    login = decodeURIComponent(url.username);
  } catch {
    return { ok: false, reason: 'DATABASE_URL user is not valid percent-encoding.' };
  }
  if (login !== 'awfishub_dev') return { ok: false, reason: 'DATABASE_URL user is not awfishub_dev.' };
  // Connection parameters such as host, hostaddr, options or sslmode could redirect or alter the session, so the only
  // query parameter allowed is a single schema=public (the same rule as the PostgreSQL test harness).
  const params = Array.from(url.searchParams.entries());
  if (params.length > 1 || params.some(([key, value]) => key !== 'schema' || value !== 'public')) {
    return { ok: false, reason: 'DATABASE_URL may carry only a single query parameter, schema=public.' };
  }
  if (url.hash) return { ok: false, reason: 'DATABASE_URL must not carry a fragment.' };
  return { ok: true, target: `${url.hostname}:${url.port || '5432'}/awfishub_dev as awfishub_dev` };
}

export type SeedResolution = { ok: true; target: string; url: string } | { ok: false; reason: string };

/**
 * The complete seed decision, in its required order: (1) the opt-in must already be present in `env` BEFORE any
 * environment file is loaded (so a .env file can never supply it); (2) `loadEnvFile` runs; (3) every rule, the opt-in and
 * the production check included, is evaluated again on the resulting environment. `loadEnvFile` is never called when step
 * 1 refuses. prisma/seed.ts passes process.env and a loader for the repository .env.
 */
export function resolveSeedTarget(env: SeedGuardEnv, loadEnvFile: () => void): SeedResolution {
  const optIn = checkSeedOptIn(env);
  if (!optIn.ok) return optIn;
  loadEnvFile();
  const target = checkSeedTarget(env);
  if (!target.ok) return target;
  return { ok: true, target: target.target, url: env.DATABASE_URL as string };
}
