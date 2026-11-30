import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RollResult } from "@/lib/dice/dice";

const sendRoll = vi.fn<(result: RollResult) => Promise<void>>();
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/lib/dice/diceAudio", () => ({
  getDiceAudioEnabled: () => false,
  setDiceAudioEnabled: vi.fn(),
  getDiceMode: () => "tool",
  setDiceModePref: vi.fn(),
  playDiceRollSound: vi.fn(),
}));

import { useDicePrefs } from "@/composables/dice/useDicePrefs";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import ManualRollPrompt from "./ManualRollPrompt.vue";

const brave = { id: "brave", label: "Brave: advantage against being frightened", mode: "advantage" };

function mountPrompt() {
  return mount(ManualRollPrompt, { attachTo: document.body, global: { stubs: { transition: false } } });
}

const inputs = () => [...document.body.querySelectorAll<HTMLInputElement>("input[type=number]")];
const ticks = () => [...document.body.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!;

async function type(input: HTMLInputElement, value: number) {
  input.value = String(value);
  input.dispatchEvent(new Event("input"));
  await flushPromises();
}

async function tick(box: HTMLInputElement) {
  box.checked = !box.checked;
  box.dispatchEvent(new Event("change"));
  await flushPromises();
}

beforeEach(() => {
  sendRoll.mockResolvedValue(undefined);
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("ManualRollPrompt, physical dice", () => {
  beforeEach(() => useDicePrefs().setDiceMode("physical"));

  it("turns one d20 input into two when an advantage offer is ticked, and keeps the face already typed", async () => {
    const wrapper = mountPrompt();
    const { promptRoll } = usePromptedRoll();
    const rolled = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Save", offers: [brave] });
    await flushPromises();
    expect(inputs()).toHaveLength(1);
    await type(inputs()[0], 14);

    await tick(ticks()[0]);
    expect(inputs()).toHaveLength(2);
    expect(inputs()[0].value).toBe("14");

    await type(inputs()[1], 6);
    button("Submit").click();
    const result = await rolled;
    expect(result?.breakdown).toEqual([
      { val: 14, dropped: false },
      { val: 6, dropped: true },
    ]);
    wrapper.unmount();
  });

  it("cancels to null and posts nothing", async () => {
    const wrapper = mountPrompt();
    const { promptRoll } = usePromptedRoll();
    const rolled = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Save", offers: [brave] });
    await flushPromises();
    button("Cancel").click();
    expect(await rolled).toBeNull();
    expect(sendRoll).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("asks for a bonus d20 in its own row beside the roll's d20", async () => {
    const wrapper = mountPrompt();
    const { promptRoll } = usePromptedRoll();
    void promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Check", bonusDice: ["1d20"] });
    await flushPromises();
    expect(inputs()).toHaveLength(2);
    wrapper.unmount();
  });

  it("shows the reasons", async () => {
    const wrapper = mountPrompt();
    const { promptRoll } = usePromptedRoll();
    void promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Check", reasons: ["Disadvantage: Poisoned"] });
    await flushPromises();
    expect(document.body.textContent).toContain("Disadvantage: Poisoned");
    wrapper.unmount();
  });
});

describe("RollOffersPrompt, digital dice", () => {
  beforeEach(() => useDicePrefs().setDiceMode("tool"));

  it("rolls with the ticked offer when Roll is pressed", async () => {
    const wrapper = mountPrompt();
    const { promptRoll } = usePromptedRoll();
    const rolled = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Save", offers: [brave] });
    await flushPromises();
    expect(document.body.textContent).toContain(brave.label);
    await tick(ticks()[0]);
    button("Roll").click();
    expect((await rolled)?.breakdown).toHaveLength(2);
    wrapper.unmount();
  });

  it("rolls without the offer when nothing is ticked", async () => {
    const wrapper = mountPrompt();
    const { promptRoll } = usePromptedRoll();
    const rolled = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Save", offers: [brave] });
    await flushPromises();
    button("Roll").click();
    expect((await rolled)?.breakdown).toHaveLength(1);
    wrapper.unmount();
  });

  it("resolves null on Cancel", async () => {
    const wrapper = mountPrompt();
    const { promptRoll } = usePromptedRoll();
    const rolled = promptRoll({ counts: { 20: 1 }, modifier: 0, label: "Save", offers: [brave] });
    await flushPromises();
    button("Cancel").click();
    expect(await rolled).toBeNull();
    wrapper.unmount();
  });
});
