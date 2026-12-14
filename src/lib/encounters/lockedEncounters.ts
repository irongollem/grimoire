/** Encounters past the plan's limit are locked: the newest ones, as many as the account is over. */
export function lockedEncounterIds(
  encounters: readonly { id: string; created_at: string }[],
  quota: { unlimited: boolean; current: number; limit: number } | null | undefined,
): Set<string> {
  if (!quota || quota.unlimited || quota.current <= quota.limit) return new Set();
  const overCount = quota.current - quota.limit;
  const sorted = [...encounters].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  return new Set(sorted.slice(-overCount).map((e) => e.id));
}
