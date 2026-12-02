// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import type { PendingSave } from "@/types/encounter.types";

type Live = { encounter_id: string; pending_saves: PendingSave[] } | null;
const h = vi.hoisted(() => ({ rpc: vi.fn(), promptRoll: vi.fn(), toastError: vi.fn(), live: null as unknown as { value: Live } }));

vi.mock("@/composables/encounters/useEncounterLive", async () => {
  const { ref } = await import("vue");
  h.live = ref<Live>(null);
  return { liveState: h.live };
});
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: h.rpc } }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ linkedPartyMemberId: "pm-1" }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([{ id: "pm-1", name: "Mira" }]) }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: h.toastError, fromError: (_e: unknown, m: string) => m }) }));
vi.mock("@/composables/dice/usePromptedRoll", () => ({ usePromptedRoll: () => ({ promptRoll: h.promptRoll }) }));
vi.mock("@/composables/party/useRollsAtTheRoll", () => ({
  useRollsAtTheRoll: () => async (_m: unknown, roll: (r: unknown) => Promise<unknown>) =>
    roll({ creature: () => ({ abilityScores: { dex: 14 } }), save: () => "normal", args: () => ({ modifier: 2 }) }),
}));
vi.mock("@/rules/characterChecks", () => ({ savingThrowEntries: () => ({ dex: { bonus: 2 } }) }));

import PlayerEventSave from "./PlayerEventSave.vue";

const save = (over: Partial<PendingSave> = {}): PendingSave => ({
  id: "p1", label: "Cave-in", ability: "dex", instance_id: "h1", name: "Mira", party_member_id: "pm-1", total: null, ...over,
});

beforeEach(() => {
  h.rpc.mockReset().mockResolvedValue({ error: null });
  h.promptRoll.mockReset().mockResolvedValue({ total: 15 });
  h.toastError.mockClear();
  h.live.value = { encounter_id: "enc-1", pending_saves: [save()] };
});

const roll = (w: ReturnType<typeof mount>) => w.findAll("button").find((b) => b.text() === "Roll")!;

describe("PlayerEventSave", () => {
  it("shows nothing when no save is asked of this player's character", () => {
    h.live.value = { encounter_id: "enc-1", pending_saves: [save({ party_member_id: "pm-other" })] };
    expect(mount(PlayerEventSave).find("[data-testid=player-event-saves]").exists()).toBe(false);
  });

  // Bug caught: the save's name or ability was missing, or a hidden event's name leaked; and the DC must never be on the card.
  it("names the event and the ability, and never shows a DC", () => {
    const w = mount(PlayerEventSave);
    expect(w.text()).toContain("Cave-in: Dexterity save");
    expect(w.text()).not.toMatch(/DC|pass|fail/i);
    h.live.value = { encounter_id: "enc-1", pending_saves: [save({ label: null })] };
    return w.vm.$nextTick().then(() => expect(w.text()).toContain("Dexterity save"));
  });

  // Bug caught: the total went up twice (a double tap sent two answers), or the wrong total or ability went up.
  it("rolls the character's own save and sends the total once", async () => {
    const w = mount(PlayerEventSave);
    await roll(w).trigger("click");
    await flushPromises();
    expect(h.promptRoll).toHaveBeenCalledTimes(1);
    expect(h.promptRoll).toHaveBeenCalledWith(expect.objectContaining({ counts: { 20: 1 }, label: "DEX Save" }));
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith("answer_event_save", { p_encounter_id: "enc-1", p_pending_id: "p1", p_instance_id: "h1", p_total: 15 });
    expect(w.find("[data-testid=event-save-rolled]").text()).toBe("You rolled 15.");
    expect(w.findAll("button")).toHaveLength(0);
  });

  // Bug caught: a failed send lost the roll, so the player had to roll again for a better or worse total.
  it("keeps a roll that did not send and sends it again without rolling", async () => {
    h.rpc.mockResolvedValueOnce({ error: new Error("offline") });
    const w = mount(PlayerEventSave);
    await roll(w).trigger("click");
    await flushPromises();
    expect(h.toastError).toHaveBeenCalled();
    expect(w.text()).toContain("You rolled 15. It did not reach your DM.");
    await w.findAll("button").find((b) => b.text() === "Send again")!.trigger("click");
    await flushPromises();
    expect(h.promptRoll).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledTimes(2);
    expect(h.rpc).toHaveBeenLastCalledWith("answer_event_save", expect.objectContaining({ p_total: 15 }));
    expect(w.text()).toContain("You rolled 15.");
    expect(w.text()).not.toContain("did not reach");
  });

  // Bug caught: a cancelled roll prompt sent a total of 0 to the DM.
  it("sends nothing when the roll is cancelled", async () => {
    h.promptRoll.mockResolvedValue(null);
    const w = mount(PlayerEventSave);
    await roll(w).trigger("click");
    await flushPromises();
    expect(h.rpc).not.toHaveBeenCalled();
    expect(roll(w).exists()).toBe(true);
  });

  // Bug caught: a save the server already has showed Roll again after a reload and let the player answer twice.
  it("shows the total the server already holds, with no way to roll again", () => {
    h.live.value = { encounter_id: "enc-1", pending_saves: [save({ total: 9 })] };
    const w = mount(PlayerEventSave);
    expect(w.find("[data-testid=event-save-rolled]").text()).toBe("You rolled 9.");
    expect(w.findAll("button")).toHaveLength(0);
  });
});
