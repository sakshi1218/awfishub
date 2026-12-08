// Primary keys are PostgreSQL uuid columns: a malformed id makes Prisma throw (P2023)
// instead of returning null, so validate route ids before querying.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID_PATTERN.test(value);
