import { parseCellKey, type CellKey } from "@/types/dungeonMap.types";
import type { RunCombatant } from "@/types/encounter.types";
import type { SceneNpc } from "@/aiTable/composables/useTableScene";
import { footprintCells } from "@/lib/battlemap/partySight";
import { getNpcDisplayFocalPoint, getNpcDisplayName, getNpcDisplayPortrait } from "@/lib/npcDisplay";
import type { ExploreCell } from "@/rules/explore/explorePositions";

/**
 * The people at the place, as tokens on its map (2 Dec 2026): standing in the party's room, on the squares the party
 * does not hold. Their squares are never stored: they are worked out afresh from who is here, in a stable order (by
 * id), so the same people stand on the same squares each time and nobody jumps when another walks in.
 */
export function seatOnlookers(input: {
  ids: readonly string[];
  /** The party's current room, in battle cells. */
  roomCells: readonly CellKey[];
  /** The tokens already standing on the map (the party): their squares are not free. */
  standing: readonly (Pick<RunCombatant, "position" | "footprint" | "size"> & { position?: { x: number; y: number } | null })[];
}): Record<string, ExploreCell> {
  const held = new Set<string>();
  for (const token of input.standing) {
    if (token.position) for (const key of footprintCells({ ...token, position: token.position })) held.add(key);
  }
  const free = input.roomCells
    .filter((key) => !held.has(key))
    .map(parseCellKey)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const seated: Record<string, ExploreCell> = {};
  [...input.ids].sort().forEach((id, i) => {
    const at = free[i];
    if (at) seated[id] = { x: at[0], y: at[1] };
  });
  return seated;
}

/** An NPC as a token, drawn as the player may know them (a disguise stays a disguise). Never a party member, never fighting. */
export function onlookerTokens(npcs: readonly SceneNpc[], positions: Readonly<Record<string, ExploreCell>>): RunCombatant[] {
  return npcs.flatMap((npc) => {
    const position = Object.hasOwn(positions, npc.id) ? positions[npc.id] : undefined;
    if (!position) return [];
    const name = getNpcDisplayName(npc) ?? npc.name;
    return [
      {
        instance_id: `n-${npc.id}`,
        type: "monster" as const,
        name,
        faction_id: "neutral",
        initiative: null,
        // Nothing here fights; one point keeps the layer from drawing them as fallen.
        hp: 1,
        max_hp: 1,
        ac: "10",
        conditions: [],
        curses: [],
        death_saves: { successes: 0, failures: 0 },
        dex_mod: 0,
        npc_id: npc.id,
        portrait_url: getNpcDisplayPortrait(npc),
        portrait_focal_point: getNpcDisplayFocalPoint(npc) ?? null,
        size: "medium" as const,
        footprint: 1,
        position,
      },
    ];
  });
}
