import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const mocks = vi.hoisted(() => ({ correctRoll: vi.fn(), undoRollCorrection: vi.fn() }));
vi.mock("@/composables/campaign/useRollCorrection", async () => {
  const { ref } = await import("vue");
  return { useRollCorrection: () => ({ busy: ref(false), correctRoll: mocks.correctRoll, undoRollCorrection: mocks.undoRollCorrection }) };
});

import ChatRollCorrection from "./ChatRollCorrection.vue";
import ChatRollMessage from "./ChatRollMessage.vue";
import type { RollMetadata } from "@/types/chat.types";

const card = (over: Partial<RollMetadata> = {}): RollMetadata => ({
  label: "Athletics check", total: 12, modifier: 5, isCrit: false, isFumble: false,
  breakdown: [{ val: 14, dropped: false }, { val: 7, dropped: true }],
  thrown: { counts: { 20: 1 }, faces: { 20: [14, 7] }, modes: ["disadvantage"] },
  ...over,
});
const single = (over: Partial<RollMetadata> = {}) =>
  card({ thrown: { counts: { 20: 1 }, faces: { 20: [7] }, modes: [] }, ...over });

const mountIt = (roll: RollMetadata, extra: Record<string, unknown> = {}) =>
  mount(ChatRollCorrection, { props: { messageId: "m1", roll, ...extra }, attachTo: document.body });
async function openMenu(w: ReturnType<typeof mountIt>) {
  await w.get("button").trigger("click");
  await flushPromises();
}
const items = () => [...document.body.querySelectorAll("[role=menuitem]")].map((e) => e.textContent?.trim());

beforeEach(() => { document.body.innerHTML = ""; mocks.correctRoll.mockReset().mockResolvedValue(true); mocks.undoRollCorrection.mockReset(); });

describe("ChatRollCorrection", () => {
  it("shows nothing on a card without thrown faces", () => {
    expect(mountIt(card({ thrown: undefined })).text()).toBe("");
  });

  it("shows nothing on a damage card", () => {
    expect(mountIt(single({ isDamage: true })).text()).toBe("");
  });

  it("does not list an option that would not change the pool", async () => {
    const w = mountIt(card({ thrown: { counts: { 20: 1 }, faces: { 20: [14, 7] }, modes: ["advantage"] } }));
    await openMenu(w);
    expect(items()).not.toContain("Advantage applies too");
    expect(items()).toContain("Disadvantage applies too");
  });

  it("lists no option that needs a new die on a server-rolled one-die card", async () => {
    const w = mountIt(single(), { serverRolled: true });
    expect(w.text()).toBe("");
  });

  it("asks a manual card for the new face before correcting, then sends it", async () => {
    const w = mountIt(single({ manual: true }));
    await openMenu(w);
    const advantage = [...document.body.querySelectorAll("[role=menuitem]")].find((e) => e.textContent?.includes("Advantage"));
    (advantage as HTMLElement).click();
    await flushPromises();
    expect(mocks.correctRoll).not.toHaveBeenCalled();
    await w.get("input").setValue("14");
    const apply = w.findAll("button").find((b) => b.text() === "Apply")!;
    await apply.trigger("click");
    expect(mocks.correctRoll).toHaveBeenCalledWith({ id: "m1", metadata: expect.anything() }, "advantage", 14);
  });

  it("offers only Undo correction on a corrected card", async () => {
    const w = mountIt(card({ correction: { applies: "advantage", by: "u", at: "t", was: { label: "x", total: 12, breakdown: [], isCrit: false, isFumble: false } } }));
    expect(w.findAll("button").map((b) => b.text())).toEqual(["Undo correction"]);
    await w.get("button").trigger("click");
    expect(mocks.undoRollCorrection).toHaveBeenCalledWith("m1");
  });
});

describe("ChatRollMessage correction", () => {
  const corrected = card({
    total: 19,
    thrown: { counts: { 20: 1 }, faces: { 20: [14, 7] }, modes: ["advantage", "disadvantage"] },
    correction: { applies: "advantage", by: "u", at: "t", was: { label: "x", total: 12, breakdown: [], isCrit: false, isFumble: false } },
  });
  const base = { senderName: "Bram", timeLabel: "12:00", messageId: "m1" };

  // The card's correction parts load when first needed.
  const mountCard = async (props: Record<string, unknown>) => {
    const w = mount(ChatRollMessage, { props: { ...base, ...props } as never });
    await vi.dynamicImportSettled();
    await flushPromises();
    return w;
  };

  it("tells a player it was corrected, with the old total and the explanation", async () => {
    const w = await mountCard({ roll: corrected });
    expect(w.text()).toContain("Corrected by the DM");
    expect(w.get("[data-testid=roll-was-total]").text()).toBe("12");
    expect(w.get("[data-testid=roll-corrected-line]").text()).toMatch(/cancel.*Was 12\.$/);
    expect(w.text()).not.toContain("Undo correction");
    expect(w.text()).not.toContain("Correct this roll");
  });

  // Bug caught: the reason lines shown only for a card that stored some, so a corrected card without any lost the line naming the DM's correction.
  it("names the correction among the reasons on a card that stored none", async () => {
    const w = await mountCard({ roll: corrected });
    expect(w.get("[data-testid=roll-reasons]").text()).toContain("DM's correction");
  });

  it("gives the DM only Undo correction on it", async () => {
    const w = await mountCard({ roll: corrected, canCorrect: true });
    expect(w.text()).toContain("Undo correction");
    expect(w.text()).not.toContain("Correct this roll");
  });

  it("hides the control from a non-DM on an uncorrected card", async () => {
    const w = await mountCard({ roll: single() });
    expect(w.text()).not.toContain("Correct this roll");
    const dm = await mountCard({ roll: single(), canCorrect: true });
    expect(dm.text()).toContain("Correct this roll");
  });
});
