import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ChatRollReasons from "./ChatRollReasons.vue";
import type { RollMetadata } from "@/types/chat.types";

const card = (over: Partial<RollMetadata> = {}): RollMetadata => ({
  label: "Athletics check", total: 12, modifier: 5, isCrit: false, isFumble: false,
  breakdown: [{ val: 14, dropped: false }, { val: 7, dropped: true }], ...over,
});
const lines = (roll: RollMetadata) => mount(ChatRollReasons, { props: { roll } }).findAll("li").map((l) => l.text());
const correction = (applies: string): NonNullable<RollMetadata["correction"]> => ({
  applies, by: "dm", at: "2026-12-12T10:00:00Z",
  was: { label: "Athletics check", total: 12, breakdown: [], isCrit: false, isFumble: false },
});

describe("ChatRollReasons (#1437 t11)", () => {
  it("renders nothing for a card with no reason lines (an old card must not show an empty list)", () => {
    expect(mount(ChatRollReasons, { props: { roll: card() } }).find("ul").exists()).toBe(false);
    expect(mount(ChatRollReasons, { props: { roll: card({ reasons: [] }) } }).find("ul").exists()).toBe(false);
  });

  it("shows the stored lines and caps them at eight", () => {
    const many = Array.from({ length: 11 }, (_, i) => `Reason ${i}`);
    expect(lines(card({ reasons: ["Disadvantage: Exhaustion 1"] }))).toEqual(["Disadvantage: Exhaustion 1"]);
    expect(lines(card({ reasons: many }))).toHaveLength(8);
  });

  it.each([
    ["advantage", "Advantage: DM's correction"],
    ["disadvantage", "Disadvantage: DM's correction"],
    ["normal", "Rolled straight: DM's correction"],
  ])("a card corrected to %s keeps the thrown reasons and adds the derived line", (applies, line) => {
    expect(lines(card({ reasons: ["Disadvantage: Exhaustion 1"], correction: correction(applies) })))
      .toEqual(["Disadvantage: Exhaustion 1", line]);
  });
});
