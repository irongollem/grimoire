import { describe, expect, it } from "vitest";
import { coinValue } from "@/lib/currency/currency";
import { DND5E_CURRENCY } from "@/systems/dnd5e/currency/dnd5eCurrency";
import type { ItemRarity, ItemType } from "@/types/item.types";
import { coinBudget, HOARD_RARITIES, HOARD_RULES, tierForLevel, type HoardTier } from "@/systems/dnd5e/treasure/treasureBudget";
import {
  NO_ITEM_TEXT, hoardPlacementRows, itemCount, readHoard, rerollHoardPart, resolveTier, rollHoard,
  type HoardEnv, type HoardPoolItem,
} from "./hoardRoll";

const item = (id: string, rarity: ItemRarity, extra: Partial<HoardPoolItem> = {}): HoardPoolItem =>
  ({ id, name: `Item ${id}`, rarity, item_type: "wondrous" as ItemType, bases: null, ...extra });

const everyRarity: HoardPoolItem[] = (["mundane", "common", "uncommon", "rare", "very_rare", "legendary", "artifact"] as ItemRarity[]).flatMap((r) =>
  [1, 2, 3].map((n) => item(`${r}-${n}`, r)),
);
const env = (pool: HoardPoolItem[] = everyRarity): HoardEnv => ({ currency: DND5E_CURRENCY, pool });
const tiers: HoardTier[] = [1, 2, 3, 4];
const seeds = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

describe("the tier", () => {
  // Bug caught: a boundary off by one (level 4 or 10 or 16 landing in the next tier).
  it.each([[1, 1], [4, 1], [5, 2], [10, 2], [11, 3], [16, 3], [17, 4], [20, 4]])("level %i is tier %i", (level, tier) => {
    expect(tierForLevel(level)).toBe(tier);
  });

  // Bug caught: auto ignoring the party, or a card pick being overridden by it.
  it("reads the party on auto and the card's pick otherwise", () => {
    expect(resolveTier("auto", [6, 6, 8])).toBe(2);
    expect(resolveTier("3", [1, 1])).toBe(3);
    expect(resolveTier(null, [17, 18])).toBe(4);
  });

  // Bug caught: an empty party averaging to NaN and falling through to tier 4.
  it("is tier 1 with no party", () => {
    expect(resolveTier("auto", [])).toBe(1);
  });

  // Bug caught: an unreadable pick (a tier 9) crashing the rule table lookup.
  it("reads an unknown pick as auto", () => {
    expect(resolveTier("9", [12])).toBe(3);
  });
});

describe("the rule's data", () => {
  // Bug caught: a weight table that no longer sums to 100, so a rarity is over- or under-drawn.
  it.each(tiers)("tier %i weights sum to 100", (tier) => {
    expect(Object.values(HOARD_RULES[tier].weights).reduce((a, b) => a + b, 0)).toBe(100);
  });

  // Bug caught: mundane or artifact slipping onto a tier's list.
  it("lists neither mundane nor artifact", () => {
    for (const tier of tiers) for (const rarity of Object.keys(HOARD_RULES[tier].weights)) expect(HOARD_RARITIES).toContain(rarity);
    expect(HOARD_RARITIES).not.toContain("mundane");
    expect(HOARD_RARITIES).not.toContain("artifact");
  });
});

describe("the Treasure budget advisor's range", () => {
  // Bug caught: the roll and the advisor drifting apart (a copy of the formula in one of them): a rolled hoard's coins must lie in the stated range.
  it.each(tiers)("tier %i coins always lie inside coinBudget", (tier) => {
    const { low, high } = coinBudget(tier);
    for (const seed of seeds) {
      const read = readHoard(rollHoard(env(), tier, seed), env());
      if (!read.ok) throw new Error("unreadable");
      const gold = coinValue(read.coins, DND5E_CURRENCY) / 100;
      expect(gold).toBeGreaterThanOrEqual(low);
      expect(gold).toBeLessThanOrEqual(high);
    }
  });
});

