import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({
  supabase: fake.client,
  getCurrentUser: () => ({ id: "user-1" }),
}));
vi.mock("@/lib/observability/sentry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/observability/sentry")>()),
  reportHandledError: vi.fn(),
}));
// The fake does not mint ids, and the save reads its own row back by id.
vi.mock("@/composables/party/useParty", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/party/useParty")>()),
  useCreatePartyMember: () => ({
    mutateAsync: async (member: Record<string, unknown>) => {
      written.push(member);
      const row = { ...member, id: "pm-1", user_id: "user-1" };
      // The grant of the first level arrives when the save commits: the row the insert returns does not show it, a read after does.
      fake.seed("party_members", [{ ...row, level: 1, unspent_levels: 1 }]);
      return { ...row, level: 0, unspent_levels: 0 };
    },
  }),
}));
const written = vi.hoisted(() => [] as Record<string, unknown>[]);
const push = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock("@/composables/useToast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/useToast")>()),
  useToast: () => ({ error: toastError, info: vi.fn(), success: vi.fn(), fromError: (_e: unknown, m: string) => m }),
}));
vi.mock("vue-router", () => ({
  useRouter: () => ({ push, options: { history: { state: {} } } }),
  useRoute: () => ({ name: "play-character-new", query: {} }),
}));

import { useCharacterCreationForm, type CharacterCreationForm } from "./useCharacterCreationForm";
import { useAuthStore } from "@/stores/auth";

function mountForm() {
  let form!: CharacterCreationForm;
  mount(defineComponent({ setup() { form = useCharacterCreationForm(); return () => null; } }), {
    global: { plugins: [createPinia(), [VueQueryPlugin, { queryClient: new QueryClient() }]] },
  });
  return form;
}

