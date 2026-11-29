import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "dm" }) }));

import { fetchPortraitSubject } from "./usePortraitSubject";

const classRow = (class_name: string, subclass_name: string | null, levels: number, is_primary: boolean, sort_order: number) => ({
  class_name, subclass_name, levels, is_primary, sort_order,
});

beforeEach(() => fake.reset());

describe("fetchPortraitSubject: a party member", () => {
  // Bug caught (#1284): the portrait was painted from the primary-class mirror, so a Fighter 4 / Wizard 3 was a plain "Fighter".
  it("describes the character by every class they hold", async () => {
    fake.seed("party_members", [{
      id: "pm1", campaign_id: "c1", name: "Wren", species_id: null, subrace: null, level: 7, portrait_url: null,
      character_classes: [classRow("Wizard", null, 3, false, 1), classRow("Fighter", "Champion", 4, true, 0)],
    }]);
    const subject = await fetchPortraitSubject({ kind: "party", id: "pm1" }, "c1");
    expect(subject?.context).toContain("Fighter 4 / Wizard 3");
  });

  it("names the subclass of a single-class character", async () => {
    fake.seed("party_members", [{
      id: "pm1", campaign_id: "c1", name: "Wren", species_id: null, subrace: null, level: 5, portrait_url: null,
      character_classes: [classRow("Fighter", "Champion", 5, true, 0)],
    }]);
    const subject = await fetchPortraitSubject({ kind: "party", id: "pm1" }, "c1");
    expect(subject?.context).toContain("Fighter (Champion)");
  });
});
