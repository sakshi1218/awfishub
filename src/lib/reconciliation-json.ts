/** JSON document serializer for CLI output; PostgreSQL BigInts are emitted as decimal strings. */
export function stringifyReconciliationJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item, 2);
}
