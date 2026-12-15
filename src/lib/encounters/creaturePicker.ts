/**
 * What the encounter builder's creature picker lists, and what a pick does to the roster (#1437).
 */
import type { CombatantDef } from "@/types/encounter.types";
import type { MonsterIndexEntry } from "@/types/monster.types";
import type { NpcListRow, NpcRelationship } from "@/types/npc.types";

/** How many of one creature a slot holds; the runner and the importer clamp to the same range. */
export const MAX_COMBATANT_COUNT = 20;
/** Rows a group shows at once; a longer list says how many more there are, to be narrowed by typing. */
export const CAMPAIGN_SHOWN = 100;
export const LIBRARY_SHOWN = 50;

export interface CreatureOption {
  kind: "monster" | "npc";
  id: string;
  name: string;
  cr: string | null;
  /** The book's `content_sources` key or what the DM typed; never shown raw (`useSourceTitles`). */
  source: string | null;
  sourceTitle: string | null;
  /** The side a new slot of this creature joins. */
  factionId: string;
}

export interface CreatureGroups {
  /** The campaign's own creatures, then the DM's personal ones, then the campaign's NPCs. */
  campaign: CreatureOption[];
  campaignMore: number;
  /** Creatures from the library books enabled for the campaign; listed once something is typed. */
  library: CreatureOption[];
  libraryMore: number;
}

/** The 5e reaction scale mapped onto the encounter's factions (which only know ally, enemy and neutral). */
export function npcFaction(relationship: NpcRelationship): string {
  if (relationship === "hostile" || relationship === "unfriendly") return "enemy";
  if (relationship === "friendly" || relationship === "helpful") return "ally";
  return "neutral";
}

function monsterOption(m: MonsterIndexEntry): CreatureOption {
  return {
    kind: "monster",
    id: m.id,
    name: m.name,
    cr: m.challenge_rating,
    source: m.source,
    sourceTitle: m.source_title,
    factionId: "enemy",
  };
}

function npcOption(n: NpcListRow): CreatureOption {
  return {
    kind: "npc",
    id: n.id,
    name: n.name,
    cr: n.stat_block?.challenge_rating ?? null,
    source: null,
    sourceTitle: null,
    factionId: npcFaction(n.relationship),
  };
}

export function pickerGroups(input: {
  monsters: readonly MonsterIndexEntry[];
  npcs: readonly NpcListRow[];
  campaignId: string | null;
  hiddenMonsterIds: ReadonlySet<string>;
  query: string;
}): CreatureGroups {
  const q = input.query.trim().toLowerCase();
  const matches = (row: { name: string }) => row.name.toLowerCase().includes(q);
  const monsters = input.monsters.filter((m) => !input.hiddenMonsterIds.has(m.id) && matches(m));
  const own = monsters.filter((m) => !m.is_shared);
  const inCampaign = (m: MonsterIndexEntry) => input.campaignId !== null && m.campaign_id === input.campaignId;

  const campaign = [
    ...own.filter(inCampaign).map(monsterOption),
    ...own.filter((m) => !inCampaign(m)).map(monsterOption),
    ...input.npcs.filter(matches).map(npcOption),
  ];
  const library = q ? monsters.filter((m) => m.is_shared).map(monsterOption) : [];

  return {
    campaign: campaign.slice(0, CAMPAIGN_SHOWN),
    campaignMore: Math.max(0, campaign.length - CAMPAIGN_SHOWN),
    library: library.slice(0, LIBRARY_SHOWN),
    libraryMore: Math.max(0, library.length - LIBRARY_SHOWN),
  };
}

function holds(entry: CombatantDef, option: Pick<CreatureOption, "kind" | "id">): boolean {
  return option.kind === "npc" ? entry.npc_id === option.id : !entry.npc_id && entry.monster_id === option.id;
}

/** How many of this creature the roster holds, over all its slots. */
export function addedCount(combatants: readonly CombatantDef[], option: Pick<CreatureOption, "kind" | "id">): number {
  return combatants.filter((c) => holds(c, option)).reduce((sum, c) => sum + c.count, 0);
}

/** One more of this creature: on its first slot, or in a new one. A full slot stays full. */
export function addCreature(
  combatants: readonly CombatantDef[],
  option: CreatureOption,
  newId: string,
): CombatantDef[] {
  const first = combatants.find((c) => holds(c, option));
  if (first) return changeCount(combatants, first.id, 1);
  return [
    ...combatants,
    {
      id: newId,
      monster_id: option.kind === "monster" ? option.id : null,
      npc_id: option.kind === "npc" ? option.id : null,
      count: 1,
      faction_id: option.factionId,
      custom_name: null,
    },
  ];
}

export function changeCount(combatants: readonly CombatantDef[], slotId: string, delta: number): CombatantDef[] {
  return combatants.map((c) =>
    c.id === slotId ? { ...c, count: Math.max(1, Math.min(MAX_COMBATANT_COUNT, c.count + delta)) } : c,
  );
}
