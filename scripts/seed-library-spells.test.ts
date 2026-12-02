import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SPELL_WHILE_ACTIVE } from "@/data/spellWhileActive";
import { putWhileActive, resolveSpellArt } from "./seed-library-spells";

const spell = (id: string, name: string, image_url: string | null = null, image_focal_point: { x: number; y: number } | null = null) => ({
  id,
  name,
  image_url,
  image_focal_point,
});

describe("resolveSpellArt", () => {
  it("returns nothing for no spells or no picture", () => {
    expect(resolveSpellArt([])).toEqual([]);
    expect(resolveSpellArt([spell("a", "Fireball")])).toEqual([]);
  });

  // Bug: a spell that already has its picture being handed a namesake's (the rule only fills rows without one).
  it("never overwrites a spell's own picture with a namesake's", () => {
    const resolved = resolveSpellArt([spell("a", "Veil", "veil-a.webp"), spell("b", "Veil", "veil-b.webp")]);
    expect(resolved).toEqual([]);
  });

  // Bug: the namesake match case-sensitive, so "FIREBALL" stayed without a picture; the focal point must travel with it.
  it("gives a spell with no picture the picture and focal point of a same-named spell, case-insensitively", () => {
    const resolved = resolveSpellArt([spell("srd_fireball", "Fireball", "fire.webp", { x: 1, y: 2 }), spell("srd_srd_fireball", "FIREBALL")]);
    expect(resolved).toEqual([{ id: "srd_srd_fireball", image_url: "fire.webp", image_focal_point: { x: 1, y: 2 } }]);
  });

  // Bug: row order deciding the donor, so two runs could give different spells different pictures.
  it("lets the lowest id decide when several namesakes have a picture", () => {
    const resolved = resolveSpellArt([spell("b", "Orb", "orb-b.webp"), spell("a", "Orb", "orb-a.webp"), spell("c", "Orb")]);
    expect(resolved).toEqual([{ id: "c", image_url: "orb-a.webp", image_focal_point: null }]);
  });

  it("leaves a spell with no pictured namesake out of the result", () => {
    expect(resolveSpellArt([spell("a", "Orb", "orb.webp"), spell("z", "Lone")])).toEqual([]);
  });
});

describe("putWhileActive", () => {
  function fake(failOn?: string) {
    const writes: Array<{ id: string; while_active: unknown }> = [];
    const client = {
      from: (table: string) => ({
        update: (patch: { while_active: unknown }) => ({
          eq: (_column: string, id: string) => {
            if (table === "library_spells") writes.push({ id, while_active: patch.while_active });
            return Promise.resolve({ error: id === failOn ? new Error("refused") : null });
          },
        }),
      }),
    } as unknown as SupabaseClient;
    return { client, writes };
  }

  // Bug caught: a freshly seeded library keeping an empty `while_active` on Longstrider, because only the migration (which ran before the rows existed) wrote it.
  it("writes every seed onto its library row", async () => {
    const { client, writes } = fake();
    await putWhileActive(client);
    expect(writes.map((w) => w.id).sort()).toEqual(Object.keys(SPELL_WHILE_ACTIVE).sort());
    expect(writes.find((w) => w.id === "srd_srd_darkvision")?.while_active).toEqual(SPELL_WHILE_ACTIVE.srd_srd_darkvision);
  });

  // Bug caught: a refused write read as success, so the run reported a seeded library that had none of it.
  it("says so when a write is refused", async () => {
    await expect(putWhileActive(fake("srd_srd_fly").client)).rejects.toThrow("refused");
  });
});
