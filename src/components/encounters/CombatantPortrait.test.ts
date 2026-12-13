// @vitest-environment jsdom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { RunCombatant } from "@/types/encounter.types";
import CombatantPortrait from "./CombatantPortrait.vue";

const wildshape = vi.hoisted(() => ({ value: undefined as unknown }));
vi.mock("@/composables/encounters/useRunnerCombatant", () => ({
  useRunnerCombatant: () => ({ wildshape: { get value() { return wildshape.value; } } }),
}));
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
const druid = {
  instance_id: "d", type: "player", party_member_id: "pm", name: "Mira", faction_id: "players",
  portrait_url: "https://img/mira.webp", portrait_focal_point: { x: 30, y: 20 },
} as unknown as RunCombatant;
const factions = [{ id: "players", color: "#112233" }, { id: "enemy", color: "#aa0000" }];
const mountIt = (combatant: RunCombatant, props: Record<string, unknown> = {}) =>
  mount(CombatantPortrait, { props: { combatant, factions, ...props }, global: { stubs: { FocalImage } } });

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

  it("falls back to the kind's placeholder when there is no picture", () => {
    const img = mountIt({ ...druid, portrait_url: null } as RunCombatant).get("img");
    expect(img.attributes("data-has-src")).toBe("false");
    expect(img.attributes("src")).toContain("character");
  });

  it("passes the lightbox switch to the picture", () => {
    expect(mountIt(druid, { lightbox: true }).get("img").attributes("data-lightbox")).toBe("true");
  });

  it("hands the AI-art label corner to the picture", () => {
    // Bug caught: the card head losing its AI label when its picture moved to this component.
    expect(mountIt(druid, { aiBadge: "right" }).get("img").attributes("data-ai-badge")).toBe("right");
  });
});
