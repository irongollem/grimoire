import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "admin" }) }));

import { writeCanonicalLibraryArt, MONSTER_CANONICAL_ART, SPELL_CANONICAL_ART } from "./writeCanonicalLibraryArt";

const override = (kind: string, entry_id: string, user_id: string, over: Record<string, unknown> = {}) => ({
  kind, entry_id, user_id, image_url: null, cutout_url: null, portrait_focal_point: null, ...over,
});

beforeEach(() => {
  fake.reset();
  fake.seed("library_monsters", [
    { id: "wolf", image_url: "wolf.webp", cutout_url: null, portrait_focal_point: null },
    { id: "dire_wolf", image_url: "wolf.webp", cutout_url: null, portrait_focal_point: null },
    { id: "bear", image_url: "bear.webp", cutout_url: null, portrait_focal_point: null },
  ]);
  fake.seed("library_spells", [{ id: "wolf", image_url: "spell.webp", image_focal_point: null }]);
});

describe("an admin's art edit", () => {
  it("writes every library row showing the same picture, cutout included, and no other row", async () => {
    // Fails if the twins are left out (the edit shows on one card only) or the cutout is dropped from the row write.
    await writeCanonicalLibraryArt(MONSTER_CANONICAL_ART, { entry_id: "wolf", cutout_url: "cut.webp", portrait_focal_point: { x: 1, y: 2 } });
    const rows = fake.rows("library_monsters");
    for (const id of ["wolf", "dire_wolf"]) {
      expect(rows.find((r) => r.id === id)).toMatchObject({ cutout_url: "cut.webp", portrait_focal_point: { x: 1, y: 2 }, image_url: "wolf.webp" });
    }
    expect(rows.find((r) => r.id === "bear")).toMatchObject({ cutout_url: null, portrait_focal_point: null });
    expect(fake.rows("library_spells")[0]).toMatchObject({ image_focal_point: null });
  });

  it("clears the admin's own override of the edited fields and deletes an override left holding nothing", async () => {
    // Fails if a leftover personal value is kept (it would hide the library version just set) or an emptied row survives.
    fake.seed("library_art_overrides", [
      override("monster", "wolf", "admin", { portrait_focal_point: { x: 9, y: 9 } }),
      override("monster", "dire_wolf", "admin", { portrait_focal_point: { x: 9, y: 9 }, image_url: "mine.webp" }),
      override("spell", "wolf", "admin", { portrait_focal_point: { x: 9, y: 9 } }),
      override("monster", "wolf", "someone-else", { portrait_focal_point: { x: 9, y: 9 } }),
    ]);
    await writeCanonicalLibraryArt(MONSTER_CANONICAL_ART, { entry_id: "wolf", portrait_focal_point: { x: 1, y: 2 } });
    const rows = fake.rows("library_art_overrides");
    expect(rows.find((r) => r.kind === "monster" && r.entry_id === "wolf" && r.user_id === "admin")).toBeUndefined();
    expect(rows.find((r) => r.entry_id === "dire_wolf")).toMatchObject({ image_url: "mine.webp", portrait_focal_point: null });
    expect(rows.find((r) => r.kind === "spell")).toMatchObject({ portrait_focal_point: { x: 9, y: 9 } });
    expect(rows.find((r) => r.user_id === "someone-else")).toBeDefined();
  });

  it("keeps an override that still holds a cutout when only the focal point was edited", async () => {
    // Fails if the emptied-row delete forgets the cutout column (a person's own cutout would vanish).
    fake.seed("library_art_overrides", [override("monster", "wolf", "admin", { cutout_url: "mine-cut.webp", portrait_focal_point: { x: 9, y: 9 } })]);
    await writeCanonicalLibraryArt(MONSTER_CANONICAL_ART, { entry_id: "wolf", portrait_focal_point: { x: 1, y: 2 } });
    expect(fake.rows("library_art_overrides")).toHaveLength(1);
  });

  it("writes a spell's focal point to its own column and never a cutout", async () => {
    await writeCanonicalLibraryArt(SPELL_CANONICAL_ART, { entry_id: "wolf", portrait_focal_point: { x: 3, y: 4 }, cutout_url: "no.webp" });
    expect(fake.rows("library_spells")[0]).toEqual({ id: "wolf", image_url: "spell.webp", image_focal_point: { x: 3, y: 4 } });
  });
});
