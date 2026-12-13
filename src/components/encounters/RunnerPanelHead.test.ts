import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import LookupName from "@/components/common/entity/LookupName.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import type { PanelFollowStatus } from "@/lib/encounters/panelFollow";
import type { RunCombatant } from "@/types/encounter.types";
import RunnerPanelHead from "./RunnerPanelHead.vue";

vi.mock("@/composables/party/useFormPortraits", () => ({
  useFormPortraits: () => () => ({ src: "https://cdn.example/goblin.webp", alt: "Goblin", focalPoint: { x: 40, y: 20 }, shaped: false }),
}));

const goblin = { instance_id: "g", type: "monster", name: "Goblin" } as unknown as RunCombatant;

const mountHead = (status: PanelFollowStatus | null, returnTo?: string) =>
  mount(RunnerPanelHead, {
    props: { combatant: goblin, descriptor: "Small humanoid", status, returnTo, closable: true },
    global: { stubs: { FocalImage: true } },
  });

describe("RunnerPanelHead", () => {
  it("fails if the thumbnail loses its picture, its full-size view or its AI label", () => {
    const image = mountHead("follows").findComponent(FocalImage);
    expect(image.props("src")).toBe("https://cdn.example/goblin.webp");
    expect(image.props("focalPoint")).toEqual({ x: 40, y: 20 });
    expect(image.props("lightbox")).toBe(true);
    expect(image.props("aiBadge")).toBe("right");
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
        global: { stubs: { FocalImage: true } },
      });
    expect(named({ type: "player" }).find("h2 button").exists()).toBe(false);
    expect(named({ type: "player" }).find("h2").text()).toBe("Goblin");
    expect(named({ monster_id: "srd_goblin" }).findComponent(LookupName).props("subject")).toEqual({ kind: "monster", id: "srd_goblin", name: "Goblin" });
    expect(named({ npc_id: "n1" }).findComponent(LookupName).props("subject")).toEqual({ kind: "npc", id: "n1", name: "Goblin" });
  });
});
