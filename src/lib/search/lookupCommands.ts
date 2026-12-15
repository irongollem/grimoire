// Look up (#1437): the pages and actions a typed word finds. Pure; `useLookupCommands` says who sees which.
import type { NavItem } from "@/lib/nav";

export type LookupCommand = {
  id: string;
  kind: "page" | "action";
  label: string;
  detail: string | null;
  to?: string;
  run?: "start-session" | "end-session" | "reroll-initiative" | "quick-create";
};

const PAGE_LIMIT = 5;

const normalise = (text: string) => text.trim().toLowerCase();

/** 0 where a word starts with the query, 1 where it only holds it, null where it does not. */
function nameRank(names: readonly string[], q: string): number | null {
  const lower = names.map(normalise);
  if (lower.some((name) => name.startsWith(q))) return 0;
  return lower.some((name) => name.includes(q)) ? 1 : null;
}

function ranked<T>(entries: readonly T[], rank: (entry: T) => number | null): T[] {
  return entries
    .map((entry) => ({ entry, rank: rank(entry) }))
    .filter((hit): hit is { entry: T; rank: number } => hit.rank !== null)
    .sort((a, b) => a.rank - b.rank)
    .map((hit) => hit.entry);
}

/** What a page is found by. A player's tabs carry no description, so theirs are found by name only. */
export type PageEntry = Pick<NavItem, "to" | "label" | "aliases" | "plain"> & { description?: string };

/** Pages by name, alias or plain second line first (starts-with, then holds), then by description. */
export function matchPages(items: readonly PageEntry[], query: string): LookupCommand[] {
  const q = normalise(query);
  if (!q) return [];
  return ranked(items, (item) => nameRank([item.label, ...(item.aliases ?? []), ...(item.plain ? [item.plain] : [])], q) ?? (item.description !== undefined && normalise(item.description).includes(q) ? 2 : null))
    .slice(0, PAGE_LIMIT)
    .map((item) => ({ id: `page:${item.to}`, kind: "page", label: item.label, detail: item.description ?? null, to: item.to }));
}

/** "New {singular}" for every page that names its record and has a route to make one. */
export function createCommands(items: readonly NavItem[], hasRoute: (path: string) => boolean): LookupCommand[] {
  return items.flatMap((item): LookupCommand[] => {
    const to = `${item.to}/new`;
    if (!item.singular || !hasRoute(to)) return [];
    return [{ id: `create:${item.to}`, kind: "action", label: `New ${item.singular}`, detail: item.label, to }];
  });
}

export function matchCommands(commands: readonly LookupCommand[], query: string): LookupCommand[] {
  const q = normalise(query);
  if (!q) return [];
  return ranked(commands, (command) => nameRank([command.label], q));
}
