import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import AppModal from "./AppModal.vue";

vi.mock("@/composables/useKeyboardSheet", async () => {
  const { ref } = await import("vue");
  return { useKeyboardSheet: () => ({ open: ref(true), insets: ref({ top: 40, bottom: 300 }) }) };
});

describe("AppModal sheet over a phone keyboard", () => {
  // Lifting the whole container left an undimmed, clickable strip of the page above the backdrop.
  it("lifts the panel with padding and keeps the backdrop on the whole screen", () => {
    mount(AppModal, { props: { open: true, align: "sheet" }, attachTo: document.body, global: { stubs: { transition: false } } });
    const container = document.body.querySelector<HTMLElement>("[data-modal-backdrop]")!.parentElement!;
    expect(container.style.paddingBottom).toBe("300px");
    expect(container.style.top).toBe("");
    expect(container.style.bottom).toBe("");
  });
});
