// #1264: a fight sends what it spent from a sheet, not the sheet's new values. Each expected spend is the difference worked by hand.
import { describe, expect, it } from "vitest";
import { NO_CASTING, type PlayerSheets } from "../playerSheet";
import { sheetsOf } from "@/test/playerSheets";
import { sheetSpends, sheetsRead } from "./sheetSpend";
import { settleFeatureSpend } from "./features";
import { settleInnateSpend, settleSlotSpend } from "./spells";

type Member = PlayerSheets["members"][number];
type SpellRow = PlayerSheets["casting"]["spells"][number];

function sheets(members: Array<Pick<Member, "id" | "spell_slots"> & Partial<Member>>, spells: Array<Pick<SpellRow, "id" | "party_member_id" | "uses_remaining">> = []): PlayerSheets {
  return sheetsOf({
    members: members.map((m) => ({ resources_used: {}, ...m }) as Member),
    inventory: [],
    items: [],
    beasts: [],
    casting: { ...NO_CASTING, spells: spells as SpellRow[] },
  });
}

const entry = (level: number, max: number, used: number, pool: "spellcasting" | "pact" = "spellcasting") => ({
  level, max, used, pool, recovery: pool === "pact" ? "short" as const : "long" as const,
});

describe("sheetSpends (#1264)", () => {
  // Two casts at 3rd level from one row, and one more from a second row of the same level and pool (a sheet can hold two), are one spend of 3;
  // a pact slot is its own spend, so the database takes it from that pool.
  // Bugs caught: a cast in the batch lost (the last row counted wins), a pact slot charged to the ordinary pool.
  it("fails if casts are not counted per level and pool", () => {
    const now = sheets([{ id: "pm", spell_slots: [entry(3, 2, 0), entry(3, 2, 0, "pact"), entry(3, 1, 0)] }]);
    const read = sheetsRead(now);
    settleSlotSpend(now, "pm", [entry(3, 2, 2), entry(3, 2, 1, "pact"), entry(3, 1, 1)]);
    expect(sheetSpends(read, now)).toEqual([{ memberId: "pm", slots: [{ level: 3, pool: "spellcasting", count: 3 }, { level: 3, pool: "pact", count: 1 }], resources: [], innate: [] }]);
  });

  // Second Wind with 1 of 2 spent, spent once more: one use. Action Surge never spent, spent once: one use, from nothing. Each carries the pool's
  // maximum and how it comes back, which the database needs to refuse a spend past it. Bugs caught: a pool first spent counted as nothing spent,
  // or sent without its maximum (the database cannot tell a spend past it), or without how it recharges.
  it("fails if a resource use is miscounted, or a pool first spent is not counted from nothing", () => {
    const now = sheets([{ id: "pm", spell_slots: [], resources_used: { second_wind: { used: 1, rest: "short" } } }]);
    const read = sheetsRead(now);
    settleFeatureSpend(now, "pm", { used: { second_wind: { used: 2, rest: "short" } }, key: "second_wind", max: 2 });
    settleFeatureSpend(now, "pm", { used: { second_wind: { used: 2, rest: "short" }, action_surge: { used: 1, rest: "long", short_rest_regain: 1 } }, key: "action_surge", max: 1 });
    expect(sheetSpends(read, now)).toEqual([{
      memberId: "pm",
      slots: [],
      resources: [
        { key: "second_wind", count: 1, max: 2, rest: "short" },
        { key: "action_surge", count: 1, max: 1, rest: "long", short_rest_regain: 1 },
      ],
      innate: [],
    }]);
  });

  // Bug caught: an entry that changed with no maximum recorded was sent as a guess (or dropped), so the database lost or mis-capped a spend.
  it("refuses a spent pool whose maximum was never recorded", () => {
    const now = sheets([{ id: "pm", spell_slots: [], resources_used: {} }]);
    const read = sheetsRead(now);
    now.members[0] = { ...now.members[0], resources_used: { rage: { used: 1, rest: "long" } } };
    expect(() => sheetSpends(read, now)).toThrow("rage");
  });

  // An innate grant at 2 uses spent to 1 is one use of that row; another member's grant and an unlimited one (null) are not spent.
  // Bug caught: an innate use written to the wrong member's spend, so the database refuses it or charges the wrong sheet.
  it("fails if an innate use is not charged to its own member", () => {
    const now = sheets(
      [{ id: "pm", spell_slots: [] }, { id: "other", spell_slots: [] }],
      [{ id: "row-a", party_member_id: "pm", uses_remaining: 2 }, { id: "row-b", party_member_id: "other", uses_remaining: 1 }, { id: "row-c", party_member_id: "pm", uses_remaining: null }],
    );
    const read = sheetsRead(now);
    settleInnateSpend(now, { memberId: "pm", spellRowId: "row-a", remaining: 1 });
    expect(sheetSpends(read, now)).toEqual([{ memberId: "pm", slots: [], resources: [], innate: [{ spellRowId: "row-a", count: 1 }] }]);
  });

  // A member the batch spent nothing from sends nothing. Bug caught: every ally in the fight getting a spend call (and a ring) on every batch.
  it("fails if a member nothing was spent from is sent a spend", () => {
    const now = sheets([{ id: "pm", spell_slots: [entry(1, 2, 1)], resources_used: { rage: { used: 1, rest: "long" } } }]);
    expect(sheetSpends(sheetsRead(now), now)).toEqual([]);
  });

  // The read is a copy: a sheet changed in place after it was taken still counts from what was read.
  // Bug caught: the read sharing the slot objects, so an in-place spend shows in both and the difference is nothing.
  it("fails if the read follows a later in-place change to the sheet", () => {
    const now = sheets([{ id: "pm", spell_slots: [entry(1, 2, 0)] }]);
    const read = sheetsRead(now);
    now.members[0].spell_slots[0].used = 1;
    expect(sheetSpends(read, now)).toEqual([{ memberId: "pm", slots: [{ level: 1, pool: "spellcasting", count: 1 }], resources: [], innate: [] }]);
  });
});
