/**
 * Backups and bundles written before feature pools were derived carry `party_members.class_resources` as stored
 * `{ current, max, rest, short_rest_regain? }` per pool key. The database has no such column now: the maxima follow from the
 * features the character holds, and only what is spent is stored (`resources_used`: `{ used, rest, short_rest_regain? }`). A file
 * that still has the old column is translated on the way in, as the migration translated the stored rows: a pool with something
 * spent (`max - current`, above none) keeps that count, a pool that comes back on a short rest stays `short` and every other
 * (`long`, the retired `none`) is `long`, and the short-rest regain is kept.
 *
 * The maxima are not carried: they are what the held features give, which is the point of deriving them.
 */

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * A character row without `class_resources`, its spent uses moved to `resources_used`. A row that already has `resources_used`
 * keeps it (the old column is dropped all the same); one that never had the old column is returned as it is.
 */
export function upgradePartyMemberResources<T extends Row>(member: T): T {
  if (!("class_resources" in member)) return member;
  const { class_resources: stored, ...rest } = member;
  if ("resources_used" in rest) return rest as unknown as T;
  const used: Record<string, Row> = {};
  for (const [key, entry] of Object.entries(isRow(stored) ? stored : {})) {
    if (!isRow(entry) || !isCount(entry.current) || !isCount(entry.max)) continue;
    const spent = Math.floor(entry.max - entry.current);
    if (spent <= 0) continue;
    used[key] = {
      used: spent,
      rest: entry.rest === "short" ? "short" : "long",
      ...(isCount(entry.short_rest_regain) && entry.short_rest_regain > 0 ? { short_rest_regain: entry.short_rest_regain } : {}),
    };
  }
  return { ...rest, resources_used: used } as unknown as T;
}
