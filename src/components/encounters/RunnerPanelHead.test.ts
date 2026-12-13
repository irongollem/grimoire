import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import LookupName from "@/components/common/entity/LookupName.vue";
import CombatantPortrait from "./CombatantPortrait.vue";
import type { PanelFollowStatus } from "@/lib/encounters/panelFollow";
import type { RunCombatant } from "@/types/encounter.types";
import RunnerPanelHead from "./RunnerPanelHead.vue";

const goblin = { instance_id: "g", type: "monster", name: "Goblin" } as unknown as RunCombatant;

const mountHead = (status: PanelFollowStatus | null, returnTo?: string) =>
  mount(RunnerPanelHead, {
    props: { combatant: goblin, descriptor: "Small humanoid", status, returnTo, closable: true },
    global: { stubs: { CombatantPortrait: true } },
  });

describe("RunnerPanelHead", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: the head kept its own FocalImage, so its picture, ring and wild-shape form drifted from every other portrait.
  it("fails if the head stops using the shared portrait, or loses the full-size view", () => {
    const portrait = mountHead("follows").findComponent(CombatantPortrait);
    expect(portrait.props("combatant")).toEqual(goblin);
    expect(portrait.props("lightbox")).toBe(true);
  });

  it("fails if a panel that follows nothing offers a pin", () => {
    expect(mountHead(null, "Bram").find("[data-testid=panel-pin]").exists()).toBe(false);
  });

  it("fails if the way back to the turn is missing or does nothing", async () => {
    const head = mountHead("picked", "Bram");
    await head.find("[data-testid=back-to-turn]").trigger("click");
    expect(head.emitted("back-to-turn")).toHaveLength(1);
    expect(mountHead("follows").find("[data-testid=back-to-turn]").exists()).toBe(false);
  });

  it("fails if the pin does not say whether the panel is held", () => {
    const pinned = mountHead("pinned");
    expect(pinned.find("[data-testid=panel-pin]").attributes("aria-pressed")).toBe("true");
    expect(pinned.find("[data-testid=panel-status]").text()).toBe("Pinned");
    expect(mountHead("follows").find("[data-testid=panel-status]").text()).toBe("Follows the turn");
  });

  // Bug caught: a hero's name (or a made-up creature's) drawn as a link to a record that does not exist.
  it("links the name of a creature with a record, and leaves a hero's plain", () => {
    const named = (extra: Partial<RunCombatant>) =>
      mount(RunnerPanelHead, {
        props: { combatant: { ...goblin, ...extra } as RunCombatant, descriptor: "", status: null, closable: false },
        global: { stubs: { CombatantPortrait: true } },
      });
    expect(named({ type: "player" }).find("h2 button").exists()).toBe(false);
    expect(named({ type: "player" }).find("h2").text()).toBe("Goblin");
    expect(named({ monster_id: "srd_goblin" }).findComponent(LookupName).props("subject")).toEqual({ kind: "monster", id: "srd_goblin", name: "Goblin" });
    expect(named({ npc_id: "n1" }).findComponent(LookupName).props("subject")).toEqual({ kind: "npc", id: "n1", name: "Goblin" });
  });

  const withMenu = (extra: Partial<RunCombatant>) =>
    mount(RunnerPanelHead, {
      props: { combatant: { ...goblin, ...extra } as RunCombatant, descriptor: "", status: null, closable: false },
      global: { stubs: { CombatantPortrait: true, OverflowMenu: { props: ["items"], emits: ["select"], template: "<button data-testid='menu' @click=\"$emit('select', items[0].key)\">{{ items[0].label }}</button>" } } },
    });

  // Bug caught: a party member could be taken out of the fight from the head menu, which is the table's to do.
  it.each([
    ["a monster", { type: "monster" as const }, true],
    ["an NPC", { type: "monster" as const, npc_id: "n1" }, true],
    ["a companion", { type: "player" as const, party_member_id: "m1", companion_id: "c1" }, true],
    ["a party member", { type: "player" as const, party_member_id: "m1" }, false],
  ])("offers Remove from the fight for %s: %s", (_name, extra, offered) => {
    const head = withMenu(extra);
    expect(head.find("[data-testid=menu]").exists()).toBe(offered);
  });

  it("fails if choosing Remove emits nothing", async () => {
    const head = withMenu({});
    await head.get("[data-testid=menu]").trigger("click");
    expect(head.emitted("remove")).toHaveLength(1);
  });
});