describe("rollHoard", () => {
  // Bug caught: a hoard that changes between renders (a clock or Math.random in the rule).
  it("is a pure function of the seed", () => {
    for (const tier of tiers) expect(rollHoard(env(), tier, 42)).toEqual(rollHoard(env(), tier, 42));
  });

  // Bug caught: every seed giving the same hoard (the part seed not used).
  it("gives other hoards for other seeds", () => {
    expect(new Set(seeds.map((s) => JSON.stringify(rollHoard(env(), 2, s)))).size).toBeGreaterThan(50);
  });

  // Bug caught: an item count outside the tier's range.
  it.each(tiers)("tier %i holds the tier's number of items", (tier) => {
    const { sides, plus } = HOARD_RULES[tier].items;
    for (const seed of seeds) {
      const count = rollHoard(env(), tier, seed).filter((p) => p.key.startsWith("item")).length;
      expect(count).toBeGreaterThanOrEqual(1 + plus);
      expect(count).toBeLessThanOrEqual(sides + plus);
      expect(count).toBe(itemCount(tier, seed));
    }
  });

  // Bug caught: the coin formula using the wrong base or divisor (value outside base*2/7 .. base*12/7).
  it.each(tiers)("tier %i coins are base x 2d6 / 7 in the price coin", (tier) => {
    const base = HOARD_RULES[tier].coinBase;
    for (const seed of seeds) {
      const coins = readHoard(rollHoard(env(), tier, seed), env());
      if (!coins.ok) throw new Error("unreadable");
      const gold = coinValue(coins.coins, DND5E_CURRENCY) / 100;
      expect(gold).toBeGreaterThanOrEqual(Math.round((base * 2) / 7));
      expect(gold).toBeLessThanOrEqual(Math.round((base * 12) / 7));
    }
  });

  // Bug caught: coins counted in the smallest coin (copper) instead of the price coin.
  it("counts the base in the campaign's price coin", () => {
    const [coins] = rollHoard(env(), 1, 5);
    const read = readHoard([coins], env());
    if (!read.ok) throw new Error("unreadable");
    expect(coinValue(read.coins, DND5E_CURRENCY)).toBeGreaterThanOrEqual(14 * 100);
  });

  // Bug caught: a mundane or artifact item drawn, or a rarity the tier does not give.
  it.each(tiers)("tier %i only draws its own rarities, never mundane or artifact", (tier) => {
    const allowed = Object.keys(HOARD_RULES[tier].weights);
    // The pool is rich in every rarity, so a draw never has to fall back.
    for (const seed of seeds) {
      for (const part of rollHoard(env(), tier, seed).filter((p) => p.key.startsWith("item"))) {
        const rarity = everyRarity.find((i) => i.id === part.ref)?.rarity;
        expect(allowed).toContain(rarity);
      }
    }
  });

  // Bug caught: the weights ignored (a flat pick between rarities).
  it("follows the weights: tier 1 is mostly common", () => {
    const rarities = seeds.flatMap((s) => rollHoard(env(), 1, s).filter((p) => p.ref !== undefined).map((p) => everyRarity.find((i) => i.id === p.ref)?.rarity));
    const common = rarities.filter((r) => r === "common").length / rarities.length;
    expect(common).toBeGreaterThan(0.6);
    expect(common).toBeLessThan(0.8);
  });

  // Bug caught: a rarity with nothing visible leaving an empty row, or drawing up a rarity instead of down.
  it("drops one rarity down when the wanted one is not visible", () => {
    const pool = [item("c1", "common"), item("l1", "legendary")];
    const drawn = seeds.flatMap((s) => rollHoard(env(pool), 4, s).filter((p) => p.key.startsWith("item")));
    // Tier 4 wants rare / very rare / legendary: with only common and legendary visible, rare and very rare fall to common.
    expect(drawn.every((p) => p.ref === "c1" || p.ref === "l1")).toBe(true);
    expect(drawn.some((p) => p.ref === "c1")).toBe(true);
  });

  // Bug caught: an item invented when the campaign sees none (or a tier-1 hoard drawing above its tier to find one).
  it("says so, and invents nothing, when no item is visible", () => {
    const parts = rollHoard(env([]), 3, 9).filter((p) => p.key.startsWith("item"));
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) {
      expect(part.value).toBe(NO_ITEM_TEXT);
      expect(part.ref).toBeUndefined();
    }
    // Only above-tier items are visible to a tier 1: they are not drawn.
    expect(rollHoard(env([item("l1", "legendary")]), 1, 3).filter((p) => p.ref !== undefined)).toEqual([]);
  });

  // Bug caught: items of a book that is not switched on being drawn: only the pool given is ever read.
  it("draws only from the pool it is given", () => {
    const pool = [item("only", "common"), item("only2", "uncommon")];
    for (const seed of seeds) for (const part of rollHoard(env(pool), 1, seed)) if (part.ref) expect(["only", "only2"]).toContain(part.ref);
  });

  // Bug caught: a price or cost leaking onto a row.
  it("shows no price and credits the rule on every row", () => {
    for (const part of rollHoard(env(), 2, 11)) {
      expect(part.source).toMatch(/^Grimoire rule · Tier 2/);
      expect(part.source).not.toMatch(/\bgp\b|price|cost/i);
    }
  });

  // Bug caught: a composed `entry@base` reference losing its base, or its name.
  it("draws an entry that comes on bases on one of them, named for it", () => {
    const base = item("longsword", "mundane", { name: "Longsword" });
    const entry = item("flame", "uncommon", { name: "Flame Tongue", bases: { name: "Flame Tongue ({base})", items: [{ item: "longsword" }] } as HoardPoolItem["bases"] });
    const part = rollHoard(env([base, entry]), 2, 1).find((p) => p.ref !== undefined);
    expect(part?.ref).toBe("flame@longsword");
    expect(part?.value).toBe("Flame Tongue (Longsword)");
  });
});

