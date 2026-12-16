// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAskUiStore } from "@/stores/ui/ask";

const h = vi.hoisted(() => ({ mobile: false }));
vi.mock("@/composables/useBreakpoint", async (original) => ({ ...(await original<object>()), useIsMobile: () => ({ get value() { return h.mobile; } }) }));
import AskAdvisorShell from "./AskAdvisorShell.vue";

const base = { advisor: "treasure-budget" as const, title: "T", headline: "H", working: ["w"] };

beforeEach(() => {
  setActivePinia(createPinia());
  h.mobile = false;
});

describe("AskAdvisorShell Apply feedback", () => {
  // Bug caught: Apply writing the form and showing nothing (the old panel's highlight ring had no replacement).
  it("says it applied, and stops saying it once the answer changes", async () => {
    const w = mount(AskAdvisorShell, { props: { ...base, applyLabel: "Apply" } });
    expect(w.find('[data-testid="ask-advisor-applied"]').exists()).toBe(false);
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(w.get('[data-testid="ask-advisor-applied"]').text()).toContain("Applied to the form");
    await w.setProps({ headline: "Other" });
    expect(w.find('[data-testid="ask-advisor-applied"]').exists()).toBe(false);
  });

  // Bug caught: on a phone the Familiar sheet stays over the form, so the DM sees nothing happen.
  it("closes the Familiar on a phone, and only there", async () => {
    const ui = useAskUiStore();
    ui.open = true;
    const w = mount(AskAdvisorShell, { props: { ...base, applyLabel: "Apply" } });
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(ui.open).toBe(true);
    h.mobile = true;
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(ui.open).toBe(false);
  });
});

describe("AskAdvisorShell foot", () => {
  // Bug caught: a card with only a foot slot (Roll a hoard, no Apply label) drawing no foot at all.
  it("draws a foot slot even with no apply label", () => {
    const w = mount(AskAdvisorShell, { props: { ...base, applyLabel: null }, slots: { foot: '<button data-testid="mine">Roll</button>' } });
    expect(w.find('[data-testid="mine"]').exists()).toBe(true);
  });

  // Bug caught: Apply drawn with no form open (an empty button in the foot).
  it("draws no foot with no apply label and no foot slot", () => {
    expect(mount(AskAdvisorShell, { props: { ...base, applyLabel: null } }).find('[data-testid="ask-advisor-apply"]').exists()).toBe(false);
  });

  // Bug caught: Apply missing or silent when the card is bound to a form.
  it("draws Apply with a label and emits apply", async () => {
    const w = mount(AskAdvisorShell, { props: { ...base, applyLabel: "Apply" } });
    await w.get('[data-testid="ask-advisor-apply"]').trigger("click");
    expect(w.emitted("apply")).toHaveLength(1);
  });

  // Bug caught: the foot slot ignored, or drawn beside Apply instead of replacing it.
  it("a foot slot takes Apply's place", () => {
    const w = mount(AskAdvisorShell, { props: { ...base, applyLabel: "Apply" }, slots: { foot: '<button data-testid="mine">Roll</button>' } });
    expect(w.find('[data-testid="mine"]').exists()).toBe(true);
    expect(w.find('[data-testid="ask-advisor-apply"]').exists()).toBe(false);
  });
});
