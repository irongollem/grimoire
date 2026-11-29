// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";
import SheetOptionalFeatures from "./SheetOptionalFeatures.vue";

const mutate = vi.fn();
const ruleOn = ref(true);

vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutate, isPending: ref(false) }) }));
vi.mock("@/composables/rules/useOptionalRules", () => ({ useIsRuleEnabled: () => ruleOn }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/composables/rules/useFeatures", () => ({
  useAllFeatures: () => ({
    data: ref([
      { id: "prim", name: "Primeval Awareness", kind: "feature", mechanics: {}, conceptual_key: "primeval_awareness" },
      { id: "natural", name: "Primal Awareness", kind: "feature", mechanics: { replaces: "primeval_awareness" } },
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
  ruleOn.value = true;
});

describe("SheetOptionalFeatures", () => {
  it("taking a swap writes feature_swaps[replacedKey] and leaves the other class_choices keys", async () => {
    const w = mountBlock(member());
    await w.find("button").trigger("click");
    expect(mutate.mock.calls[0][0]).toEqual({
      id: "m1",
      update: { class_choices: { feats: ["f"], feature_swaps: { other: "o", primeval_awareness: "natural" } } },
    });
  });

  it("going back removes only that key", async () => {
    const w = mountBlock(member({ class_choices: { feats: ["f"], feature_swaps: { other: "o", primeval_awareness: "natural" } } }));
    expect(w.text()).toContain("Back to Primeval Awareness");
    await w.find("button").trigger("click");
    expect(mutate.mock.calls[0][0].update).toEqual({ class_choices: { feats: ["f"], feature_swaps: { other: "o" } } });
  });

  it("shows nothing for a 2024 character, with the rule off, or to someone who may not edit", () => {
    expect(mountBlock(member({ ruleset: "2024" })).find("section").exists()).toBe(false);
    ruleOn.value = false;
    expect(mountBlock(member()).find("section").exists()).toBe(false);
    ruleOn.value = true;
    expect(mountBlock(member(), false).find("section").exists()).toBe(false);
  });
});
