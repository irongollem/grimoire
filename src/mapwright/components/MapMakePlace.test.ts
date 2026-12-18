import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import MapMakePlace from "@/mapwright/components/MapMakePlace.vue";
import type { PlaceTarget } from "@/mapwright/lib/place/madePlace";

vi.mock("@/lib/utils", async (load) => {
  let seed = 0;
  return { ...(await load<typeof import("@/lib/utils")>()), randomSeed: () => ++seed };
});

const house: PlaceTarget = { kind: "house", id: "b1", landmark: null, name: null, at: [0, 0], rings: [] };
const temple: PlaceTarget = { kind: "landmark", id: "l1", landmark: "temple", name: "St Edda's", at: [0, 0], rings: [] };

async function card(target: PlaceTarget) {
  const wrapper = mount(MapMakePlace, {
    props: { target, sheet: null, view: { cx: 0, cy: 0, width: 1600 }, picture: 1, parentName: "Wickhollow" },
  });
  await flushPromises();
  const name = () => wrapper.get<HTMLInputElement>("#make-place-name").element.value;
  const press = (label: string) => wrapper.findAll("button").find((button) => button.text() === label)!.trigger("click");
  const made = () => wrapper.emitted("make")?.[0]?.[0];
  return { wrapper, name, press, made };
}

describe("the make-a-place card", () => {
  it("starts a landmark with the name printed beside it, whatever kind is picked", async () => {
    const { name, press } = await card(temple);
    expect(name()).toBe("St Edda's");
    await press("Tavern");
    expect(name()).toBe("St Edda's");
  });

  it("rolls a house a name that follows the kind, but never over one the DM typed", async () => {
    const { wrapper, name, press } = await card(house);
    const first = name();
    expect(first).not.toBe("");
    await press("Tavern");
    expect(name()).not.toBe(first);
    await wrapper.get("#make-place-name").setValue("Mum's");
    await press("Inn");
    expect(name()).toBe("Mum's");
  });

  it("sends the year it has stood since, and none for an empty box", async () => {
    const empty = await card(temple);
    await empty.press("Make it a place");
    expect(empty.made()).toEqual({ name: "St Edda's", location_type: "building", era_start: null });
    const dated = await card(temple);
    await dated.wrapper.get("#make-place-since").setValue("1488");
    await dated.press("Make it a place");
    expect(dated.made()).toMatchObject({ era_start: 1488 });
  });

  it("holds a year the database cannot take to the farthest it can (bug: the whole Keep failing)", async () => {
    const { wrapper, press, made } = await card(temple);
    await wrapper.get("#make-place-since").setValue("99999999999");
    expect(wrapper.get<HTMLInputElement>("#make-place-since").element.value).toBe("1000000");
    await press("Make it a place");
    expect(made()).toMatchObject({ era_start: 1000000 });
  });

  it("will not make a place with a blank name", async () => {
    const { wrapper, press, made } = await card(temple);
    await wrapper.get("#make-place-name").setValue("   ");
    await press("Make it a place");
    expect(made()).toBeUndefined();
  });

  it("starts over for another building", async () => {
    // Bug: the last building's typed name and year carried onto its neighbour.
    const { wrapper, name, press } = await card(temple);
    await press("Tavern");
    await wrapper.get("#make-place-since").setValue("1488");
    await wrapper.setProps({ target: { ...temple, id: "l2", name: "Keep" } });
    await flushPromises();
    expect(name()).toBe("Keep");
    expect(wrapper.get<HTMLInputElement>("#make-place-since").element.value).toBe("");
    expect(wrapper.get('[aria-pressed="true"]').text()).toBe("Building");
  });
});
