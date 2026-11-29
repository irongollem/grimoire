import { describe, it, expect } from "vitest";
import { DEFAULT_FACTIONS } from "@/types/encounter.types";
import type { CombatantDef } from "@/types/encounter.types";
import type { Monster } from "@/types/monster.types";
import type { Npc } from "@/types/npc.types";
import type { PartyMember } from "@/types/party.types";
import type { CharacterClass } from "@/types/multiclass.types";
import type { Companion } from "@/types/companion.types";
import type { Trap, TrapEntry } from "@/types/trap.types";
import { difficultyLookups, encounterDifficulty, type DifficultySource } from "./difficulty";

function monster(id: string, cr: string): Monster {
  return { id, name: id, stat_block: { challenge_rating: cr } } as unknown as Monster;
}
function member(id: string, level: number): PartyMember {
  return { id, name: id, level } as unknown as PartyMember;
}
/** Each member's level as one class row: difficulty reads the levels spent. */
function classesAt(ids: readonly string[], levels: number): CharacterClass[] {
  return ids.map((id) => ({ party_member_id: id, levels })) as unknown as CharacterClass[];
}
function combatant(over: Partial<CombatantDef> & { id: string }): CombatantDef {
  return { monster_id: null, npc_id: null, count: 1, faction_id: "enemy", custom_name: null, ...over } as CombatantDef;
}

const rows = {
  monsters: [monster("knight", "3"), monster("wolf", "1/4")],
  npcs: [{ id: "villain", name: "Villain", stat_block: { challenge_rating: "5" } } as unknown as Npc],
  party: ["a", "b", "c", "d"].map((id) => member(id, 6)),
  characterClasses: classesAt(["a", "b", "c", "d"], 6),
  companions: [] as Companion[],
  traps: [] as Trap[],
};

function source(over: Partial<DifficultySource>): DifficultySource {
  return { combatants: [], factions: DEFAULT_FACTIONS, party_member_ids: [], companion_ids: [], trap_ids: [], library_trap_ids: [], ...over };
}

