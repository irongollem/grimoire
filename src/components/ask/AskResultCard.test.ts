import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { AskItem } from "@/composables/ask/askItems";

import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";

const phone = ref(false);
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }), RouterLink: { props: ["to"], template: "<a><slot /></a>" } }));
vi.mock("@/composables/useBreakpoint", () => ({ useIsMobile: () => phone, useIsTouch: () => ref(false) }));

import AskResultCard from "./AskResultCard.vue";
import { useAskUiStore } from "@/stores/ui/ask";

// The card closes the Familiar's sheet on a phone, so it reads the Ask store.
beforeEach(() => {
  setActivePinia(createPinia());
  phone.value = false;
});

type ResultItem = Extract<AskItem, { kind: "result" }>;
const item = (over: Partial<ResultItem> = {}): ResultItem => ({
  kind: "result", id: 1, name: "Rime cub", noun: "monster", review: false, record: { type: "monster", id: "m1", name: "Rime cub" }, route: "/monsters/m1", parts: [{ label: "Monster", ok: true, credits: 5 }], ...over,
});
const mountIt = (over?: Partial<ResultItem>) => mount(AskResultCard, { props: { item: item(over) }, global: { stubs: { AiImageBadge: true, AppButton: true } } });

describe("AskResultCard: the bound note", () => {
  // Bug caught: a tie the card was asked to make never shown (the DM cannot tell the stat block reached the form), or
  // shown on every result that asked for nothing.
  it("says how tying the record went, and says nothing when nothing was asked", () => {
    expect(mountIt({ bound: { ok: true, text: "Bound to Young." } }).get("[data-testid=ask-result-bound]").text()).toBe("Bound to Young.");
    expect(mountIt().find("[data-testid=ask-result-bound]").exists()).toBe(false);
  });

  // Bug caught: a failed tie drawn with the success tick, so a monster left unbound reads as bound.
  it("marks a failed tie as not done", () => {
    const w = mountIt({ bound: { ok: false, text: "Rime cub was made, but could not be tied to Young." } });
    expect(w.get("[data-testid=ask-result-bound]").find('[aria-label="Not done"]').exists()).toBe(true);
    expect(w.get("[data-testid=ask-result-bound]").find('[aria-label="Done"]').exists()).toBe(false);
  });
});

// A button that answers a click, standing in for the RouterLink the real one renders.
const ClickStub = { emits: ["click"], template: '<button @click="$emit(\'click\', $event)"><slot /></button>' };

describe("AskResultCard: opening the result", () => {
  // Bug caught: on a phone the Familiar is a sheet over the page and stayed open, so "Open track" made on the
  // soundboard did nothing the DM could see, and any other result opened out of sight behind it.
  it("closes the phone's sheet, and leaves the docked panel open beside the page", async () => {
    const ask = useAskUiStore();
    for (const [isPhone, staysOpen] of [[true, false], [false, true]] as const) {
      phone.value = isPhone;
      ask.openPanel();
      const w = mount(AskResultCard, { props: { item: item() }, global: { stubs: { AiImageBadge: true, AppButton: ClickStub } } });
      await w.get("[data-testid=ask-result-open]").trigger("click");
      expect(ask.open).toBe(staysOpen);
      w.unmount();
    }
  });
});

describe("AskResultCard with AI off (#1449)", () => {
  const failed = (credits: number) => item({ parts: [{ label: "Portrait", ok: false, credits: 0, retry: { credits, run: vi.fn() } }] });
  const off = (credits: number) => mount(AskResultCard, { props: { item: failed(credits), aiOff: true }, global: { stubs: { AiImageBadge: true, RouterLink: { props: ["to"], template: "<a><slot /></a>" } } } });

  // Bug: a paid repaint offered with AI off, or the free save of a paid draft taken away with it.
  it("offers only the retry that costs nothing", () => {
    const paid = off(3);
    expect(paid.find('[data-testid="ask-retry"]').exists()).toBe(false);
    expect(paid.text()).toContain("Generative AI is off for this campaign.");
    expect(paid.text()).toContain("Leave it");
    expect(off(0).find('[data-testid="ask-retry"]').exists()).toBe(true);
  });
});

describe("AskResultCard: the heading", () => {
  // Bug caught: "Hoard put in Saltmere is ready", the record's name stretched into a sentence it does not fit.
  it("uses an adapter's heading as given, and says '{name} is ready' otherwise", () => {
    expect(mountIt({ heading: "Hoard put in Saltmere" }).get("h3").text()).toBe("Hoard put in Saltmere");
    expect(mountIt().get("h3").text()).toBe("Rime cub is ready");
  });
});
