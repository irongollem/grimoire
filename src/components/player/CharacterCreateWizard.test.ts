import { describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { defineComponent, reactive, ref } from "vue";
import { CHARACTER_FORM_KEY } from "@/composables/party/useCharacterCreationForm";
import CharacterCreateWizard from "./CharacterCreateWizard.vue";

vi.mock("@/composables/useUnsavedGuard", () => ({ useUnsavedGuard: () => undefined }));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));

// Stands in for the level-up wizard: what matters here is how creation hosts it.
const LevelUpWizardStub = defineComponent({
  name: "LevelUpWizard",
  props: { member: { type: Object, required: true }, creation: Boolean },
  emits: ["done"],
  template: '<button data-testid="levelup" @click="$emit(\'done\')">{{ member.name }}</button>',
});
const stubs = {
  LevelUpWizard: LevelUpWizardStub,
  CharacterCreateEditionStep: true, CharacterCreateBasicsStep: true, CharacterCreateAbilitiesStep: true,
  CharacterCreateBackgroundStep: true, CharacterCreateEquipmentStep: true, CharacterCreateDoneStep: true,
};

function harness(over: Record<string, unknown> = {}) {
  const form = {
    router: { push: vi.fn() },
    f: reactive({ name: "Ayla", subrace: "" }),
    wizardStep: ref(0),
    isDmCreate: ref(false), backRoute: "/play/character",
    backgroundAsiIncomplete: ref(false), chosenRuleset: ref("2024"), landingCampaign: ref(null),
    finished: ref(false), originFeatMessage: ref(null), originFeatPending: ref(false), blockedByOriginFeatChoices: ref(false),
    selectedSpecies: ref(null), saving: ref(false), savedMember: ref(null), firstOpenStep: ref(0),
    createCharacter: vi.fn(async () => true),
    classTaken: vi.fn(async () => undefined),
    ...over,
  };
  const wrapper = mount(CharacterCreateWizard, {
    global: { provide: { [CHARACTER_FORM_KEY as symbol]: form }, stubs },
  });
  return { form, wrapper };
}

const button = (wrapper: ReturnType<typeof harness>["wrapper"], label: string) =>
  wrapper.findAll("button").find((b) => b.text().includes(label));

describe("character creation spends level 1 through the level-up wizard", () => {
  it("saves the character classless when Background is left, before any class is asked", async () => {
    const { form, wrapper } = harness();
    form.wizardStep.value = 3; // Background
    await flushPromises();
    await button(wrapper, "Create character")!.trigger("click");
    await flushPromises();
    expect(form.createCharacter).toHaveBeenCalledOnce();
    expect(form.wizardStep.value).toBe(4);
  });

  it("does not save the character while its origin feat's choices are unanswered", async () => {
    const { form, wrapper } = harness({ blockedByOriginFeatChoices: ref(true) });
    form.wizardStep.value = 3;
    await flushPromises();
    expect(button(wrapper, "Create character")!.attributes("disabled")).toBeDefined();
    await button(wrapper, "Create character")!.trigger("click");
    expect(form.createCharacter).not.toHaveBeenCalled();
  });

  it("stays on Background when the character could not be saved, so nothing is asked of a character that is not there", async () => {
    const { form, wrapper } = harness({ createCharacter: vi.fn(async () => false) });
    form.wizardStep.value = 3;
    await flushPromises();
    await button(wrapper, "Create character")!.trigger("click");
    await flushPromises();
    expect(form.wizardStep.value).toBe(3);
  });

  it("hosts the level-up wizard for the saved character on the Class step, and goes on to Equipment once the class is taken", async () => {
    const savedMember = ref({ id: "pm1", name: "Ayla" });
    const { form, wrapper } = harness({ savedMember, firstOpenStep: ref(4) });
    form.wizardStep.value = 4; // Class
    await flushPromises();
    const levelUp = wrapper.findComponent(LevelUpWizardStub);
    expect(levelUp.props("member")).toEqual({ id: "pm1", name: "Ayla" });
    expect(levelUp.props("creation")).toBe(true);
    await levelUp.trigger("click"); // emits done
    await flushPromises();
    expect(form.classTaken).toHaveBeenCalledOnce();
    expect(form.wizardStep.value).toBe(5);
  });

  it("does not offer the saved character's earlier steps again, nor a way back to a class already taken", async () => {
    const { form, wrapper } = harness({ savedMember: ref({ id: "pm1", name: "Ayla" }), firstOpenStep: ref(5) });
    form.wizardStep.value = 5; // Equipment, class taken
    await flushPromises();
    expect(button(wrapper, "← Back")).toBeUndefined();
    const earlier = ["Edition", "Basics", "Abilities", "Background", "Class"].map((label) => button(wrapper, label)!);
    expect(earlier.every((b) => b.attributes("disabled") !== undefined)).toBe(true);
  });

  // Catches the nameless creation: Skip on Basics passed the name, Background then had no check, and Create did nothing.
  it("does not let Basics be skipped without a name", async () => {
    const { form, wrapper } = harness({ f: reactive({ name: " ", subrace: "" }) });
    form.wizardStep.value = 1; // Basics
    await flushPromises();
    expect(button(wrapper, "Skip")!.attributes("disabled")).toBeDefined();
    expect(button(wrapper, "Next")!.attributes("disabled")).toBeDefined();
  });

  it("blocks creating without a name, and says why", async () => {
    const { form, wrapper } = harness({ f: reactive({ name: "", subrace: "" }) });
    form.wizardStep.value = 3; // Background
    await flushPromises();
    expect(button(wrapper, "Create character")!.attributes("disabled")).toBeDefined();
    expect(wrapper.text()).toContain("Give your character a name");
    await button(wrapper, "Create character")!.trigger("click");
    expect(form.createCharacter).not.toHaveBeenCalled();
  });
});
