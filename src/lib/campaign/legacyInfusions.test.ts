import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { upgradeLegacyInfusions, upgradeMemberInfusions } from "./legacyInfusions";

const POUCH = "11111111-1111-4111-8111-111111111111";
const SHIELD = "22222222-2222-4222-8222-222222222222";
const HOMEBREW = "33333333-3333-4333-8333-333333333333";
const infusion = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, user_id: null, source_document_key: "grimoire-system", mechanics: { option_of: { set: "artificer_infusion", min_level: 2 } }, ...extra,
});

describe("upgradeMemberInfusions", () => {
  const ids = new Map([["Bag of Holding", POUCH], ["Repulsion Shield", SHIELD]]);

  // Bug: an old backup's names stayed in infusions_known, showed as nothing and still counted against the cap.
  it("turns known infusion names into row ids and drops a name with no row, keeping ids already there", () => {
    const member = { name: "Nessa", class_choices: { other: 1, infusions_known: ["Bag of Holding", "Gone Infusion", HOMEBREW] } };
    expect(upgradeMemberInfusions(member, ids).class_choices).toEqual({ other: 1, infusions_known: [POUCH, HOMEBREW] });
  });

  // Bug: an active infusion lost the item it is on.
  it("turns an active infusion's name into its row and keeps the item it is on", () => {
    const member = { active_infusions: [{ name: "Repulsion Shield", inv_item_id: "inv-1" }, { name: "Gone Infusion", inv_item_id: "inv-2" }] };
    expect(upgradeMemberInfusions(member, ids).active_infusions).toEqual([{ feature_id: SHIELD, inv_item_id: "inv-1" }]);
  });

  it("reads a lone name stored as a string, as the migration did", () => {
    expect(upgradeMemberInfusions({ class_choices: { infusions_known: "Bag of Holding" } }, ids).class_choices).toEqual({ infusions_known: [POUCH] });
  });
});

describe("upgradeLegacyInfusions", () => {
  beforeEach(() => fake.reset());

  it("looks the names up among the Grimoire System infusions only, not a homebrew row of the same name", async () => {
    fake.seed("class_features", [
      infusion(POUCH, "Bag of Holding"),
      infusion(HOMEBREW, "Bag of Holding", { user_id: "dm-1", source_document_key: null }),
    ]);
    const file = { party_members: [{ id: "m1", class_choices: { infusions_known: ["Bag of Holding"] }, active_infusions: [] }] };
    const out = await upgradeLegacyInfusions(file);
    expect(out.party_members[0]!.class_choices).toEqual({ infusions_known: [POUCH] });
    expect(file.party_members[0]!.class_choices.infusions_known).toEqual(["Bag of Holding"]);
  });

  it("asks nothing of the database for a file that already holds ids", async () => {
    const file = { party_members: [{ class_choices: { infusions_known: [POUCH] }, active_infusions: [{ feature_id: POUCH, inv_item_id: "i" }] }] };
    expect(await upgradeLegacyInfusions(file)).toBe(file);
    expect(fake.calls).toHaveLength(0);
  });
});
