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
const push = vi.hoisted(() => vi.fn());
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

  it("holds the one level unspent with 8 hit points and writes no class row and no level record", async () => {
    const form = await createdForm();
    expect(await form.createCharacter()).toBe(true);
    const [row] = fake.rows("party_members");
    expect(row).toMatchObject({ name: "Ayla", ruleset: "2024", unspent_levels: 1, max_hp: 8, current_hp: 8 });
    expect(row).not.toHaveProperty("level_choices");
    expect(row?.saving_throw_proficiencies ?? []).toEqual([]);
    expect(fake.rows("character_classes")).toEqual([]);
  });

  it("leaves the saved character in place when the player goes no further", async () => {
    const form = await createdForm();
    await form.createCharacter();
    // Nothing later in creation is needed for the character to be valid: it is still there, classless, unattached.
    expect(fake.rows("party_members")).toHaveLength(1);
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

  it("saves nothing for a character with no name", async () => {
    const form = await createdForm();
    form.f.name = " ";
    expect(await form.createCharacter()).toBe(false);
    expect(fake.rows("party_members")).toEqual([]);
  });
});
