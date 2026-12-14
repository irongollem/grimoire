// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { RunCombatant } from "@/types/encounter.types";
import { DEFAULT_TOKEN_RING_COLOR } from "@/lib/tokenRenderer";
import CombatantPortrait from "./CombatantPortrait.vue";

const wildshape = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/composables/encounters/useRunnerCombatant", () => ({
  useRunnerCombatant: () => ({ wildshape: { get value() { return wildshape.value; } } }),
}));
const artState = vi.hoisted(() => ({ value: "show" as "show" | "wait" | "hide" }));
vi.mock("@/composables/ai/useHideAiArt", () => ({ useHideAiArt: () => ({ artState: () => artState.value }) }));
vi.mock("@/composables/monsters/useMonstersByIds", () => ({
  useMonstersByIds: () => ({ data: ref(new Map()) }),
}));

enableAutoUnmount(afterEach);
afterEach(() => {
  wildshape.value = undefined;
});

const FocalImage = {
  props: ["src", "placeholder", "alt", "focalPoint", "format", "lightbox", "aiBadge"],
  template: "<img :src='src || placeholder' :alt='alt' :data-focal='focalPoint ? focalPoint.x + \",\" + focalPoint.y : \"\"' :data-lightbox='lightbox' :data-ai-badge='aiBadge' :data-has-src='!!src' />",
};
const AiImageBadge = { props: ["src", "corner"], template: "<i data-testid='ai-badge' :data-corner='corner' />" };
const druid = {
  instance_id: "d", type: "player", party_member_id: "pm", name: "Mira", faction_id: "players",
  portrait_url: "https://img/mira.webp", portrait_focal_point: { x: 30, y: 20 },
} as unknown as RunCombatant;
const factions = [{ id: "players", color: "#112233" }, { id: "enemy", color: "#aa0000" }];
const mountIt = (combatant: RunCombatant, props: Record<string, unknown> = {}) =>
  mount(CombatantPortrait, { props: { combatant, factions, ...props }, global: { stubs: { FocalImage, AiImageBadge } } });

describe("CombatantPortrait", () => {
  it("crops to the face with the portrait's focal point", () => {
    expect(mountIt(druid).get("img").attributes("data-focal")).toBe("30,20");
  });

  // The druid's face next to a beast's AC and HP read as if the wild shape had not worked.
  it("shows the beast, not the character, in wild shape", () => {
    wildshape.value = { monster_id: "wolf", beast_name: "Wolf", beast_image_url: "https://img/wolf.webp", beast_hp: 9, beast_max_hp: 9 };
    const img = mountIt(druid).get("img");
    expect(img.attributes("src")).toBe("https://img/wolf.webp");
    expect(img.attributes("alt")).toBe("Wolf");
    expect(img.attributes("data-focal")).toBe("");
  });

  it("rings the portrait in its faction's colour, falling back to the defaults for an empty list", () => {
    expect(mountIt(druid).get("[data-testid=combatant-portrait]").attributes("style")).toContain("rgb(17, 34, 51)");
    const enemy = { ...druid, faction_id: "enemy" } as RunCombatant;
    expect(mountIt(enemy).get("[data-testid=combatant-portrait]").attributes("style")).toContain("rgb(170, 0, 0)");
    const noList = mountIt(druid, { factions: [] });
    expect(noList.get("[data-testid=combatant-portrait]").attributes("style")).toContain("rgb(28, 42, 74)");
  });

  // Bug caught: a faction the list does not know got its own hardcoded blue, which could drift from the map token's ring.
  it("rings an unknown faction in the colour the map token uses", () => {
    const stray = { ...druid, faction_id: "nobody" } as RunCombatant;
    const style = mountIt(stray).get("[data-testid=combatant-portrait]").attributes("style");
    expect(style).toContain("rgb(59, 130, 246)");
    expect(DEFAULT_TOKEN_RING_COLOR).toBe("#3b82f6");
  });

  it("falls back to the kind's placeholder when there is no picture", () => {
    const img = mountIt({ ...druid, portrait_url: null } as RunCombatant).get("img");
    expect(img.attributes("data-has-src")).toBe("false");
    expect(img.attributes("src")).toContain("character");
  });

  it("passes the lightbox switch to the picture", () => {
    expect(mountIt(druid, { lightbox: true }).get("img").attributes("data-lightbox")).toBe("true");
  });

  // Bug caught: the label sat inside the round crop, so its corner was cut off. It must be a sibling of the clipped circle.
  it("draws the AI-art label outside the round crop", () => {
    const w = mountIt(druid, { aiBadge: "right" });
    expect(w.get("[data-testid=ai-badge]").attributes("data-corner")).toBe("right");
    expect(w.get("[data-testid=combatant-portrait]").find("[data-testid=ai-badge]").exists()).toBe(false);
  });

  it("draws no label when the viewer hides AI art, or when none was asked for", () => {
    artState.value = "hide";
    expect(mountIt(druid, { aiBadge: "right" }).find("[data-testid=ai-badge]").exists()).toBe(false);
    artState.value = "show";
    expect(mountIt(druid).find("[data-testid=ai-badge]").exists()).toBe(false);
  });
});
