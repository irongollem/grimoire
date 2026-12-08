import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { eatOnTheRoad } from "./rationsIo";

const C = "c1";
const PM = "pm-1";
const fake = createSupabaseFake();
const admin = fake.client as unknown as SupabaseClient;
const input = { campaignId: C, memberId: PM, gameSystem: "dnd5e-2014" as string | null, days: 3 };
const RATIONS = "srd_rations";
const pack = (id: string, quantity: number, carried_by: string | null, over: Record<string, unknown> = {}) => ({ id, campaign_id: C, quantity, carried_by, quality: "standard", item_id: null, library_item_id: RATIONS, name: "Rations", ...over });

// A stand-in for `take_rations` (migration 20261208012557): it takes what was planned and writes the hunger. Its own
// refusal of rows that moved is proven against the database (`supabase/tests/take_rations.test.sql`).
function serveTakeRations() {
  fake.onRpc("take_rations", async (args) => {
    for (const t of args.p_takes as { id: string; taken: number }[]) {
      const row = fake.rows("party_inventory").find((r) => r.id === t.id);
      if (row === undefined) throw new Error(`no row ${t.id}`);
      const left = (row.quantity as number) - t.taken;
      await (left === 0 ? fake.client.from("party_inventory").delete().eq("id", t.id) : fake.client.from("party_inventory").update({ quantity: left }).eq("id", t.id));
    }
    await fake.client.from("party_members").update({ days_without_food: args.p_run, conditions: args.p_conditions }).eq("id", args.p_member_id);
  });
}

beforeEach(() => {
  fake.reset();
  serveTakeRations();
  fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "rations", enabled: true }]);
  fake.seed("party_members", [{ id: PM, campaign_id: C, name: "Brannor", con: 10, ruleset: "2014", conditions: [], days_without_food: 0 }]);
  fake.seed("library_items", [{ id: RATIONS, is_ration: true }, { id: "srd_rope", is_ration: false }]);
});

