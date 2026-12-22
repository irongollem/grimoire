import { mount, RouterLinkStub } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppButton from "@/components/common/controls/AppButton.vue";
import SiteRoomCard from "./SiteRoomCard.vue";

const mocks = vi.hoisted(() => ({
  facts: {} as Record<string, boolean>,
  encounters: [] as { id: string; name: string; is_finished: boolean }[],
}));

vi.mock("@/composables/locations/useLocationState", () => ({
  useLocationStateForRooms: () => ({
    stateOf: (_id: string, fact: string) => (fact in mocks.facts ? { value: mocks.facts[fact] } : undefined),
  }),
}));
vi.mock("@/composables/encounters/useEncounters", () => ({
  useEncountersByLocation: () => ({ data: ref(mocks.encounters) }),
}));

const mountCard = () =>
  mount(SiteRoomCard, { props: { room: { id: "r1", name: "The flooded shaft" } }, global: { stubs: { RouterLink: RouterLinkStub, FightSetupDialog: true } } });
const button = (w: ReturnType<typeof mountCard>, label: string) =>
  w.findAllComponents(AppButton).find((b) => b.props("label") === label);

beforeEach(() => {
  mocks.facts = {};
  mocks.encounters = [];
});

// #1125 frame 03: clicking a room shows its card; the dive into the room is a button on it.
describe("SiteRoomCard", () => {
  it("opens the room only when asked, with its id", () => {
    const w = mountCard();
    button(w, "Open the room")!.vm.$emit("click");
    expect(w.emitted("open")).toEqual([["r1"]]);
  });

  it("chips only the facts the party has asserted true", () => {
    mocks.facts = { cleared: true, looted: false };
    const text = mountCard().text();
    expect(text).toContain("cleared");
    expect(text).not.toContain("looted");
    expect(text).not.toContain("explored");
  });

  // Frame 06: an explored room that is not cleared says so; one nobody has looked at says nothing.
  it("chips 'not cleared' beside 'explored', and nothing for an unexplored room", () => {
    mocks.facts = { explored: true };
    expect(mountCard().findAll("li").map((li) => li.text())).toEqual(["explored", "not cleared"]);
    mocks.facts = { explored: false, cleared: false };
    expect(mountCard().find("ul").exists()).toBe(false);
  });

  it("does not call a cleared room 'not cleared'", () => {
    mocks.facts = { explored: true, cleared: true };
    expect(mountCard().text()).not.toContain("not cleared");
  });

  // Frame 06: with a fight staged it is the one live button; without one, Open the room stays primary.
  it("makes Fight here live and Open the room outline only when a fight is staged", () => {
    expect(button(mountCard(), "Open the room")!.props("variant")).toBe("primary");
    mocks.encounters = [{ id: "e1", name: "Drowned guards", is_finished: false }];
    const w = mountCard();
    expect(button(w, "Fight here")!.props("variant")).toBe("live");
    expect(button(w, "Open the room")!.props("variant")).toBe("outline");
  });

  it("Fight here sets up the staged encounter that has not been fought, without leaving the map", async () => {
    mocks.encounters = [
      { id: "done", name: "Old ambush", is_finished: true },
      { id: "e1", name: "Drowned guards", is_finished: false },
    ];
    const w = mountCard();
    button(w, "Fight here")!.vm.$emit("click");
    expect(button(w, "Fight here")!.props("to")).toBeUndefined();
    await w.vm.$nextTick();
    expect(w.findComponent({ name: "FightSetupDialog" }).props("encounterId")).toBe("e1");
  });

  it("offers no Fight here when every staged encounter is finished, or none is", () => {
    expect(button(mountCard(), "Fight here")).toBeUndefined();
    mocks.encounters = [{ id: "done", name: "Old ambush", is_finished: true }];
    expect(button(mountCard(), "Fight here")).toBeUndefined();
  });

  it("closes", () => {
    const w = mountCard();
    w.findAllComponents(AppButton).find((b) => b.props("ariaLabel") === "Close room card")!.vm.$emit("click");
    expect(w.emitted("close")).toHaveLength(1);
  });
});
