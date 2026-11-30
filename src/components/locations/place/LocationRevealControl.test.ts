import { describe, expect, it, vi, beforeEach } from "vitest";
import { defineComponent, h, ref, type PropType } from "vue";
import { mount } from "@vue/test-utils";
import type { RevealAdapter } from "@/lib/reveal";
import type { Location } from "@/types/location.types";

const mocks = vi.hoisted(() => ({ update: vi.fn() }));

vi.mock("@/composables/locations/useLocations", () => ({ useUpdateLocation: () => ({ mutate: mocks.update }) }));
vi.mock("@/composables/party/useActiveParty", () => ({
  useActiveParty: () => ({ data: ref([{ id: "pc-1", name: "Aela" }, { id: "pc-2", name: "Brom" }]) }),
}));

import LocationRevealControl from "./LocationRevealControl.vue";

// The real RevealControl is a popover; what this file holds is what the place writes when its adapter is driven.
const ControlStub = defineComponent({
  props: { adapter: { type: Object as PropType<RevealAdapter>, required: true } },
  setup(props) {
    return () =>
      h("div", [
        h("button", { "data-test": "tick-pc-1", onClick: () => props.adapter.toggleMember("pc-1") }),
        h("button", { "data-test": "tick-pc-2", onClick: () => props.adapter.toggleMember("pc-2") }),
        h("button", { "data-test": "whole-party", onClick: () => props.adapter.setWholeParty() }),
        h("button", { "data-test": "unshare", onClick: () => props.adapter.unshare() }),
        h("span", { "data-test": "sees-pc-2" }, String(props.adapter.isMemberVisible("pc-2"))),
      ]);
  },
});

function mountControl(over: Partial<Location> = {}) {
  const location = {
    id: "loc-1",
    name: "Keep",
    location_type: "other",
    audience: "nobody",
    audience_members: [],
    is_description_shared: false,
    is_npcs_shared: false,
    is_inventory_shared: false,
    is_map_shared: false,
    ...over,
  } as unknown as Location;
  return mount(LocationRevealControl, { props: { location }, global: { stubs: { RevealControl: ControlStub } } });
}

describe("LocationRevealControl", () => {
  beforeEach(() => mocks.update.mockReset());

  // Bug caught: ticking every character wrote today's party as a list, so a character who joined later never saw the place.
  it("ticking the last character writes the party with no member list", async () => {
    const w = mountControl({ audience: "members", audience_members: ["pc-1"] });
    await w.get('[data-test="tick-pc-2"]').trigger("click");
    expect(mocks.update).toHaveBeenCalledWith({ id: "loc-1", update: { audience: "party", audience_members: [] } });
  });

  it("names the one ticked character, and the whole party is the party itself", async () => {
    const w = mountControl();
    await w.get('[data-test="tick-pc-1"]').trigger("click");
    expect(mocks.update).toHaveBeenLastCalledWith({ id: "loc-1", update: { audience: "members", audience_members: ["pc-1"] } });
    await w.get('[data-test="whole-party"]').trigger("click");
    expect(mocks.update).toHaveBeenLastCalledWith({ id: "loc-1", update: { audience: "party", audience_members: [] } });
  });

  it("unsharing writes nobody", async () => {
    const w = mountControl({ audience: "party" });
    await w.get('[data-test="unshare"]').trigger("click");
    expect(mocks.update).toHaveBeenCalledWith({ id: "loc-1", update: { audience: "nobody", audience_members: [] } });
  });

  it("reads a party place as seen by every character though audience_members is empty", () => {
    expect(mountControl({ audience: "party", audience_members: [] }).get('[data-test="sees-pc-2"]').text()).toBe("true");
  });
});
