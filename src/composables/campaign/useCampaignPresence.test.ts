import { describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

type Options = { bind: (channel: unknown) => unknown; onStatus: (status: string) => void };
const h = vi.hoisted(() => ({ options: null as Options | null, handlers: new Map<string, () => void>() }));

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/lib/campaignLiveSync/realtimeChannel", () => ({
  createRealtimeChannel: (options: Options) => {
    h.options = options;
    const channel = {
      on: (_type: string, filter: { event: string }, handler: () => void) => {
        h.handlers.set(filter.event, handler);
        return channel;
      },
      presenceState: () => ({}),
      track: vi.fn(),
    };
    options.bind(channel);
    return { stop: vi.fn(), reconcile: vi.fn() };
  },
}));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: { id: "dm" }, publicName: "DM" }) }));

import { useCampaignPresence } from "./useCampaignPresence";

describe("useCampaignPresence synced", () => {
  // #1437: an empty roster before the first sync, or across a dropped socket, read as "everyone is away".
  it("is true only between the server's roster and the next channel drop", () => {
    setActivePinia(createPinia());
    const { synced } = useCampaignPresence();
    h.options?.onStatus("SUBSCRIBED");
    h.handlers.get("join")?.();
    expect(synced.value).toBe(false);
    h.handlers.get("sync")?.();
    expect(synced.value).toBe(true);
    h.options?.onStatus("CHANNEL_ERROR");
    expect(synced.value).toBe(false);
  });
});
