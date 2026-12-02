// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { computed, ref } from "vue";

const h = vi.hoisted(() => ({
  presented: null as unknown,
  hidden: null as unknown,
  holders: null as unknown,
  lacking: null as unknown,
  present: vi.fn(),
  stop: vi.fn(),
  revealTo: vi.fn(),
}));
vi.mock("@/composables/campaign/usePresentation", () => ({
  useIsPresented: () => computed(() => (h.presented as { value: boolean }).value),
  usePresent: () => ({ present: h.present, isPending: ref(false) }),
  useStopPresenting: () => ({ stop: h.stop, isPending: ref(false) }),
}));
vi.mock("@/composables/campaign/usePresentable", () => ({
  usePresentable: () => ({
    name: ref("Mira"),
    hidden: computed(() => (h.hidden as { value: boolean }).value),
    holders: computed(() => (h.holders as { value: unknown[] }).value),
    lacking: computed(() => (h.lacking as { value: unknown[] }).value),
    revealTo: h.revealTo,
  }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: (e: Error) => e.message }) }));

import PresentControl from "./PresentControl.vue";

const stubs = { AppButton: { props: ["label", "disabled", "tooltip"], template: "<button :disabled='disabled' :title='tooltip'>{{ label }}</button>" } };
const member = (id: string, name: string) => ({ id, name });

function setup(over: { presented?: boolean; hidden?: boolean; lacking?: ReturnType<typeof member>[] } = {}) {
  h.presented = ref(over.presented ?? false);
  h.hidden = ref(over.hidden ?? false);
  h.holders = ref([member("n", "Nessa"), member("o", "Orin")]);
  h.lacking = ref(over.lacking ?? []);
  return mount(PresentControl, { props: { kind: "npc", id: "mira" }, global: { stubs } });
}

beforeEach(() => vi.clearAllMocks());

describe("PresentControl", () => {
  it("presents this thing", async () => {
    await setup().get("[data-present-start]").trigger("click");
    expect(h.present).toHaveBeenCalledWith({ kind: "npc", id: "mira" });
  });

  // Bug: presenting something nobody has put an empty card on every phone, or leaked a person nobody had met.
  it("cannot present what nobody has, and says why", async () => {
    const w = setup({ hidden: true });
    const button = w.get("[data-present-start]");
    expect(button.attributes("disabled")).toBeDefined();
    expect(button.attributes("title")).toBe("Players only see what they already have. Reveal it to someone first.");
    await button.trigger("click");
    expect(h.present).not.toHaveBeenCalled();
  });

  it("while presented, stops, and names who sees it and who has not met them", async () => {
    const w = setup({ presented: true, lacking: [member("b", "Brakka")] });
    expect(w.find("[data-present-start]").exists()).toBe(false);
    expect(w.get("[data-present-audience]").text()).toBe("Nessa and Orin. Brakka has not met Mira.");
    await w.get("[data-present-stop]").trigger("click");
    expect(h.stop).toHaveBeenCalled();
  });

  it("offers Reveal to the character who is missing it, through the reveal write", async () => {
    const w = setup({ presented: true, lacking: [member("b", "Brakka")] });
    const reveal = w.get("[data-present-reveal]");
    expect(reveal.text()).toBe("Reveal to Brakka");
    await reveal.trigger("click");
    expect(h.revealTo).toHaveBeenCalledWith("b");
  });

  it("offers no reveal when the whole party has it", () => {
    expect(setup({ presented: true }).find("[data-present-reveal]").exists()).toBe(false);
  });
});
