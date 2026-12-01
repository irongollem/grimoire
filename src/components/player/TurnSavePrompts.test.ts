// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import type { EffectPrompt } from "@/rules/effectPrompts";
import TurnSavePrompts from "./TurnSavePrompts.vue";

const prompt = (key: string, over: Partial<EffectPrompt> = {}): EffectPrompt => ({ key, ability: "con", dc: 13, from: "Cold: Frozen", onFail: [], ...over });

describe("TurnSavePrompts", () => {
  it("shows nothing when the turn owes no save", () => {
    expect(mount(TurnSavePrompts, { props: { prompts: { start: [], end: [] }, results: {} } }).find("[data-testid=turn-save-prompts]").exists()).toBe(false);
  });

  // Bug caught: end-of-turn saves were listed with the start ones, so they were rolled before the turn was played.
  it("lists the start saves and the end saves apart, the end under its own heading", () => {
    const w = mount(TurnSavePrompts, { props: { prompts: { start: [prompt("a")], end: [prompt("b", { ability: "wis" })] }, results: {} } });
    expect(w.find("[data-testid=turn-start-saves]").text()).toContain("Constitution save, DC 13, from Cold: Frozen");
    expect(w.find("[data-testid=turn-end-saves]").text()).toContain("At the end of this turn");
    expect(w.find("[data-testid=turn-end-saves]").text()).toContain("Wisdom save");
    expect(w.find("[data-testid=turn-start-saves]").text()).not.toContain("Wisdom");
  });

  // Bug caught: a failure's consequence was applied or hidden; it must be told, as text.
  it("tells what a failure does, and sends the prompt it was rolled for", async () => {
    const onFail = [{ kind: "condition", name: "Prone" }] as EffectPrompt["onFail"];
    const w = mount(TurnSavePrompts, { props: { prompts: { start: [prompt("a", { onFail })], end: [] }, results: {} } });
    expect(w.text()).toContain("On a failure: Prone");
    await w.findAll("button").find((b) => b.text() === "Roll")!.trigger("click");
    expect(w.emitted("roll")![0][0]).toMatchObject({ key: "a" });
  });
});