describe("rerollHoardPart", () => {
  // Bug caught: a die on one row rerolling another, or changing the key.
  it("rerolls only the named part, purely", () => {
    const parts = rollHoard(env(), 3, 1);
    const again = rerollHoardPart(env(), 3, "item1", 99, parts);
    expect(again.key).toBe("item1");
    expect(again).toEqual(rerollHoardPart(env(), 3, "item1", 99, parts));
    expect(rerollHoardPart(env(), 3, "coins", 99, parts).key).toBe("coins");
  });
});

describe("readHoard", () => {
  // Bug caught: Create writing the rolled item when the DM typed another over it, or losing the link on an untouched one.
  it("keeps the link of an untouched item and drops it for one typed over", () => {
    const parts = rollHoard(env(), 2, 4);
    const first = parts.find((p) => p.ref !== undefined);
    if (!first) throw new Error("no item");
    const kept = readHoard(parts, env());
    const typed = readHoard(parts.map((p) => (p === first ? { ...p, value: "A cracked mirror" } : p)), env());
    if (!kept.ok || !typed.ok) throw new Error("unreadable");
    expect(kept.items.find((i) => i.ref === first.ref)).toBeDefined();
    expect(typed.items.find((i) => i.name === "A cracked mirror")?.ref).toBeNull();
  });

  // Bug caught: a "nothing to draw" row being written as an item called that.
  it("leaves out a row that found nothing", () => {
    const read = readHoard(rollHoard(env([]), 2, 3), env());
    if (!read.ok) throw new Error("unreadable");
    expect(read.items).toEqual([]);
  });

  // Bug caught: coins the DM mistyped being written as nothing.
  it("refuses coins it cannot read", () => {
    const parts = rollHoard(env(), 1, 1).map((p) => (p.key === "coins" ? { ...p, value: "a pile" } : p));
    expect(readHoard(parts, env())).toMatchObject({ ok: false });
  });
});

describe("hoardPlacementRows", () => {
  const home = { campaignId: "c1", placeId: "p1", placeName: "Saltmere" };

  // Bug caught: a coin row with no coins (the table refuses an empty currency drop), or sort order that repeats.
  it("builds a currency row only for real coins, then one item row each, in order", () => {
    const withCoins = hoardPlacementRows({ ok: true, coins: { gp: 5 }, items: [{ ref: "lib-1", name: "A" }, { ref: "lib-2", name: "B" }] }, home);
    expect(withCoins.ok && withCoins.rows.map((r) => [r.kind, r.sort_order])).toEqual([["currency", 0], ["item", 1], ["item", 2]]);
    const noCoins = hoardPlacementRows({ ok: true, coins: {}, items: [{ ref: "lib-1", name: "A" }] }, home);
    expect(noCoins.ok && noCoins.rows.map((r) => [r.kind, r.sort_order])).toEqual([["item", 0]]);
  });

  // Bug caught: a typed-over item written with neither item column set, which quest_beat_loot_item_shape refuses mid-write.
  it("refuses a typed-over item and names it", () => {
    const result = hoardPlacementRows({ ok: true, coins: { gp: 5 }, items: [{ ref: "lib-1", name: "A" }, { ref: null, name: "Cracked mirror" }] }, home);
    expect(result).toEqual({ ok: false, error: expect.stringContaining("Cracked mirror is text you typed") });
    expect(result.ok === false && result.error).toContain("Saltmere");
  });
});
