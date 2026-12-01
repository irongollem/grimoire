import { mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import type { ArrivalCardItem } from "@/composables/player/useArrivalCards";

vi.mock("@/composables/useLowArt", async () => {
  const { ref } = await import("vue");
  return { useLowArt: () => ({ lowArt: ref(false) }) };
});

import ArrivalCards from "./ArrivalCards.vue";

const item = (over: Partial<ArrivalCardItem> = {}): ArrivalCardItem => ({
  key: "npc:n1:t",
  kind: "npc",
  entityId: "n1",
  eyebrow: "You met",
  name: "Mira Vance",
  line: "Ferrywoman at the Drowned Steps",
  imageUrl: null,
  focalPoint: null,
  linkLabel: "Read about Mira",
  to: "/play/party",
  ...over,
});

const mountCards = (items: ArrivalCardItem[]) =>
  mount(ArrivalCards, {
    props: { items },
    global: { stubs: { RouterLink: RouterLinkStub, Transition: false, AppButton: { props: ["label"], template: "<a v-bind='$attrs'>{{ label }}</a>" } } },
  });

describe("ArrivalCards", () => {
  // Bug caught: the card lost its words (frame Main: eyebrow, name, one line, link).
  it("shows the eyebrow, name, line and a read link for one arrival", () => {
    const text = mountCards([item()]).text();
    expect(text).toContain("You met");
    expect(text).toContain("Mira Vance");
    expect(text).toContain("Ferrywoman at the Drowned Steps");
    expect(text).toContain("Read about Mira");
  });

  // Bug caught: touching the card outside the link did nothing, so it sat there until the link was used.
  it("closes when touched anywhere but the link", async () => {
    const w = mountCards([item()]);
    await w.get("[data-testid=arrival-card]").trigger("click");
    expect(w.emitted("dismiss")).toHaveLength(1);
    expect(w.emitted("open")).toBeUndefined();
  });

  // Bug caught: reading it did not mark it read, or the click also fired the outer close with no read.
  it("marks the thing read and closes when the link is used", async () => {
    const w = mountCards([item()]);
    await w.get("[data-testid=arrival-link]").trigger("click");
    expect(w.emitted("open")?.[0]).toEqual([item()]);
    expect(w.emitted("dismiss")).toHaveLength(1);
  });

  // Bug caught: three arrivals stacked three cards; the maintainer's decision is one ("3 people, 1 place").
  it("collapses several into one card with a row each", () => {
    const w = mountCards([
      item({ key: "a" }),
      item({ key: "b", name: "Old Tam", entityId: "n2" }),
      item({ key: "c", name: "The Ferry Steps", kind: "location", entityId: "l1" }),
    ]);
    expect(w.findAll("[data-testid=arrival-card]")).toHaveLength(0);
    expect(w.text()).toContain("2 people, 1 place");
    expect(w.findAll("[data-testid=arrival-row]")).toHaveLength(3);
  });

  // Bug caught: closing the several card dismissed only the first thing, or went to a row.
  it("closes all of them at once and opens one row on its own", async () => {
    const w = mountCards([item({ key: "a" }), item({ key: "b", name: "Old Tam", entityId: "n2" })]);
    await w.findAll("[data-testid=arrival-row]")[1]!.trigger("click");
    expect(w.emitted("open")?.[0]?.[0]).toMatchObject({ entityId: "n2" });
    await w.get("[data-testid=arrival-close]").trigger("click");
    expect(w.emitted("dismiss")).toHaveLength(2);
  });
});
