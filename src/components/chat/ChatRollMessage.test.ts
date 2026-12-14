import { describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import ChatRollMessage from "./ChatRollMessage.vue";
import type { RollMetadata } from "@/types/chat.types";

const roll = { total: 11, label: "2d6+3", modifier: 3, breakdown: [{ val: 4, dropped: false }], isCrit: false, isFumble: false } as RollMetadata;
const base = { senderName: "Mira", roll, timeLabel: "12:00" };

describe("ChatRollMessage server mark", () => {
  it.each([false, true])("shows 'Rolled by Grimoire' only for a server roll (dm_roll: %s)", (isDmRoll) => {
    const stamped = mount(ChatRollMessage, { props: { ...base, isDmRoll, serverRolled: true } });
    expect(stamped.get("[data-testid=server-rolled-mark]").text()).toContain("Rolled by Grimoire");
    const typed = mount(ChatRollMessage, { props: { ...base, isDmRoll } });
    expect(typed.find("[data-testid=server-rolled-mark]").exists()).toBe(false);
    expect(typed.text()).not.toContain("Rolled by Grimoire");
  });

  it("drops the 'Rolled by Grimoire' mark once the DM corrected the card (the mark would vouch for a total Grimoire did not make)", () => {
    const corrected = { ...roll, correction: { applies: "advantage", by: "dm", at: "x", was: { label: "x", total: 9, breakdown: [], isCrit: false, isFumble: false } } } as RollMetadata;
    const w = mount(ChatRollMessage, { props: { ...base, roll: corrected, serverRolled: true } });
    expect(w.find("[data-testid=server-rolled-mark]").exists()).toBe(false);
  });

  it("shows the reason lines once on the card", async () => {
    const w = mount(ChatRollMessage, { props: { ...base, roll: { ...roll, reasons: ["Disadvantage: Exhaustion 1"] } as RollMetadata } });
    // The lines load when a card first has some.
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(w.findAll("[data-testid=roll-reasons]")).toHaveLength(1);
    expect(w.text()).toContain("Disadvantage: Exhaustion 1");
  });
});
