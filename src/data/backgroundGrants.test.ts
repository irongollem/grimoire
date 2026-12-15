import { describe, expect, it } from "vitest";
import { stableSrdId } from "@/lib/library/open5eApi";
import { GEAR } from "./gear";
import { PROVISIONS } from "./provisions";
import { AMMUNITION } from "./ammunition";
import { BACKGROUND_GRANTS } from "./backgroundGrants";

describe("background equipment references", () => {
  it("keeps every bundled reference resolvable in the background's edition", () => {
    const catalogue = new Map([...GEAR, ...PROVISIONS, ...AMMUNITION].map((item) =>
      [stableSrdId(`grimoire-bundled:${item.name}`), item]));
    for (const [id, grants] of Object.entries(BACKGROUND_GRANTS)) {
      const edition = id.includes("_2024_") ? "2024" : "2014";
      for (const { library_item_id: ref, quantity } of grants.a.items) {
        expect(Number.isInteger(quantity) && quantity > 0, id).toBe(true);
        if (ref.startsWith("srd_grimoire_bundled_")) {
          const item = catalogue.get(ref);
          expect(item, `${id}: ${ref}`).toBeDefined();
          expect(item?.ruleset ?? edition, ref).toBe(edition);
        } else {
          expect(ref.startsWith("srd_srd_2024_"), ref).toBe(edition === "2024");
        }
      }
    }
  });

  it("credits the 2014 Acolyte’s pouch as both a container and spendable coins", () => {
    // SRD 5.1 Acolyte gives a pouch containing 15 gp.
    const { items, coins } = BACKGROUND_GRANTS.srd_srd_acolyte.a;
    expect(items).toContainEqual({ library_item_id: "srd_grimoire_bundled_pouch", quantity: 1 });
    expect(coins).toEqual(["15 GP"]);
    for (const grants of Object.values(BACKGROUND_GRANTS)) {
      for (const coin of grants.a.coins) expect(coin).toMatch(/^[1-9]\d* GP$/);
    }
  });

  it("offers the cash alternative only for 2024 and never multiplies a bundle of ammunition", () => {
    // SRD 5.2 Soldier grants twenty arrows or the gold option. A catalogue unit already holds twenty.
    expect(BACKGROUND_GRANTS.srd_srd_2024_soldier.a.items)
      .toContainEqual({ library_item_id: "srd_grimoire_bundled_arrows_20", quantity: 1 });
    for (const [id, grants] of Object.entries(BACKGROUND_GRANTS)) {
      expect(grants.b, id).toEqual(id.includes("_2024_") ? { items: [], coins: ["50 GP"] } : null);
    }
  });
});
