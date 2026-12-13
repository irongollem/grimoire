import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import PadPlayTiles from "./PadPlayTiles.vue";

describe("PadPlayTiles", () => {
  it("the toggle tile says Loops when the pad loops and Plays through when it does not", () => {
    // Bug: the toggle tile always said one thing, so a looping bed and a play-through track looked alike.
    const text = (loop: boolean) => mount(PadPlayTiles, { props: { modelValue: "toggle", loop } }).text();
    expect(text(true)).toContain("Loops");
    expect(text(false)).toContain("Plays through");
    expect(text(false)).not.toContain("Loops");
  });
});
