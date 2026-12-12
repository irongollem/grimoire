import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const end = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), fromError: (e: unknown) => String(e) }));
vi.mock("@/composables/party/useParty", async () => {
  const { ref } = await import("vue");
  return { useEndActiveEffect: () => ({ mutateAsync: end, isPending: ref(false) }) };
});
const gates = vi.hoisted(() => ({ isDM: false }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isDM() { return gates.isDM; } }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => toast }));

import type { ActiveEffect } from "@/types/party.types";
import ActiveEffectChips from "./ActiveEffectChips.vue";

const SPEED = [{ kind: "speed", mode: "all", op: "add", value: [{ kind: "flat", value: 10 }] }];
const active: ActiveEffect[] = [
  { id: "e1", label: "Longstrider", spell_id: "s1", by_member: "pm2", ends: "short_rest", effects: SPEED },
  { id: "e2", label: "Haste", spell_id: "s2", by_member: "pm1", ends: "concentration", effects: [] },
];
const member = { id: "pm1", active_effects: active };
const mountIt = (mode: "end" | "detail" | "name") => mount(ActiveEffectChips, { props: { member, mode }, global: { stubs: { AppButton: { props: ["label", "disabled"], template: "<button :disabled=\"disabled\">{{ label }}</button>" } } } });

beforeEach(() => {
  end.mockReset();
  toast.error.mockReset();
});

describe("ActiveEffectChips", () => {
  // Bug caught: a chip that names the spell and nothing else, so nobody could tell what it did or how long it lasts.
  it("names each effect and says when it ends and what it does", () => {
    const w = mountIt("detail");
    const chips = w.findAll("span[title]");
    expect(chips.map((c) => c.text())).toEqual(["Longstrider", "Haste"]);
    expect(chips[0].attributes("title")).toContain("Until a rest");
    expect(chips[0].attributes("title")).toContain("+10");
    expect(chips[1].attributes("title")).toBe("Until you stop concentrating");
  });

  // Bug caught: another player's character showing what its spells do and a button to end them.
  it("shows names only, and no button, for anyone else's character", () => {
    const w = mountIt("name");
    expect(w.text()).toBe("Longstrider Haste");
    expect(w.find("[title]").exists()).toBe(false);
    expect(w.find("button").exists()).toBe(false);
  });

  // Bug caught: Hearth chips carrying an End button (ending a spell belongs on the sheet).
  it("detail has no End button", () => {
    expect(mountIt("detail").find("button").exists()).toBe(false);
  });

  // Bug caught: End ending the wrong entry, or not asking the database at all.
  it("ends the one it is on, by id", async () => {
    const w = mountIt("end");
    await w.findAll("button")[1].trigger("click");
    expect(end).toHaveBeenCalledWith({ memberId: "pm1", effectId: "e2" });
  });

  // Bug caught: a refused End (not the player's, not the caster's) failing silently.
  it("tells a refused End", async () => {
    end.mockRejectedValueOnce(new Error("Access denied"));
    const w = mountIt("end");
    await w.findAll("button")[0].trigger("click");
    await flushPromises();
    expect(toast.error).toHaveBeenCalledWith("Error: Access denied");
  });

  // Bug caught: a player offered an End on the DM's ruling (the database refuses it, but the button promised it).
  describe("a DM's ruling", () => {
    const ruling: ActiveEffect = { id: "r1", label: "DM's ruling", spell_id: null, by_member: null, ends: "next_roll", source: "dm", reason: null, effects: [{ kind: "d20_mode", mode: "advantage", test: { roll: "any" } }] } as never;
    const withRuling = (isDM: boolean) => {
      gates.isDM = isDM;
      return mount(ActiveEffectChips, { props: { member: { id: "pm1", active_effects: [ruling] }, mode: "end" }, global: { stubs: { AppButton: { props: ["label"], template: "<button>{{ label }}</button>" } } } });
    };
    it("has no End button for a player, and reads as what it does", () => {
      const w = withRuling(false);
      expect(w.find("button").exists()).toBe(false);
      expect(w.text()).toBe("Advantage · next roll");
      expect(w.find("span[title]").attributes("title")).toBe("DM's ruling: advantage. Until their next d20 roll");
    });
    it("has the End button for the DM, which removes it", async () => {
      const w = withRuling(true);
      await w.find("button").trigger("click");
      expect(end).toHaveBeenCalledWith({ memberId: "pm1", effectId: "r1" });
    });
  });

  it("draws nothing for a character with nothing on it", () => {
    const w = mount(ActiveEffectChips, { props: { member: { id: "pm1" }, mode: "end" } });
    expect(w.text()).toBe("");
  });
});
