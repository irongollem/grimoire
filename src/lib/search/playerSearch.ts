/**
 * A player's Search (#1437 y5): the rows it can show, how what is typed ranks them, and where each one opens. Pure.
 * The rows are built from reads made with the player's own access (`usePlayerLookupReads`), never the DM's tables.
 */
import { GROUP_CAP, type SearchGroup } from "@/lib/search/mergeSearchHits";

export type PlayerRowKind =
  | "feature" | "spell" | "item"
  | "journal" | "note" | "quest" | "handout"
  | "condition" | "compendium" | "house_rule" | "creature" | "species" | "background" | "class" | "deity" | "feat";

export interface PlayerRow {
  kind: PlayerRowKind;
  id: string;
  name: string;
  /** The line under the name: whose it is, or where it is from. */
  note: string;
  /** Read in place: stored rich text or prose. */
  body?: string | object | null;
  /** Plain text searched as well as the name. */
  text?: string;
  /** The quest, handout or journal tab the page opens on, where the kind alone does not say. */
  tab?: "mine" | "party" | "dm-notes" | "sessions";
  image?: { src: string; focalPoint: { x: number; y: number } | null };
}

/** What a row is called above its name in the reader. */
export const PLAYER_KIND_LABELS: Record<PlayerRowKind, string> = {
  feature: "Feature",
  spell: "Spell",
  item: "Item",
  journal: "Journal entry",
  note: "DM note",
  quest: "Quest",
  handout: "Handout",
  condition: "Condition",
  compendium: "Compendium",
  house_rule: "House rule",
  creature: "Creature",
  species: "Species",
  background: "Background",
  class: "Class",
  deity: "Deity",
  feat: "Feat",
};

/** Kinds read in full where they are found; the rest show a short card and lead to their page. */
export const PLAYER_TEXT_KINDS: ReadonlySet<PlayerRowKind> = new Set([
  "feature", "spell", "condition", "compendium", "house_rule", "species", "background", "class", "deity", "feat",
]);

/** The page a row opens on; null for a condition or a feat, which have none in the portal. */
export function playerRoute(row: PlayerRow): string | null {
  switch (row.kind) {
    case "feature": return "/play/character?tab=features";
    case "spell": return "/play/spells";
    case "item": return "/play/inventory";
    case "journal": return `/play/journal?tab=${row.tab ?? "mine"}`;
    case "note": return `/play/journal?tab=${row.tab ?? "dm-notes"}`;
    case "quest": return `/play/quests/${row.id}`;
    case "handout": return `/play/handouts/${row.id}`;
    case "condition":
    case "feat": return null;
    case "compendium": return "/play/rules?tab=compendium";
    case "house_rule": return "/play/rules?tab=houserules";
    case "creature": return "/play/bestiary";
    case "species":
    case "background":
    case "class":
    case "deity": return "/play/rules?tab=codex";
  }
}

type Section = "yours" | "journal" | "rules";

/** The order and headings of the sections (frame y5). */
const SECTIONS: readonly { type: Section; label: string }[] = [
  { type: "yours", label: "Yours" },
  { type: "journal", label: "Journal" },
  { type: "rules", label: "Rules" },
];

const SECTION_OF: Record<PlayerRowKind, Section> = {
  feature: "yours", spell: "yours", item: "yours",
  journal: "journal", note: "journal", quest: "journal", handout: "journal",
  condition: "rules", compendium: "rules", house_rule: "rules", creature: "rules",
  species: "rules", background: "rules", class: "rules", deity: "rules", feat: "rules",
};

const SNIPPET_LEAD = 24;
const SNIPPET_LENGTH = 80;

/** The words around the first place `q` (lower case) stands in `text`. */
export function snippet(text: string, q: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(q);
  const from = Math.max(0, at - SNIPPET_LEAD);
  const cut = flat.slice(from, from + SNIPPET_LENGTH);
  return `${from > 0 ? "…" : ""}${cut}${from + SNIPPET_LENGTH < flat.length ? "…" : ""}`;
}

/** 0 where the name starts with `q`, 1 where it holds it, 2 where only its text does, null where neither. */
function rowRank(row: PlayerRow, q: string): number | null {
  const name = row.name.toLowerCase();
  if (name.startsWith(q)) return 0;
  if (name.includes(q)) return 1;
  return row.text?.replace(/\s+/g, " ").toLowerCase().includes(q) ? 2 : null;
}

export function playerRowKey(row: PlayerRow): string {
  return `${row.kind}:${row.id}`;
}

/** The sections holding what `query` finds, best first. A row found by its text says where. */
export function playerGroups(rows: readonly PlayerRow[], query: string): SearchGroup[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const found = rows
    .map((row) => ({ row, rank: rowRank(row, q) }))
    .filter((hit): hit is { row: PlayerRow; rank: number } => hit.rank !== null)
    .sort((a, b) => a.rank - b.rank);
  return SECTIONS.flatMap(({ type, label }) => {
    const items = found
      .filter((hit) => SECTION_OF[hit.row.kind] === type)
      .slice(0, GROUP_CAP)
      .map(({ row, rank }) => ({
        id: playerRowKey(row),
        name: row.name,
        route: playerRoute(row) ?? "",
        detail: rank === 2 && row.text ? snippet(row.text, q) : row.note,
        matchedBy: "name" as const,
        // "monster" is the kind SearchResultList gives a face; no other row has one.
        kind: row.kind === "creature" ? "monster" : row.kind,
      }));
    return items.length > 0 ? [{ type, label, items }] : [];
  });
}