describe("eatOnTheRoad", () => {
  // Bug caught: rations eaten in a campaign that never switched the rule on, or at a system it is not written for.
  it("a food rule switched off eats nothing", async () => {
    fake.reset();
    serveTakeRations();
    fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "rations", enabled: false }]);
    fake.seed("party_inventory", [pack("own", 5, PM)]);
    expect(await eatOnTheRoad(admin, input)).toBeNull();
    expect(fake.rows("party_inventory")[0].quantity).toBe(5);
    fake.reset();
    serveTakeRations();
    fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "rations", enabled: true }]);
    fake.seed("party_inventory", [pack("own", 5, PM)]);
    expect(await eatOnTheRoad(admin, { ...input, gameSystem: "pf2e" })).toBeNull();
    expect(fake.rows("party_inventory")[0].quantity).toBe(5);
  });

  // Bug caught: the stash drained before the pack, or another campaign's or traveller's rows eaten from.
  it("eats the pack before the stash, and only this campaign's and this character's rows", async () => {
    fake.seed("party_inventory", [pack("own", 2, PM), pack("stash", 9, null), pack("theirs", 9, "pm-2"), pack("elsewhere", 9, null, { campaign_id: "c2" })]);
    const line = await eatOnTheRoad(admin, input);
    expect(line).toBe("Brannor eats 2 rations from their pack and 1 ration from the party stash.");
    expect(Object.fromEntries(fake.rows("party_inventory").map((r) => [r.id, r.quantity]))).toEqual({ stash: 8, theirs: 9, elsewhere: 9 });
  });

  // Bug caught: a thing recognised as food by its name, so a row called "Rations" linked to no ration item was eaten.
  it("a ration row is never recognised by its name", async () => {
    fake.seed("party_inventory", [pack("rope", 5, PM, { library_item_id: "srd_rope", name: "Rations" }), pack("free", 5, PM, { library_item_id: null, name: "Rations" })]);
    await eatOnTheRoad(admin, input);
    expect(fake.rows("party_inventory").map((r) => r.quantity)).toEqual([5, 5]);
  });

  // Bug caught: hunger never reaching the sheet, or charged by the wrong edition's allowance.
  it("hunger past the allowance costs Exhaustion by edition and the run is kept on the sheet", async () => {
    const line = await eatOnTheRoad(admin, { ...input, days: 5 });
    expect(line).toBe("Brannor goes without food for 5 days: 2 levels of Exhaustion.");
    const [me] = fake.rows("party_members");
    expect(me.days_without_food).toBe(5);
    expect(me.conditions).toMatchObject([{ name: "Exhaustion", level: 2 }]);
  });

  // Bug caught: a good meal leaving the run of hungry days standing.
  it("a day eaten resets the run", async () => {
    fake.reset();
    serveTakeRations();
    fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "rations", enabled: true }]);
    fake.seed("party_members", [{ id: PM, campaign_id: C, name: "Brannor", con: 10, ruleset: "2014", conditions: [], days_without_food: 3 }]);
    fake.seed("library_items", [{ id: RATIONS, is_ration: true }]);
    fake.seed("party_inventory", [pack("own", 5, PM)]);
    await eatOnTheRoad(admin, { ...input, days: 1 });
    expect(fake.rows("party_members")[0].days_without_food).toBe(0);
  });

  // Bug caught: a 2014 character at a 2024 table charged the 2014 allowance (3 + Con days), though hunger is the
  // table's rule: 5 hungry days cost 2 levels instead of the campaign's 1.
  it("charges hunger by the campaign's edition, not the character's", async () => {
    const line = await eatOnTheRoad(admin, { ...input, gameSystem: "dnd5e-2024", days: 5 });
    expect(line).toBe("Brannor goes without food for 5 days: 1 level of Exhaustion.");
  });

  // Bug caught: the meal written as planned remainders, so two rations handed over meanwhile were overwritten and
  // reappeared. The database is told what was seen, so it can refuse rows that moved.
  it("tells the database what it saw of each row, so a row that moved can refuse the meal", async () => {
    fake.seed("party_inventory", [pack("own", 2, PM), pack("stash", 9, null)]);
    await eatOnTheRoad(admin, input);
    const call = fake.calls.find((c) => c.kind === "rpc" && c.target === "take_rations");
    expect(call?.payload).toMatchObject({ p_takes: [{ id: "own", taken: 2, seen: 2 }, { id: "stash", taken: 1, seen: 9 }], p_seen_run: 0, p_seen_conditions: [] });
  });

  // Bug caught: a meal refused because the rations moved dropped altogether, the journey eaten from nothing.
  it("reads and plans the meal again when the database says the rations moved", async () => {
    fake.seed("party_inventory", [pack("own", 5, PM)]);
    fake.failNext("take_rations", { message: "moved", code: "40001" });
    expect(await eatOnTheRoad(admin, input)).toBe("Brannor eats 3 rations from their pack.");
    expect(fake.calls.filter((c) => c.kind === "rpc" && c.target === "take_rations")).toHaveLength(2);
    expect(fake.rows("party_inventory")[0].quantity).toBe(2);
  });

  // Bug caught: a meal retried forever while the pack keeps changing.
  it("gives up after three refusals, taking nothing", async () => {
    fake.seed("party_inventory", [pack("own", 5, PM)]);
    for (let n = 0; n < 3; n++) fake.failNext("take_rations", { message: "moved", code: "40001" });
    await expect(eatOnTheRoad(admin, input)).rejects.toThrow("kept moving");
    expect(fake.rows("party_inventory")[0].quantity).toBe(5);
  });

  // Bug caught: a character of another campaign written to because the id was trusted.
  it("throws for a character that is not of this campaign, and writes nothing", async () => {
    fake.seed("campaign_rules", [{ campaign_id: "c2", rule_key: "rations", enabled: true }]);
    await expect(eatOnTheRoad(admin, { ...input, campaignId: "c2" })).rejects.toThrow("not of this campaign");
  });
});
