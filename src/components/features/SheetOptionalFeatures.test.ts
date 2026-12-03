// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";
import SheetOptionalFeatures from "./SheetOptionalFeatures.vue";

const mutate = vi.fn().mockResolvedValue(undefined);
const fresh = vi.fn();
const eq = vi.fn();
const ruleOn = ref(true);

vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: mutate, isPending: ref(false) }) }));
vi.mock("@/lib/supabase", () => ({
  supabase: { from: () => ({ select: () => ({ eq: (...a: unknown[]) => { eq(...a); return { single: () => fresh() }; } }) }) },
}));
vi.mock("@/composables/party/useCharacterClasses", () => ({ useCharacterClasses: () => ({ data: ref([]) }) }));
vi.mock("@/composables/rules/useClassDefinitionsByIds", () => ({
  useClassDefinitionsByIds: () => ({
    definitions: ref({ system: [{ class_name: "Ranger", ruleset: "2014", features: { "3": ["prim"] } }], custom: [], subclasses: [] }),
  }),
}));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => ruleOn }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
// The table's enabled books: none, so only the table's own alternative (with an owner) is offered.
vi.mock("@/composables/library/useEnabledSources", () => ({ useLibrarySourceSlugs: () => ({ slugs: ref([]) }) }));
vi.mock("@/composables/rules/useFeatures", () => ({
  useAllFeatures: () => ({
    data: ref([
      { id: "prim", name: "Primeval Awareness", kind: "feature", mechanics: {}, ruleset: "2014", conceptual_key: "primeval_awareness" },
      { id: "natural", name: "Primal Awareness", kind: "feature", user_id: "dm", source_document_key: null, mechanics: { replaces: "primeval_awareness", replaces_class: "Ranger" } },
    ]),
  }),
}));

const prim = {
  feature: { id: "prim", name: "Primeval Awareness", conceptual_key: "primeval_awareness" },
  mechanics: {},
  grant: { kind: "class", className: "Ranger", subclassName: null, classLevel: 5, levelsGained: [3] },
  scalingValue: null,
} as unknown as GrantedFeature;

const member = (extra: Partial<PartyMember> = {}) =>
  ({ id: "m1", ruleset: "2014", class_choices: { feats: ["f"], feature_swaps: { other: "o" } }, ...extra }) as unknown as PartyMember;

const mountBlock = (m: PartyMember, canWrite = true) => mount(SheetOptionalFeatures, { props: { member: m, granted: [prim], canWrite } });

beforeEach(() => {
  mutate.mockClear();
  eq.mockClear();
  fresh.mockReset();
  fresh.mockResolvedValue({ data: { class_choices: { feats: ["f"], feature_swaps: { other: "o" } } }, error: null });
  ruleOn.value = true;
});

const buttonLabelled = (w: ReturnType<typeof mountBlock>, label: string) => {
  const b = w.findAll("button").find((x) => x.text() === label);
  if (!b) throw new Error(`no button "${label}"`);
  return b;
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("SheetOptionalFeatures", () => {
  it("taking a swap writes feature_swaps[class:key] and leaves the other class_choices keys", async () => {
    const w = mountBlock(member());
    await w.find("button").trigger("click");
    await settle();
    expect(mutate.mock.calls[0][0]).toEqual({
      id: "m1",
      update: { class_choices: { feats: ["f"], feature_swaps: { other: "o", "Ranger:primeval_awareness": "natural" } } },
    });
  });

  // Bug: the whole cached class_choices was written back, wiping a fighting style picked meanwhile.
  it("merges into the class_choices read fresh from the database, not the cached member", async () => {
    fresh.mockResolvedValue({ data: { class_choices: { feats: ["f"], fighting_style: "dueling", feature_swaps: {} } }, error: null });
    const w = mountBlock(member());
    await w.find("button").trigger("click");
    await settle();
    expect(eq).toHaveBeenCalledWith("id", "m1");
    expect(mutate.mock.calls[0][0].update.class_choices).toEqual({
      feats: ["f"],
      fighting_style: "dueling",
      feature_swaps: { "Ranger:primeval_awareness": "natural" },
    });
  });

  it("writes nothing when the fresh read fails", async () => {
    fresh.mockResolvedValue({ data: null, error: new Error("boom") });
    const w = mountBlock(member());
    await w.find("button").trigger("click");
    await settle();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("going back removes only that key", async () => {
    const taken = { feats: ["f"], feature_swaps: { other: "o", "Ranger:primeval_awareness": "natural" } };
    fresh.mockResolvedValue({ data: { class_choices: taken }, error: null });
    const w = mountBlock(member({ class_choices: taken }));
    expect(w.text()).toContain("Back to Primeval Awareness");
    await buttonLabelled(w, "Back to Primeval Awareness").trigger("click");
    await settle();
    expect(mutate.mock.calls[0][0].update).toEqual({ class_choices: { feats: ["f"], feature_swaps: { other: "o" } } });
  });

  // Bug: a swap whose rows could not be read vanished, leaving no way back.
  it("still offers to undo a swap whose features cannot be read", async () => {
    const taken = { feature_swaps: { "Ranger:gone": "missing" } };
    fresh.mockResolvedValue({ data: { class_choices: taken }, error: null });
    const w = mountBlock(member({ class_choices: taken }));
    expect(w.text()).toContain("Back to the original feature");
    await buttonLabelled(w, "Back to the original feature").trigger("click");
    await settle();
    expect(mutate.mock.calls[0][0].update).toEqual({ class_choices: { feature_swaps: {} } });
  });

  it("shows nothing for a 2024 character, with the rule off, or to someone who may not edit", () => {
    expect(mountBlock(member({ ruleset: "2024" })).find("section").exists()).toBe(false);
    ruleOn.value = false;
    expect(mountBlock(member()).find("section").exists()).toBe(false);
    ruleOn.value = true;
    expect(mountBlock(member(), false).find("section").exists()).toBe(false);
  });
});