describe("encounterDifficulty", () => {
  // The bug: the list judged every encounter against level-3 players.
  it("judges against the party's real levels", () => {
    const fight = source({
      combatants: [combatant({ id: "c1", monster_id: "knight", count: 2 })],
      party_member_ids: ["a", "b", "c", "d"],
    });
    const atLevelSix = encounterDifficulty(fight, difficultyLookups(rows));
    const atLevelThree = encounterDifficulty(fight, difficultyLookups({ ...rows, party: rows.party.map((m) => member(m.id, 3)), characterClasses: classesAt(["a", "b", "c", "d"], 3) }));

    expect(atLevelSix.partyThresholds.deadly).toBe(4 * 1400);
    expect(atLevelSix.label).toBe("Easy");
    expect(atLevelThree.label).toBe("Deadly");
  });

  it("counts a multiclassed member by the sum of their classes", () => {
    const classes = [
      { party_member_id: "a", levels: 4 },
      { party_member_id: "a", levels: 2 },
    ] as unknown as CharacterClass[];
    const lookups = difficultyLookups({ ...rows, party: [member("a", 1)], characterClasses: classes });
    expect(lookups.memberLevel("a")).toBe(6);
  });

  // Bug caught: a classless character holding unspent levels weighing in at its held level (#1291: a level not yet
  // given to a class adds nothing in a fight).
  it("counts a classless member at level 1, whatever it holds unspent", () => {
    const lookups = difficultyLookups({ ...rows, party: [member("a", 5)], characterClasses: [] });
    expect(lookups.memberLevel("a")).toBe(1);
  });

  it("counts NPC enemies, not just monsters", () => {
    const withNpc = source({
      combatants: [combatant({ id: "c1", npc_id: "villain" })],
      party_member_ids: ["a"],
    });
    expect(encounterDifficulty(withNpc, difficultyLookups(rows)).rawXp).toBe(1800);
  });

  it("subtracts allies and adds traps", () => {
    const trap = { id: "t1", cr: "1" } as unknown as Trap;
    const fight = source({
      combatants: [
        combatant({ id: "c1", monster_id: "knight" }),
        combatant({ id: "c2", monster_id: "wolf", faction_id: "ally" }),
      ],
      trap_ids: ["t1"],
      party_member_ids: ["a"],
    });
    const result = encounterDifficulty(fight, difficultyLookups({ ...rows, traps: [trap] }));
    expect(result.allyAdjustedXp).toBe(50);
    expect(result.hazardXp).toBe(200);
  });

  it("counts a library trap beside an own one", () => {
    const own = { id: "11111111-1111-4111-8111-111111111111", cr: "1" } as unknown as Trap;
    const library = { id: "grimoire_hidden_pit", cr: "1" } as unknown as TrapEntry;
    const fight = source({
      trap_ids: [own.id],
      library_trap_ids: [library.id],
      party_member_ids: ["a"],
    });
    const result = encounterDifficulty(fight, difficultyLookups({ ...rows, traps: [own, library] }));
    expect(result.hazardXp).toBe(400);
  });

  it("does not count a combatant on the players' own faction as an ally to subtract", () => {
    const fight = source({
      combatants: [
        combatant({ id: "c1", monster_id: "knight" }),
        combatant({ id: "c2", monster_id: "knight", faction_id: "players" }),
      ],
      party_member_ids: ["a"],
    });
    expect(encounterDifficulty(fight, difficultyLookups(rows)).allyAdjustedXp).toBe(0);
  });

  it("counts a companion by its source stat block's CR, and skips one that no longer exists", () => {
    const companions = [
      { id: "k-monster", source_monster_id: "knight", source_npc_id: null },
      { id: "k-npc", source_monster_id: null, source_npc_id: "villain" },
      { id: "k-none", source_monster_id: null, source_npc_id: null },
    ] as unknown as Companion[];
    const lookups = difficultyLookups({ ...rows, companions });
    expect(lookups.companionCr("k-monster")).toBe("3");
    expect(lookups.companionCr("k-npc")).toBe("5");
    expect(lookups.companionCr("k-none")).toBeNull();
    expect(lookups.companionCr("gone")).toBeUndefined();

    // A CR 3 knight (700 XP) fighting beside the party, plus a companion row that was deleted: one ally, so no
    // multiplier. Had the missing one been counted as a second ally the multiplier would be 1.5.
    const fight = source({ companion_ids: ["k-monster", "gone"], party_member_ids: ["a"] });
    expect(encounterDifficulty(fight, lookups).allyAdjustedXp).toBe(700);
  });

  // #1115: a pet backed by a CR 3 monster still ignores combat; counting it would
  // read the same fight as easier than it is.
  it("does not count a pet as an ally, but still counts a familiar on the same stat block", () => {
    const companions = [
      { id: "pet", companion_type: "pet", source_monster_id: "knight", source_npc_id: null },
      { id: "fam", companion_type: "familiar", source_monster_id: "knight", source_npc_id: null },
    ] as unknown as Companion[];
    const lookups = difficultyLookups({ ...rows, companions });
    expect(lookups.companionCr("pet")).toBeUndefined();
    expect(lookups.companionCr("fam")).toBe("3");
    const withPet = source({ companion_ids: ["pet"], party_member_ids: ["a"] });
    expect(encounterDifficulty(withPet, lookups).allyAdjustedXp).toBe(0);
  });

  it("counts a party member the party no longer has as level 1", () => {
    const fight = source({ party_member_ids: ["ghost"] });
    expect(encounterDifficulty(fight, difficultyLookups(rows)).partyThresholds.easy).toBe(25);
  });

  it("judges an encounter with no party against one level-3 hero", () => {
    const fight = source({ combatants: [combatant({ id: "c1", monster_id: "wolf" })] });
    expect(encounterDifficulty(fight, difficultyLookups(rows)).partyThresholds.easy).toBe(75);
  });
});
