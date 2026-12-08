import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { consumeBack, downtimeEnabled, loadPreppedBacks } from "./downtimeIo";

const C = "00000000-0000-4000-8000-0000000000c1";
const OTHER = "00000000-0000-4000-8000-0000000000c2";
const NPC = "00000000-0000-4000-8000-0000000000a1";
const fake = createSupabaseFake();
const client = fake.client as unknown as SupabaseClient;

const row = (over: Record<string, unknown>) => ({
  id: "b1", campaign_id: C, activity_key: "carouse", reward_type: "npc", reward_id: NPC, is_recurring: false, position: 0, consumed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", ...over,
});

beforeEach(() => fake.reset());

describe("downtimeEnabled", () => {
  // Bug caught: a campaign with no rule row read as off, though the rule is on by default.
  it("counts no rule row as enabled", async () => {
    expect(await downtimeEnabled(client, C)).toBe(true);
  });

  // Bug caught: the switch ignored, so a campaign that turned The Interlude off still gets events.
  it("reads a rule switched off as disabled, and one switched on as enabled", async () => {
    fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "downtime", enabled: false }]);
    expect(await downtimeEnabled(client, C)).toBe(false);
    fake.reset();
    fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "downtime", enabled: true }]);
    expect(await downtimeEnabled(client, C)).toBe(true);
  });

  // Bug caught: another rule's switch (rations off) read as the Interlude's.
  it("reads the downtime rule and not another rule's row", async () => {
    fake.seed("campaign_rules", [{ campaign_id: C, rule_key: "rations", enabled: false }]);
    expect(await downtimeEnabled(client, C)).toBe(true);
  });

  // Bug caught: another campaign's switch read for this one.
  it("reads only this campaign's row", async () => {
    fake.seed("campaign_rules", [{ campaign_id: OTHER, rule_key: "downtime", enabled: false }]);
    expect(await downtimeEnabled(client, C)).toBe(true);
  });
});

describe("loadPreppedBacks", () => {
  // Bug caught: used-up backs and other campaigns' backs dealt again, and the reward named by guess.
  it("reads this campaign's unconsumed backs with the reward's name, and a gone reward stays nameless", async () => {
    fake.seed("npcs", [{ id: NPC, campaign_id: C, name: "Sela" }]);
    fake.seed("downtime_deck_backs", [
      row({}),
      row({ id: "used", consumed_at: "2026-12-02T00:00:00Z" }),
      row({ id: "foreign", campaign_id: OTHER }),
      row({ id: "gone", reward_id: "00000000-0000-4000-8000-0000000000ff" }),
    ]);
    const backs = await loadPreppedBacks(client, C);
    expect(backs.map((b) => [b.back.id, b.rewardName])).toEqual([["b1", "Sela"], ["gone", null]]);
  });

  // Bug caught: an item reward stored as an entry on its base (as the deck editor writes it) looked up as one id,
  // found nowhere, and told to the narrator as "whose name could not be read".
  it("names an item reward held on a base, as the table names anything held", async () => {
    fake.seed("library_items", [
      { id: "srd_flame_tongue", name: "Flame Tongue", rarity: "rare", item_type: "weapon", cost: null, tags: [], bases: { items: [{ item: "srd_greatsword" }] } },
      { id: "srd_greatsword", name: "Greatsword", rarity: "mundane", item_type: "weapon", cost: "50 gp", weight: 6, tags: [] },
    ]);
    fake.seed("downtime_deck_backs", [row({ reward_type: "item", reward_id: "srd_flame_tongue@srd_greatsword" })]);
    const [prepped] = await loadPreppedBacks(client, C);
    expect(prepped.rewardName).toBe("Flame Tongue (Greatsword)");
  });
});

describe("consumeBack", () => {
  // Bug caught: a one-shot back dealt again at every later draw.
  it("stamps a one-shot back as used", async () => {
    fake.seed("downtime_deck_backs", [row({})]);
    await consumeBack(client, C, { id: "b1", is_recurring: false });
    expect(fake.rows("downtime_deck_backs")[0].consumed_at).not.toBeNull();
  });

  // Bug caught: a recurring back ("this fence is always who rogues find") used up by its first draw.
  it("leaves a recurring back alone", async () => {
    fake.seed("downtime_deck_backs", [row({ is_recurring: true })]);
    await consumeBack(client, C, { id: "b1", is_recurring: true });
    expect(fake.rows("downtime_deck_backs")[0].consumed_at).toBeNull();
  });

  // Bug caught: a back the DM made recurring while the turn ran used up by the stale read, so it left the pile.
  it("leaves a back that became recurring after it was read", async () => {
    fake.seed("downtime_deck_backs", [row({ is_recurring: true })]);
    await consumeBack(client, C, { id: "b1", is_recurring: false });
    expect(fake.rows("downtime_deck_backs")[0].consumed_at).toBeNull();
  });

  // Bug caught: a back of another campaign stamped by an id alone.
  it("stamps only this campaign's row", async () => {
    fake.seed("downtime_deck_backs", [row({ campaign_id: OTHER })]);
    await consumeBack(client, C, { id: "b1", is_recurring: false });
    expect(fake.rows("downtime_deck_backs")[0].consumed_at).toBeNull();
  });
});
