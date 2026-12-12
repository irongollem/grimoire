import { describe, expect, it } from "vitest";
import {
  addCreature,
  addedCount,
  CAMPAIGN_SHOWN,
  changeCount,
  pickerGroups,
  type CreatureOption,
} from "./creaturePicker";
import type { CombatantDef } from "@/types/encounter.types";
import type { MonsterIndexEntry } from "@/types/monster.types";
import type { NpcListRow } from "@/types/npc.types";

function monster(id: string, over: Partial<MonsterIndexEntry> = {}): MonsterIndexEntry {
  return { id, name: id, challenge_rating: "1", source: null, source_title: null, is_shared: false, campaign_id: "c1", ...over } as MonsterIndexEntry;
}
const npc = (id: string, relationship: string): NpcListRow => ({ id, name: id, relationship, stat_block: null }) as unknown as NpcListRow;

const hob: CreatureOption = { kind: "monster", id: "hob", name: "Hob", cr: "1", source: null, sourceTitle: null, factionId: "enemy" };
const slot = (id: string, over: Partial<CombatantDef> = {}): CombatantDef => ({
  id,
  monster_id: "hob",
  npc_id: null,
  count: 1,
  faction_id: "enemy",
  custom_name: null,
  ...over,
});

function groups(monsters: MonsterIndexEntry[], query = "", npcs: NpcListRow[] = [], hidden = new Set<string>()) {
  return pickerGroups({ monsters, npcs, campaignId: "c1", hiddenMonsterIds: hidden, query });
}
const ids = (rows: CreatureOption[]) => rows.map((r) => r.id);

describe("pickerGroups", () => {
  it("lists the campaign's own, then the DM's personal ones, then NPCs, and keeps library rows out of that group", () => {
    const out = groups(
      [monster("lib", { is_shared: true, campaign_id: null }), monster("personal", { campaign_id: null }), monster("here")],
      "",
      [npc("oake", "friendly")],
    );
    expect(ids(out.campaign)).toEqual(["here", "personal", "oake"]);
    expect(ids(out.library)).toEqual([]);
  });

  it("finds library rows by typing, and leaves out what the campaign hid", () => {
    const rows = [monster("hobgoblin", { is_shared: true }), monster("hobnock", { is_shared: true }), monster("ogre", { is_shared: true })];
    expect(ids(groups(rows, " HOB ", [], new Set(["hobnock"])).library)).toEqual(["hobgoblin"]);
  });

  it("says how many it did not list, rather than dropping them unsaid", () => {
    const many = Array.from({ length: CAMPAIGN_SHOWN + 3 }, (_, i) => monster(`m${i}`));
    const out = groups(many);
    expect(out.campaign).toHaveLength(CAMPAIGN_SHOWN);
    expect(out.campaignMore).toBe(3);
  });

  it("puts a friendly NPC on the allies, not among the enemies", () => {
    expect(groups([], "", [npc("oake", "friendly")]).campaign[0].factionId).toBe("ally");
  });
});

describe("addCreature", () => {
  it("adds to the first slot of the creature instead of making a second one", () => {
    const once = addCreature([], hob, "a");
    const twice = addCreature(once, hob, "b");
    expect(twice).toEqual([slot("a", { count: 2 })]);
  });

  it("does not add to an NPC slot when a monster shares its id", () => {
    const out = addCreature([slot("n", { monster_id: null, npc_id: "hob" })], hob, "m");
    expect(out.map((c) => [c.id, c.count])).toEqual([["n", 1], ["m", 1]]);
  });

  it("gives a creature at 20 no more, and opens no second slot for it", () => {
    expect(addCreature([slot("a", { count: 20 })], hob, "b")).toEqual([slot("a", { count: 20 })]);
  });

  it("counts a creature over all its slots", () => {
    expect(addedCount([slot("a", { count: 2 }), slot("b", { count: 3, faction_id: "ally" })], hob)).toBe(5);
  });

  it("never steps a slot below one", () => {
    expect(changeCount([slot("a")], "a", -1)[0].count).toBe(1);
  });
});
