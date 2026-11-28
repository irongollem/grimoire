import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { useMonsterGeneration } from "./useMonsterGeneration";
import type { SpellIndexEntry } from "@/types/spell.types";

const mocks = vi.hoisted(() => ({ text: vi.fn() }));
const index = vi.hoisted(() => ({ data: { value: undefined as unknown }, isLoading: { value: false } }));

vi.mock("./entityTextGeneration", () => ({ generateEntityText: mocks.text }));
vi.mock("@/composables/rules/useRuleset", () => ({ useTableRuleset: () => ({ ruleset: { value: "2024" } }) }));
vi.mock("@/composables/spells/useSpellIndex", () => ({ useSpellIndex: () => index }));
vi.mock("./useImageGeneration", () => ({
  captureFailureMessage: () => "capture failed",
  captureImageGenerationContext: async () => ({ campaignId: "c1" }),
  generateImage: vi.fn(),
}));

function spell(id: string, name: string): SpellIndexEntry {
  return { id, name, level: 1, school: "evocation", concentration: false, source: null, classes: [], is_shared: true, campaign_id: null };
}

const generated = () => ({
  name: "Archmage", monster_type: "humanoid", size: "Medium", alignment: "any", habitat: null, tags: [],
  description: "", notes: "", image_prompt: "",
  stat_block: {
    challenge_rating: "12",
    special_abilities: [{ name: "Spellcasting", description: "Requires no material components." }],
    actions: [{ name: "Dagger", description: "Melee Attack." }],
    spellcasting: {
      ability: "INT", save_dc: 17,
      entries: [{ frequency: "3/day each", spells: ["Fireball", "Invented Spell"] }],
    },
  },
});

describe("useMonsterGeneration spellcasting (#1285)", () => {
  beforeEach(() => {
    mocks.text.mockReset();
    mocks.text.mockResolvedValue(generated());
    index.data = ref<unknown>([spell("lib-fb", "Fireball")]) as never;
    index.isLoading = ref(false) as never;
  });

  // Bug caught: spells staying as names (or prose) so the Spellcasting section stayed empty.
  it("returns the stored shape with resolved ids and nothing spell-shaped in actions", async () => {
    const r = await useMonsterGeneration().generate("an archmage", { generateImage: false });
    expect(r?.stat_block.spellcasting).toEqual({
      ability: "INT", save_dc: 17, entries: [{ frequency: "3/day each", spell_ids: ["lib-fb"] }],
    });
    expect(r?.stat_block.actions).toEqual([{ name: "Dagger", description: "Melee Attack." }]);
    expect(JSON.stringify(r?.stat_block.spellcasting)).not.toContain("spells\"");
  });

  // Bug caught: names that match nothing disappearing without the DM being told.
  it("adds a 'Spells not in your library' ability for names it could not match", async () => {
    const r = await useMonsterGeneration().generate("an archmage", { generateImage: false });
    expect(r?.stat_block.special_abilities).toEqual([
      { name: "Spellcasting", description: "Requires no material components." },
      {
        name: "Spells not in your library",
        description: "3/day each: Invented Spell. Add them in Spellcasting once they are in your library.",
      },
    ]);
  });

  // Bug caught: a failed index load failing the whole paid generation.
  it("still succeeds when the index failed to load, reporting every name as unmatched", async () => {
    index.data = ref(undefined) as never;
    const r = await useMonsterGeneration().generate("an archmage", { generateImage: false });
    expect(r).not.toBeNull();
    expect(r?.stat_block.spellcasting).toBeUndefined();
    expect(r?.stat_block.special_abilities?.at(-1)?.description).toContain("Fireball, Invented Spell");
  });

  // Bug caught: resolving against the empty list of a still-loading index, so every spell came back unmatched.
  it("waits for a loading index before resolving", async () => {
    const loading = ref(true);
    const data = ref<SpellIndexEntry[] | undefined>(undefined);
    index.isLoading = loading as never;
    index.data = data as never;
    const pending = useMonsterGeneration().generate("an archmage", { generateImage: false });
    await new Promise((r) => setTimeout(r, 20));
    data.value = [spell("lib-fb", "Fireball")];
    loading.value = false;
    const r = await pending;
    expect(r?.stat_block.spellcasting?.entries[0].spell_ids).toEqual(["lib-fb"]);
  });

  it("leaves a non-caster alone", async () => {
    const plain = generated();
    delete (plain.stat_block as { spellcasting?: unknown }).spellcasting;
    mocks.text.mockResolvedValue(plain);
    const r = await useMonsterGeneration().generate("a rat", { generateImage: false });
    expect(r?.stat_block).not.toHaveProperty("spellcasting");
    expect(r?.stat_block.special_abilities).toHaveLength(1);
  });
});