describe("creating a character saves it classless, then lets the level-up give it a class", () => {
  beforeEach(() => {
    fake.reset();
    written.length = 0;
    setActivePinia(createPinia());
  });

  async function createdForm() {
    const form = mountForm();
    (useAuthStore() as unknown as { user: { id: string } }).user = { id: "user-1" };
    form.chooseRuleset("2024");
    form.f.name = "Ayla";
    await flushPromises();
    return form;
  }

  it("writes 8 hit points, no level, no class row and no level record: the database grants the first level", async () => {
    const form = await createdForm();
    expect(await form.createCharacter()).toBe(true);
    const [row] = written;
    expect(row).toMatchObject({ name: "Ayla", ruleset: "2024", max_hp: 8, current_hp: 8 });
    expect(row).not.toHaveProperty("level_choices");
    // Catches a save that still writes the counter: the column is gone, so the whole insert is refused.
    expect(row).not.toHaveProperty("unspent_levels");
    expect(row?.saving_throw_proficiencies ?? []).toEqual([]);
    expect(fake.rows("character_classes")).toEqual([]);
  });

  it("leaves the saved character in place when the player goes no further", async () => {
    const form = await createdForm();
    await form.createCharacter();
    // Nothing later in creation is needed for the character to be valid: it is still there, classless, unattached.
    expect(fake.rows("party_members")).toHaveLength(1);
    // Catches keeping the row the insert returned: it was read before the commit granted the level, so the class step found nothing to spend.
    expect(form.savedMember.value).toMatchObject({ name: "Ayla", unspent_levels: 1 });
    expect(form.firstOpenStep.value).toBe(4);
    expect(push).not.toHaveBeenCalled();
  });

  it("saves once: a second press does not make a second character", async () => {
    const form = await createdForm();
    await form.createCharacter();
    expect(await form.createCharacter()).toBe(true);
    expect(fake.rows("party_members")).toHaveLength(1);
  });

  it("saves nothing for a character with no name, and says why instead of failing silently", async () => {
    const form = await createdForm();
    form.f.name = " ";
    expect(await form.createCharacter()).toBe(false);
    expect(fake.rows("party_members")).toEqual([]);
    // Catches the silent refusal: the Create button did nothing and the player was left with no message.
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("name"));
  });

  it("saves the final scores once and leaves the form's typed scores alone, so species bonuses are not counted twice", async () => {
    const form = await createdForm();
    form.f.str = 15;
    form.asiMode.value = "custom";
    form.customAsi.str = 2;
    await flushPromises();
    expect(await form.createCharacter()).toBe(true);
    // Catches `Object.assign(f, start)`: the form then held 17, and everything re-deriving the bonus from it showed 19.
    expect(fake.rows("party_members")[0]).toMatchObject({ str: 17 });
    expect(form.savedMember.value).toMatchObject({ str: 17 });
    expect(form.f.str).toBe(15);
    expect(form.finalScores.value.str).toBe(17);
  });

  it("saves the background's equipment with the character, before any class is taken", async () => {
    fake.seed("backgrounds", [{
      id: "00000000-0000-4000-8000-000000000002", name: "Sailor", ruleset: "2024", user_id: "user-1",
      equipment: "a rope, a lucky charm", equipment_grants: { a: { items: [{ library_item_id: "rope", quantity: 1 }], coins: [] }, b: null }, skill_proficiencies: [], tool_proficiencies: [], languages: [],
    }]);
    const form = await createdForm();
    form.onBackgroundSelect("00000000-0000-4000-8000-000000000002");
    await flushPromises();
    await form.createCharacter();
    // Catches the grant living only in finish(): a player who left mid-class-step kept a character with no equipment.
    expect(fake.rows("party_members")[0]?.class_choices).toMatchObject({
      starting_grants: { class_name: null, background_items: [{ library_item_id: "rope", quantity: 1 }] },
    });
  });

  it("puts the chosen loadout's coins in the purse, and none when the player declines the background's equipment", async () => {
    fake.seed("backgrounds", [{
      id: "00000000-0000-4000-8000-000000000003", name: "Sailor", ruleset: "2024", user_id: "user-1",
      equipment_grants: { a: { items: [], coins: ["20 GP"] }, b: { items: [], coins: ["50 GP"] } },
      skill_proficiencies: [], tool_proficiencies: [], languages: [],
    }]);
    const form = await createdForm();
    form.onBackgroundSelect("00000000-0000-4000-8000-000000000003");
    form.backgroundEquipmentChoice.value = "b";
    await flushPromises();
    await form.createCharacter();
    // Catches the gold loadout granting nothing: its 50 GP was dropped as "not gear" and credited nowhere.
    expect(fake.rows("party_members")[0]?.coins).toEqual({ gp: 50 });

    fake.reset();
    setActivePinia(createPinia());
    fake.seed("backgrounds", [{
      id: "00000000-0000-4000-8000-000000000003", name: "Sailor", ruleset: "2024", user_id: "user-1",
      equipment_grants: { a: { items: [], coins: ["20 GP"] }, b: { items: [], coins: ["50 GP"] } },
      skill_proficiencies: [], tool_proficiencies: [], languages: [],
    }]);
    const declined = await createdForm();
    declined.onBackgroundSelect("00000000-0000-4000-8000-000000000003");
    declined.importBackgroundEquipment.value = false;
    await flushPromises();
    await declined.createCharacter();
    expect(fake.rows("party_members")[0]?.coins).toEqual({});
  });
});

