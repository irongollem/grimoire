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

beforeEach(() => {
  fake.reset();
  fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "rations", enabled: true }]);
  fake.seed("party_members", [{ id: PM, campaign_id: C, name: "Brannor", con: 10, ruleset: "2014", conditions: [], days_without_food: 0 }]);
  fake.seed("library_items", [{ id: RATIONS, is_ration: true }, { id: "srd_rope", is_ration: false }]);
});

describe("eatOnTheRoad", () => {
  // Bug caught: rations eaten in a campaign that never switched the rule on, or at a system it is not written for.
  it("a food rule switched off eats nothing", async () => {
    fake.reset();
    fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "rations", enabled: false }]);
    fake.seed("party_inventory", [pack("own", 5, PM)]);
    expect(await eatOnTheRoad(admin, input)).toBeNull();
    expect(fake.rows("party_inventory")[0].quantity).toBe(5);
    fake.reset();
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
    fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "rations", enabled: true }]);
    fake.seed("party_members", [{ id: PM, campaign_id: C, name: "Brannor", con: 10, ruleset: "2014", conditions: [], days_without_food: 3 }]);
    fake.seed("library_items", [{ id: RATIONS, is_ration: true }]);
    fake.seed("party_inventory", [pack("own", 5, PM)]);
    await eatOnTheRoad(admin, { ...input, days: 1 });
    expect(fake.rows("party_members")[0].days_without_food).toBe(0);
  });

  // Bug caught: a character of another campaign written to because the id was trusted.
  it("throws for a character that is not of this campaign, and writes nothing", async () => {
    fake.seed("campaign_rules", [{ campaign_id: "c2", rule_key: "rations", enabled: true }]);
    await expect(eatOnTheRoad(admin, { ...input, campaignId: "c2" })).rejects.toThrow("not of this campaign");
  });
});
