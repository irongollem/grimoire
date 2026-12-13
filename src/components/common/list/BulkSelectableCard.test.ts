import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { computed } from "vue";
import { LEDGER_TEMPLATE_KEY } from "@/components/common/list/ledger";
import BulkSelectableCard from "./BulkSelectableCard.vue";

describe("BulkSelectableCard", () => {
  it("renders the slot untouched and adds no click interception when not selecting", async () => {
    const wrapper = mount(BulkSelectableCard, {
      props: { selected: false, selecting: false },
      slots: { default: '<button class="inner">Card</button>' },
    });

    // No wrapping element and no checkbox — the slot's own markup is the
    // component's whole rendered output.
    expect(wrapper.html()).toBe('<button class="inner">Card</button>');
    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false);

    const inner = wrapper.get(".inner").element;
    const spy = vi.fn();
    inner.addEventListener("click", spy);

    await wrapper.get(".inner").trigger("click");

    expect(spy).toHaveBeenCalledOnce();
    expect(wrapper.emitted("toggle")).toBeUndefined();
  });

  it("shows a checkbox and emits toggle instead of letting the click through when selecting", async () => {
    const wrapper = mount(BulkSelectableCard, {
      props: { selected: true, selecting: true },
      slots: { default: '<button class="inner">Card</button>' },
    });

    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(true);
    expect((wrapper.find('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true);

    const inner = wrapper.get(".inner").element;
    const spy = vi.fn();
    inner.addEventListener("click", spy);

    await wrapper.get(".inner").trigger("click");

    // Intercepted at the wrapper (capture phase) before it reaches the card's
    // own listener — the card's navigation/handler never sees the click.
    expect(spy).not.toHaveBeenCalled();
    expect(wrapper.emitted("toggle")).toHaveLength(1);
  });

  it("emits toggle when the checkbox itself is clicked, exactly once", async () => {
    const wrapper = mount(BulkSelectableCard, {
      props: { selected: false, selecting: true },
      slots: { default: '<button class="inner">Card</button>' },
    });

    await wrapper.get('input[type="checkbox"]').trigger("click");

    expect(wrapper.emitted("toggle")).toHaveLength(1);
  });

  it("does not let the click flip the native checkbox: the parent's selection is the only state", async () => {
    const wrapper = mount(BulkSelectableCard, {
      props: { selected: false, selecting: true },
      slots: { default: '<button class="inner">Card</button>' },
      attachTo: document.body,
    });
    const box = wrapper.get('input[type="checkbox"]').element as HTMLInputElement;
    await wrapper.get('input[type="checkbox"]').trigger("click");

    expect(box.checked).toBe(false);
    wrapper.unmount();
  });

  it("puts the chip in the corner the card leaves free", () => {
    const wrapper = mount(BulkSelectableCard, {
      props: { selected: false, selecting: true, corner: "bottom-right" },
      slots: { default: "<span>Card</span>" },
    });
    const chip = wrapper.get('input[type="checkbox"]').element.closest("div.absolute")!;
    expect(chip.classList.contains("bottom-2")).toBe(true);
    expect(chip.classList.contains("right-2")).toBe(true);
    expect(chip.classList.contains("top-2")).toBe(false);
  });

  // Bug: on a folded ledger line the chip lies over the text, because the row keeps no room for it.
  it("centres the chip and makes room for it inside a ledger, and only there", () => {
    const mountIn = (template: string | null) =>
      mount(BulkSelectableCard, {
        props: { selected: false, selecting: true, corner: "top-right" },
        slots: { default: "<span>Row</span>" },
        global: { provide: { [LEDGER_TEMPLATE_KEY as symbol]: computed(() => template) } },
      });

    const inLedger = mountIn("1fr 3rem");
    expect(inLedger.classes()).toContain("max-lg:[&>*:first-child]:pr-12");
    expect(inLedger.html()).toContain("-translate-y-1/2");

    const onCard = mountIn(null);
    expect(onCard.classes()).toEqual(["relative"]);
    expect(onCard.html()).not.toContain("-translate-y-1/2");
  });
});
