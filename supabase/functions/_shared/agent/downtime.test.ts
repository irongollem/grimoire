import { describe, expect, it } from "vitest";
import { drawDowntime, DOWNTIME_TOOL, effectText, heldRef, parseDowntime, type PreppedBack } from "./downtime";
import { DOWNTIME_ACTIVITIES } from "../../../../src/data/downtimeActivities";
import { DOWNTIME_SEEDS } from "../../../../src/data/downtimeSeeds";

const back = (over: Partial<PreppedBack["back"]> = {}, rewardName: string | null = "Sela"): PreppedBack => ({
  rewardName,
  back: { id: "b1", campaign_id: "c1", activity_key: "carouse", reward_type: "npc", reward_id: "npc-1", is_recurring: false, position: 0, consumed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", ...over },
});

describe("downtime tool", () => {
  // Bug caught: a key the deck has no cards for reaching the draw (an empty answer to the narrator).
  it("accepts an archetype's key and refuses anything else", () => {
    expect(parseDowntime({ activity: "carouse" })).toEqual({ ok: true, activity: "carouse" });
    expect(parseDowntime({ activity: "knitting" }).ok).toBe(false);
    expect(parseDowntime({}).ok).toBe(false);
  });

  // Bug caught: the schema offering fewer archetypes than the deck has, so a whole kind of downtime is never drawn.
  it("lists every archetype of the catalog", () => {
    const schema = DOWNTIME_TOOL.inputSchema as { properties: { activity: { enum: string[] } } };
    expect(schema.properties.activity.enum).toEqual(DOWNTIME_ACTIVITIES.map((a) => a.key));
  });
});

describe("drawDowntime", () => {
  // Bug caught: the DM's prepped story passed over for a random seed.
  it("deals the prepped back before a seed", () => {
    const drawn = drawDowntime("carouse", [back()], () => 1);
    expect(drawn.back?.id).toBe("b1");
    expect(drawn.answer.content).toContain("Sela");
    expect(drawn.answer.content).toContain("npc-1");
  });

  // Bug caught: another archetype's back dealt for this activity.
  it("does not deal a back of another activity", () => {
    const drawn = drawDowntime("craft", [back()], () => 1);
    expect(drawn.back).toBeNull();
  });

  // Bug caught: the die ignored, so every draw gives the first seed.
  it("picks the seed the die points at, by the seeds' weights", () => {
    const seeds = DOWNTIME_SEEDS.filter((s) => s.activityKey === "carouse");
    const total = seeds.reduce((n, s) => n + s.weight, 0);
    const low = drawDowntime("carouse", [], () => 1);
    const high = drawDowntime("carouse", [], (max) => max);
    expect(low.answer.content).toContain(seeds[0].title);
    expect(high.answer.content).toContain(seeds[seeds.length - 1].title);
    expect(total).toBeGreaterThan(0);
  });

  // Bug caught: a seed's card told without its scene or what it brings, leaving the narrator nothing to tell from.
  it("tells the seed's scene, effects and reward, and that the effects are proposals", () => {
    const fence = DOWNTIME_SEEDS.find((s) => s.id === "carouse-fence");
    if (fence === undefined) throw new Error("the fence seed is gone");
    const carouse = DOWNTIME_SEEDS.filter((s) => s.activityKey === "carouse");
    const before = carouse.slice(0, carouse.indexOf(fence)).reduce((n, s) => n + s.weight, 0);
    const total = carouse.reduce((n, s) => n + s.weight, 0);
    // The middle of the fence's own band of the die.
    const drawn = drawDowntime("carouse", [], (max) => Math.ceil(max * ((before + fence.weight / 2) / total)));
    expect(drawn.answer.content).toContain(fence.title);
    expect(drawn.answer.content).toContain(fence.vignette);
    expect(drawn.answer.content).toContain("pays 5 gp");
    expect(drawn.answer.content).toContain("Sela Quillfeather");
    expect(drawn.answer.content).toContain("proposals");
    expect(drawn.back).toBeNull();
  });

  // Bug caught: a back whose reward name could not be read told as if it had one (made up), or dropped.
  it("says so when a back's reward cannot be named", () => {
    const drawn = drawDowntime("carouse", [back({}, null)], () => 1);
    expect(drawn.answer.content).toContain("could not be read");
  });

  // Bug caught: a seed's item the narrator could not give (hand_over needs a giver who holds it), so the card's reward
  // never reached the character. The card itself brings it, once the turn is kept.
  it("brings a seed's item with the card, and tells the narrator not to give it again", () => {
    const withItem = DOWNTIME_SEEDS.find((s) => s.reward.kind === "item");
    if (withItem === undefined) throw new Error("no seed brings an item");
    const seeds = DOWNTIME_SEEDS.filter((s) => s.activityKey === withItem.activityKey);
    const before = seeds.slice(0, seeds.indexOf(withItem)).reduce((n, s) => n + s.weight, 0);
    const total = seeds.reduce((n, s) => n + s.weight, 0);
    const drawn = drawDowntime(withItem.activityKey, [], (max) => Math.ceil(max * ((before + withItem.weight / 2) / total)));
    expect(drawn.gift).toEqual({ kind: "seed", item: withItem.reward.kind === "item" ? withItem.reward.item : null });
    expect(drawn.answer.content).toContain("goes into the character's pack with the card");
  });

  // Bug caught: a prepped item reward handed out by its name alone (losing what it is), or one whose name could not
  // be read handed out as a nameless thing.
  it("brings a prepped card's item by its reference, and only when it could be named", () => {
    const flame = drawDowntime("carouse", [back({ reward_type: "item", reward_id: "srd_flame_tongue@srd_greatsword" }, "Flame Tongue")], () => 1);
    expect(flame.gift).toEqual({ kind: "held", name: "Flame Tongue", ref: { itemId: null, libraryItemId: "srd_flame_tongue", baseLibraryItemId: "srd_greatsword" } });
    expect(drawDowntime("carouse", [back({ reward_type: "item", reward_id: "srd_flame_tongue" }, null)], () => 1).gift).toBeNull();
    expect(drawDowntime("carouse", [back()], () => 1).gift).toBeNull();
  });

  // Bug caught: a deck with nothing to give counted as a draw (the reply's one draw spent).
  it("answers an error when the deck has no card", () => {
    expect(drawDowntime("nonsense", [], () => 1).answer.isError).toBe(true);
  });
});

describe("heldRef", () => {
  // Bug caught: a campaign item's id read as a library entry, or an entry on a base kept whole as one id.
  it("reads a campaign item's id, a library entry, and an entry on a base", () => {
    const own = "00000000-0000-4000-8000-0000000000aa";
    expect(heldRef(own)).toEqual({ itemId: own, libraryItemId: null, baseLibraryItemId: null });
    expect(heldRef("srd_rope")).toEqual({ itemId: null, libraryItemId: "srd_rope", baseLibraryItemId: null });
    expect(heldRef("srd_flame_tongue@srd_greatsword")).toEqual({ itemId: null, libraryItemId: "srd_flame_tongue", baseLibraryItemId: "srd_greatsword" });
  });
});

describe("effectText", () => {
  // Bug caught: a loss told as a gain.
  it("words coins, hit points and conditions with their direction", () => {
    const shared = { applied: false, note: null };
    expect(effectText({ ...shared, kind: "gold", gain: {}, spend: { gp: 5 } })).toBe("the character pays 5 gp");
    expect(effectText({ ...shared, kind: "hp", delta: -3 })).toBe("the character loses 3 hit points");
    expect(effectText({ ...shared, kind: "hp", delta: 4 })).toBe("the character recovers 4 hit points");
    expect(effectText({ ...shared, kind: "condition", condition: "poisoned" })).toBe("the character is poisoned");
  });
});
