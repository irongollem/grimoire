import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AtlasMapMore from "./AtlasMapMore.vue";
import { mapToolsFor } from "@/lib/locations/mapTools";

const mocks = vi.hoisted(() => ({ setPicture: vi.fn() }));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/locations/useLocations", () => ({
  useUpdateLocation: () => ({ mutateAsync: vi.fn() }),
  useAllLocations: () => ({ data: ref([]) }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: String }) }));
vi.mock("@/composables/locations/usePlacePicture", () => ({
  usePlacePicture: () => ({ busy: ref(false), setPicture: mocks.setPicture, removePicture: vi.fn(), setBattleMap: vi.fn() }),
}));

const location = {
  id: "t", location_type: "tavern", map_url: "https://x/p.png", map_motion: null, is_battle_map: false,
  map_layer_url: null, source_map_id: null, plan_size: null, map_recipe: null,
};
const own = mapToolsFor({ measure: true, grid: true, pins: true });

type Props = Partial<InstanceType<typeof AtlasMapMore>["$props"]>;
let wrapper: ReturnType<typeof mountMore> | null = null;
function mountMore(props: Props = {}) {
  const w = mount(AtlasMapMore, { props: { tools: own, menuFor: location as never, ...props }, attachTo: document.body });
  wrapper = w;
  return w;
}
const items = () => [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const item = (label: string) => items().find((b) => b.textContent?.includes(label));
const open = async (w: ReturnType<typeof mountMore>) => {
  await w.get('button[aria-haspopup="menu"]').trigger("click");
  await flushPromises();
};
// The image menu is a chunk of its own, so it lands when its import does: later than one flush on a busy machine.
const openImagePage = async () => {
  item("Map image")!.click();
  await vi.waitFor(() => expect(item("Replace image")).toBeDefined(), { timeout: 4000, interval: 10 });
};

beforeEach(() => mocks.setPicture.mockReset());
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  document.body.innerHTML = "";
});

describe("AtlasMapMore (frame 30)", () => {
  // Bug: a button with an empty list behind it where the map has no tool.
  it("is not drawn for a map with nothing behind it", () => {
    const w = mountMore({ tools: [], menuFor: null });
    expect(w.find("button").exists()).toBe(false);
  });

  it("lists the tools it is given, then Map image", async () => {
    await open(mountMore());
    expect(items().map((b) => b.textContent!.trim())).toEqual(["Measure", "Line up the grid", "Place pins", "Map image"]);
  });

  // Bug: tapping the tool already on leaving it on, so the only way out is Esc (which a phone has not).
  it("turns a tool on, and off again by tapping it again, closing the list each time", async () => {
    const w = mountMore();
    await open(w);
    item("Measure")!.click();
    await flushPromises();
    expect(w.emitted("update:tool")).toEqual([["measure"]]);
    expect(items()).toHaveLength(0);
    await w.setProps({ tool: "measure" });
    await open(w);
    item("Measure")!.click();
    expect(w.emitted("update:tool")?.at(-1)).toEqual([null]);
  });

  // Bug: the list always opening on the image page after it was used once.
  it("opens on its tools each time, and 'Map image' turns the page to the image menu with a way back", async () => {
    const w = mountMore();
    await open(w);
    await openImagePage();
    expect(item("Measure")).toBeUndefined();
    item("Map tools")!.click();
    await flushPromises();
    expect(item("Measure")).toBeDefined();
    await openImagePage();
    await w.get('button[aria-haspopup="menu"]').trigger("click");
    await w.get('button[aria-haspopup="menu"]').trigger("click");
    await flushPromises();
    expect(item("Measure")).toBeDefined();
  });

  // Bug: the picture picked in the phone's list lost, because closing the list took the file input with it.
  it("replaces the picture with the file chosen from the image page, then closes", async () => {
    const w = mountMore();
    await open(w);
    await openImagePage();
    const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
    const click = vi.spyOn(input, "click");
    item("Replace image")!.click();
    await flushPromises();
    expect(click).toHaveBeenCalled();
    // The list is still up while the picker is, so the input still exists to hear `change`.
    expect(item("Replace image")).toBeDefined();
    const file = new File(["x"], "map.png", { type: "image/png" });
    Object.defineProperty(input, "files", { value: [file] });
    input.dispatchEvent(new Event("change"));
    await flushPromises();
    expect(mocks.setPicture).toHaveBeenCalledWith(file);
    expect(items()).toHaveLength(0);
  });

  it("brings back the put-away 'no map of its own' offer", async () => {
    const w = mountMore({ tools: [], menuFor: null, noOwnMap: true });
    await open(w);
    item("No own map")!.click();
    expect(w.emitted("reopenOffer")).toHaveLength(1);
  });
});
