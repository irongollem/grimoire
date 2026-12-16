import type { AiLevel } from "@edge-shared/aiLevels.ts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  campaign: null as { ai_level: AiLevel | null } | null,
  isDM: true,
  acknowledged: false,
  loaded: true,
}));

vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ get activeCampaign() { return state.campaign; } }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isDM() { return state.isDM; } }) }));
vi.mock("@/composables/ai/useAiAcknowledgements", () => ({
  useAiAcknowledgements: () => ({
    hasAcknowledged: () => state.acknowledged,
    loaded: async () => state.loaded,
  }),
}));

const { useAiUseGate } = await import("./useAiUseGate");

beforeEach(() => {
  state.campaign = { ai_level: "everything" };
  state.isDM = true;
  state.acknowledged = false;
  state.loaded = true;
  const gate = useAiUseGate();
  if (gate.open.value) gate.cancel();
});

describe("useAiUseGate (#1437 l5)", () => {
  it("asks a DM who has not seen the notice, and lets the action go ahead on Continue", async () => {
    const gate = useAiUseGate();
    const answer = gate.ensureAiNotice();
    await vi.waitFor(() => expect(gate.open.value).toBe(true));
    gate.confirm();
    await expect(answer).resolves.toBe(true);
  });

  it("drops the action on Not now", async () => {
    const gate = useAiUseGate();
    const answer = gate.ensureAiNotice();
    await vi.waitFor(() => expect(gate.open.value).toBe(true));
    gate.cancel();
    await expect(answer).resolves.toBe(false);
  });

  // Players are owed the marker on the content, not the DM's notice (9 Sep 2026).
  it("never asks a player, nor in a campaign with AI off, nor a DM who already acknowledged", async () => {
    const gate = useAiUseGate();
    state.isDM = false;
    await expect(gate.ensureAiNotice()).resolves.toBe(true);
    state.isDM = true;
    state.campaign = { ai_level: "search" };
    await expect(gate.ensureAiNotice()).resolves.toBe(true);
    state.campaign = { ai_level: "everything" };
    state.acknowledged = true;
    await expect(gate.ensureAiNotice()).resolves.toBe(true);
    expect(gate.open.value).toBe(false);
  });

  // Unknown counts as not seen: a failed read must ask, never let the action go ahead silently.
  it("asks when the acknowledgements cannot be read", async () => {
    state.loaded = false;
    const gate = useAiUseGate();
    const answer = gate.ensureAiNotice();
    await vi.waitFor(() => expect(gate.open.value).toBe(true));
    gate.cancel();
    await expect(answer).resolves.toBe(false);
  });
});
