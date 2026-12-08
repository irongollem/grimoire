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

/**
 * The people at a place whose own map has no traced room to stand in (8 Dec 2026): they take the free squares nearest
 * the party (grid distance to the closest party square, then top to bottom, left to right), inside the map's frame.
 * With no party token on the map the distance is the same everywhere, so they fill from the top-left. Same ordering
 * promise as `seatOnlookers`: ids sorted, nothing stored.
 */
export function seatBeside(input: {
  ids: readonly string[];
  standing: Parameters<typeof seatOnlookers>[0]["standing"];
  /** The map's size in battle cells. */
  bounds: { across: number; down: number };
  /** Squares the map marks solid (`map_live.solid`, as sight reads them): walls and pillars, never stood on. */
  solid?: readonly string[];
}): Record<string, ExploreCell> {
  const held: ExploreCell[] = [];
  for (const token of input.standing) {
    if (!token.position) continue;
    for (const key of footprintCells({ ...token, position: token.position })) {
      const [x, y] = key.split(",").map(Number);
      held.push({ x, y });
    }
  }
  const taken = new Set<string>([...held.map((c) => `${c.x},${c.y}`), ...(input.solid ?? [])]);
  const across = Math.max(0, Math.floor(input.bounds.across));
  const down = Math.max(0, Math.floor(input.bounds.down));
  const candidates: { x: number; y: number; d: number }[] = [];
  for (let y = 0; y < down; y++) {
    for (let x = 0; x < across; x++) {
      if (taken.has(`${x},${y}`)) continue;
      const d = held.length === 0 ? 0 : Math.min(...held.map((h) => Math.max(Math.abs(h.x - x), Math.abs(h.y - y))));
      candidates.push({ x, y, d });
    }
  }
  candidates.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  const seated: Record<string, ExploreCell> = {};
  [...input.ids].sort().forEach((id, i) => {
    const at = candidates[i];
    if (at) seated[id] = { x: at.x, y: at.y };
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
