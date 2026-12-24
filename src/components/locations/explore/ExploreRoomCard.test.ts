import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import ExploreRoomCard from "./ExploreRoomCard.vue";
import type { Location } from "@/types/location.types";

const staged = vi.hoisted(() => ({ list: [] as { id: string; name: string; is_finished: boolean }[] }));
vi.mock("@/composables/encounters/useEncounters", () => ({ useEncountersByLocation: () => ({ data: ref(staged.list) }) }));

const stub = (name: string) => ({ name, props: { kind: String, id: String, compact: Boolean }, template: `<div data-testid="${name}" />` });
const stubs = {
  CanonHere: stub("CanonHere"), SiteRunRoomStack: stub("SiteRunRoomStack"), LocationStateControls: stub("LocationStateControls"),
  SiteRunBeatCard: stub("SiteRunBeatCard"), SiteRunWaysOut: stub("SiteRunWaysOut"),
  FightSetupDialog: { name: "FightSetupDialog", props: { encounterId: String }, template: "<div />" },
};
const mountCard = (room: Location | null) =>
  mount(ExploreRoomCard, { props: { siteId: "s1", room, entering: false, regions: [], doors: [], doorState: () => undefined, loot: [], campaignId: "c1", beat: null }, global: { stubs } });

describe("ExploreRoomCard", () => {
  // Bug caught: the Play screen mounting no Canon here, or for the site instead of the room the party stands in.
  it("mounts a compact Canon here for the room, not the site", () => {
    const here = mountCard({ id: "room-1", name: "The Chapel" } as Location).findComponent({ name: "CanonHere" });
    expect(here.props()).toMatchObject({ kind: "location", id: "room-1", compact: true });
  });

  // #1437: Fight here once linked to the runner's lobby, which is gone.
  it("Fight here sets the waiting fight up over the map", async () => {
    staged.list = [{ id: "e1", name: "Ghouls", is_finished: false }];
    const w = mountCard({ id: "room-1", name: "The Chapel" } as Location);
    const fight = w.findAll("button").find((b) => b.text() === "Fight here")!;
    await fight.trigger("click");
    expect(w.findComponent({ name: "FightSetupDialog" }).props("encounterId")).toBe("e1");
    staged.list = [];
  });

  // Bug (#1468): the screen never hears which door a Move used, and stands the party at another one.
  it("passes on the way out a Move used", () => {
    const w = mountCard({ id: "room-1", name: "The Chapel" } as Location);
    w.findComponent({ name: "SiteRunWaysOut" }).vm.$emit("moved", "back");
    expect(w.emitted("moved")).toEqual([["back"]]);
  });

  // Bug caught: Canon here mounted with no room, asking for clues at an empty id.
  it("mounts none while the party is in no room", () => {
    expect(mountCard(null).findComponent({ name: "CanonHere" }).exists()).toBe(false);
  });
});