describe("a 2024 background's origin feat comes with the character, not with a level", () => {
  beforeEach(() => {
    fake.reset();
    setActivePinia(createPinia());
  });

  const skilled = {
    id: "feat-skilled", name: "Skilled", conceptual_key: "skilled", kind: "feat", feat_category: "origin", ruleset: "2024",
    mechanics: {
      choices: [{ key: "skilled_skills", label: "Skilled", pick: { kind: "skill", from: [] }, count: { kind: "per_grant", amount: 1 }, replace_on_level_up: false }],
    },
  };

  async function formWithBackground() {
    fake.seed("class_features", [skilled]);
    fake.seed("backgrounds", [{
      id: "00000000-0000-4000-8000-000000000001", name: "Sage", ruleset: "2024", user_id: "user-1",
      origin_feat: { feature_id: "feat-skilled", variant: null }, features: {},
      skill_proficiencies: [], tool_proficiencies: [], languages: [],
    }]);
    const form = mountForm();
    (useAuthStore() as unknown as { user: { id: string } }).user = { id: "user-1" };
    form.chooseRuleset("2024");
    form.f.name = "Ayla";
    await flushPromises();
    form.onBackgroundSelect("00000000-0000-4000-8000-000000000001");
    await flushPromises();
    return form;
  }

  it("asks the feat's choices before the save and refuses to go on until they are answered", async () => {
    const form = await formWithBackground();
    expect(form.originFeatChoices.due.value.map((d) => d.choice.key)).toEqual(["skilled_skills"]);
    expect(form.blockedByOriginFeatChoices.value).toBe(true);
    expect(await form.createCharacter()).toBe(false);
    expect(fake.rows("party_members")).toEqual([]);
  });

  it("saves the feat and its picked skill with the classless character, and writes nothing to level_choices", async () => {
    const form = await formWithBackground();
    form.originFeatChoices.values.value = {
      "feat-skilled:skilled_skills": { picks: ["arcana"], replace: null, asi: null, ability: { primary: null, secondary: null } },
    };
    // The choices card reports complete once every pick is made.
    form.originFeatChoices.complete.value = true;
    await flushPromises();
    expect(await form.createCharacter()).toBe(true);
    const [row] = fake.rows("party_members");
    expect(row?.class_choices).toMatchObject({ origin_feat_id: "feat-skilled", feats: ["feat-skilled"], skilled_skills: ["arcana"] });
    expect(row?.skill_proficiencies).toMatchObject({ arcana: "proficient" });
    expect(row).not.toHaveProperty("level_choices");
  });

  // Bug caught: finding the feat by its name's slug. A homebrew origin feat with an unusual name and key is granted by id.
  it("grants a feat whose name matches nothing the book calls it, by the id the background holds", async () => {
    fake.seed("class_features", [
      skilled,
      {
        id: "feat-odd", name: "Hedge-Witch's Primer", conceptual_key: "hedge_witch_s_primer", kind: "feat", feat_category: "origin",
        ruleset: "2024", user_id: "user-1", mechanics: {},
      },
    ]);
    fake.seed("backgrounds", [{
      id: "00000000-0000-4000-8000-000000000003", name: "Hedge Witch", ruleset: "2024", user_id: "user-1",
      origin_feat: { feature_id: "feat-odd", variant: null }, features: {},
      skill_proficiencies: [], tool_proficiencies: [], languages: [],
    }]);
    const form = mountForm();
    (useAuthStore() as unknown as { user: { id: string } }).user = { id: "user-1" };
    form.chooseRuleset("2024");
    form.f.name = "Mora";
    await flushPromises();
    form.onBackgroundSelect("00000000-0000-4000-8000-000000000003");
    await flushPromises();
    expect(form.f.class_choices).toMatchObject({ origin_feat_id: "feat-odd", feats: ["feat-odd"] });
  });

  it("refuses to go on when the id names a feat this table cannot read", async () => {
    fake.seed("backgrounds", [{
      id: "00000000-0000-4000-8000-000000000004", name: "Lost", ruleset: "2024", user_id: "user-1",
      origin_feat: { feature_id: "feat-gone", variant: null }, features: {},
      skill_proficiencies: [], tool_proficiencies: [], languages: [],
    }]);
    const form = mountForm();
    (useAuthStore() as unknown as { user: { id: string } }).user = { id: "user-1" };
    form.chooseRuleset("2024");
    form.f.name = "Ayla";
    await flushPromises();
    form.onBackgroundSelect("00000000-0000-4000-8000-000000000004");
    await flushPromises();
    expect(form.originFeatMessage.value).toBe("This background's origin feat is not in this table's books.");
  });

  // Bug caught: the importer and the migration store "no feat found" as origin_feat null + origin_feat_unresolved, which
  // blocked nothing, so the character was made without its origin feat.
  it("refuses to go on when the background's grant was cleared, and names the feat", async () => {
    fake.seed("backgrounds", [{
      id: "00000000-0000-4000-8000-000000000005", name: "Cleared", ruleset: "2024", user_id: "user-1",
      origin_feat: null, origin_feat_unresolved: "Skilled", features: {},
      skill_proficiencies: [], tool_proficiencies: [], languages: [],
    }]);
    const form = mountForm();
    (useAuthStore() as unknown as { user: { id: string } }).user = { id: "user-1" };
    form.chooseRuleset("2024");
    form.f.name = "Ayla";
    await flushPromises();
    form.onBackgroundSelect("00000000-0000-4000-8000-000000000005");
    await flushPromises();
    expect(form.originFeatMessage.value).toContain("Skilled");
  });
});
