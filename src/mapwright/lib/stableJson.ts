/*
 * JSON.stringify with every object's keys in one order, for a cache key: a recipe read back from a jsonb column
 * has its keys in Postgres's order, not the app's.
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, held: unknown) => {
    if (typeof held !== "object" || held === null || Array.isArray(held)) return held;
    const fields = held as Record<string, unknown>;
    return Object.fromEntries(Object.keys(fields).sort().map((key) => [key, fields[key]]));
  });
}
