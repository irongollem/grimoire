import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSpellDamageRoll } from "./useSpellDamageRoll";

const mocks = vi.hoisted(() => ({ promptRoll: vi.fn(), sendRoll: vi.fn(), error: vi.fn() }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: mocks.promptRoll }) }));
vi.mock("@/composables/campaign/useCampaignMessages", () => ({ useCampaignMessages: () => ({ sendRoll: mocks.sendRoll }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: vi.fn() }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.error }) }));

const done = { total: 5, modifier: 0, label: "x", breakdown: [], isCrit: false, isFumble: false };

describe("useSpellDamageRoll", () => {
  beforeEach(() => {
    mocks.promptRoll.mockReset().mockResolvedValue(done);
    mocks.sendRoll.mockReset().mockResolvedValue(undefined);
    mocks.error.mockReset();
  });

  // Bug: the picker labelled only the spell name, so the chat lost which dice were thrown and the damage type.
  it("labels the first line with dice, type and the ticked riders' names", async () => {
    const { rollSpellLines } = useSpellDamageRoll();
    await rollSpellLines({ lines: [{ dice: "1d10", type: "fire" }], label: "Fire Bolt", firstRiders: [{ dice: "+3", name: "Potent Spellcasting" }] });
    expect(mocks.promptRoll).toHaveBeenCalledWith(expect.objectContaining({
      counts: { 10: 1 }, modifier: 3, label: "Fire Bolt: 1d10 fire damage + Potent Spellcasting",
    }));
  });

  // Bug: riders added to every line (or to the second) instead of the first.
  it("puts riders on the first line only and doubles dice, not bonuses, on a critical", async () => {
    const { rollSpellLines } = useSpellDamageRoll();
    const results = await rollSpellLines({
      lines: [{ dice: "1d10", type: "fire" }, { dice: "2d6", type: "cold", note: " (half on dex)" }],
      label: "Frostfire", critical: true, firstRiders: [{ dice: "+3", name: "Potent" }],
    });
    expect(results).toHaveLength(2);
    expect(mocks.promptRoll.mock.calls[0][0]).toEqual(expect.objectContaining({ counts: { 10: 2 }, modifier: 3, label: "Frostfire: 1d10 fire damage + Potent (Critical)" }));
    expect(mocks.promptRoll.mock.calls[1][0]).toEqual(expect.objectContaining({ counts: { 6: 4 }, modifier: 0, label: "Frostfire: 2d6 cold damage (half on dex) (Critical)" }));
  });

  // Bug: a closed dice prompt reported a finished cast, so a rider's cost was spent for nothing.
  it("answers null when a prompt is closed, on any line", async () => {
    mocks.promptRoll.mockResolvedValueOnce(done).mockResolvedValueOnce(null);
    const { rollSpellLines } = useSpellDamageRoll();
    expect(await rollSpellLines({ lines: [{ dice: "1d6" }, { dice: "1d8" }], label: "S" })).toBeNull();
  });

  // Bug: a flat-only line opened a dice prompt with nothing to throw, or was dropped.
  it("posts a flat-only line at once and toasts an unreadable one", async () => {
    const { rollSpellLines } = useSpellDamageRoll();
    const results = await rollSpellLines({ lines: [{ dice: "4" }, { dice: "banana" }], label: "S" });
    expect(mocks.promptRoll).not.toHaveBeenCalled();
    expect(mocks.sendRoll).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(1);
    expect(mocks.error).toHaveBeenCalledWith("Cannot roll unsupported damage expression: banana");
  });
});
