import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], asked: [] as unknown[], updates: [] as { id: unknown; patch: unknown }[] }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({ in: async (_c: string, ids: unknown[]) => { db.asked.push(ids); return { data: db.rows, error: null }; } }),
      update: (patch: unknown) => ({ eq: async (_c: string, id: unknown) => { db.updates.push({ id, patch }); return { error: null }; } }),
    }),
  },
}));

import { settleTraitSpells } from "./restoreTraitSpells";

const made = (over = {}) => ({ id: "made", party_member_id: "pm", spell_id: "srd_light", source_type: "racial", uses_per_day: 1, uses_remaining: 1, granted_by_feature: "trait", ...over });
const inFile = (over = {}) => ({ id: "f", party_member_id: "pm", spell_id: "srd_light", source_type: "racial", uses_remaining: 0, granted_by_feature: "old-trait", ...over });

beforeEach(() => { db.rows = [made()]; db.asked = []; db.updates = []; });

describe("settleTraitSpells", () => {
  // Bug caught: the file's copy inserted beside the row the trait had already made, which the one-row-per-spell index refuses, failing the whole restore.
  it("does not insert what the database already gave, from a new file or an old one", async () => {
    expect(await settleTraitSpells([inFile()])).toEqual([]);
    expect(await settleTraitSpells([inFile({ granted_by_feature: undefined })])).toEqual([]);
  });

  // Bug caught: a restore gave a spent daily casting back.
  it("puts the uses that were left back on the row the database made", async () => {
    await settleTraitSpells([inFile()]);
    expect(db.updates).toEqual([{ id: "made", patch: { uses_remaining: 0 } }]);
  });

  // Bug caught: a file's number above what the trait now allows was written as it came.
  it("leaves the uses alone when the file holds more than the trait gives, or the spell is at will", async () => {
    await settleTraitSpells([inFile({ uses_remaining: 3 })]);
    db.rows = [made({ uses_per_day: null, uses_remaining: null })];
    await settleTraitSpells([inFile({ uses_remaining: 1 })]);
    expect(db.updates).toEqual([]);
  });

  // Bug caught: a spell whose trait was not in the file vanished from the character.
  it("keeps a spell whose trait did not come over as the character's own", async () => {
    db.rows = [];
    expect(await settleTraitSpells([inFile()])).toEqual([{ id: "f", party_member_id: "pm", spell_id: "srd_light", source_type: "racial", uses_remaining: 0 }]);
  });

  // Bug caught: a spell the character has from elsewhere too (a feat) was dropped with the trait's.
  it("keeps the same spell from another source, and a row nobody's trait made", async () => {
    db.rows = [made(), made({ id: "own", spell_id: "srd_fire", granted_by_feature: null })];
    const left = await settleTraitSpells([inFile({ source_type: "feat" }), inFile({ spell_id: "srd_fire", granted_by_feature: null })]);
    expect(left).toHaveLength(2);
  });

  it("asks nothing for a file without spells", async () => {
    expect(await settleTraitSpells([])).toEqual([]);
    expect(db.asked).toEqual([]);
  });
});
