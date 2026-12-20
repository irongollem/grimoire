import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, shallowRef } from "vue";
import { useCutSession } from "@/mapwright/composables/useCutSession";
import { METRES_PER_SQUARE as M } from "@/mapwright/lib/cut/frame";

vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: String }) }));

const PRESS = { tapSlopMetres: 1, metresPerPixel: 1 };
const bitmap = () => ({ width: 8, height: 8, close: vi.fn() }) as unknown as ImageBitmap;

function session({ cutAt = async () => null }: { cutAt?: () => Promise<unknown> } = {}) {
  const replies: ((b: ImageBitmap) => void)[] = [];
  const closeUp = vi.fn(() => new Promise<ImageBitmap>((resolve) => replies.push(resolve)));
  const made = shallowRef<never[]>([]);
  const make = vi.fn();
  let ids = 0;
  let api!: ReturnType<typeof useCutSession>;
  const wrapper = mount(
    defineComponent({
      setup() {
        api = useCutSession({
          preview: { result: shallowRef(null), cutAt: cutAt as never, closeUp, hitAt: async () => null },
          pins: { made, make, chosen: shallowRef(null), remove: vi.fn() },
          parentAt: () => "p",
          nameOf: () => "Ashby",
          newId: () => `id${++ids}`,
        });
        api.cut.on.value = true;
        return () => h("div");
      },
    }),
  );
  const tap = () => {
    api.cut.begin([0, 0], PRESS);
    api.cut.end();
  };
  return { api, wrapper, replies, closeUp, tap, make };
}

const view = { cx: 1, cy: 2, width: 36 * M };

describe("useCutSession's close-up", () => {
  it("draws the whole view the card asks for (bug: the frame alone, stretched over its margin)", async () => {
    const { api, closeUp, tap } = session();
    tap();
    void api.drawCloseUp(view);
    expect(closeUp).toHaveBeenCalledWith({ cx: 1, cy: 2, squares: 36 });
  });

  it("closes a reply that a later ask overtook, and the picture it replaces (bug: an old square shown, or bitmaps piling up)", async () => {
    const { api, replies, tap } = session();
    tap();
    const [first, second, third] = [bitmap(), bitmap(), bitmap()];
    void api.drawCloseUp(view);
    void api.drawCloseUp(view);
    replies[1](second);
    replies[0](first);
    await flushPromises();
    expect(api.picture.value?.bitmap).toBe(second);
    expect(first.close).toHaveBeenCalled();
    void api.drawCloseUp(view);
    replies[2](third);
    await flushPromises();
    expect(second.close).toHaveBeenCalled();
    expect(third.close).not.toHaveBeenCalled();
  });

  it("does not take the picture from under a finger", async () => {
    const { api, replies, tap } = session();
    tap();
    const late = bitmap();
    void api.drawCloseUp(view);
    api.cut.begin([0, 0], PRESS);
    replies[0](late);
    await flushPromises();
    expect(api.picture.value).toBeNull();
    expect(late.close).toHaveBeenCalled();
  });

  it.each([
    ["the frame is dropped", (s: ReturnType<typeof session>) => s.api.cut.drop()],
    ["the tool is put away", (s: ReturnType<typeof session>) => (s.api.cut.on.value = false)],
    ["the screen is left", (s: ReturnType<typeof session>) => s.wrapper.unmount()],
  ])("closes the picture, and one still on its way, when %s", async (_why, leave) => {
    const s = session();
    s.tap();
    const [held, late] = [bitmap(), bitmap()];
    void s.api.drawCloseUp(view);
    s.replies[0](held);
    await flushPromises();
    void s.api.drawCloseUp(view);
    leave(s);
    await flushPromises();
    s.replies[1](late);
    await flushPromises();
    expect(held.close).toHaveBeenCalled();
    expect(late.close).toHaveBeenCalled();
    expect(s.api.picture.value).toBeNull();
  });
});

describe("useCutSession's rooms", () => {
  const square = (x: number, y: number, side: number) => [[x, y], [x + side, y], [x + side, y + side], [x, y + side]];

  it("offers only buildings with a whole cell inside the square (bug: a sliver at the edge offered as a room of nothing)", async () => {
    const buildings = [
      { id: "in", name: "House", rings: [square(1, 1, 2)] },
      // Over the edge by less than half a cell.
      { id: "sliver", name: "House", rings: [square(11.6, 1, 2)] },
      { id: "outside", name: "House", rings: [square(-5, -5, 2)] },
      // Too thin to hold a cell's centre.
      { id: "thin", name: "House", rings: [square(4.6, 4.6, 0.8)] },
      { id: "half", name: "Mill", rings: [square(-3, 2, 4)] },
    ];
    const { api } = session({ cutAt: async () => ({ cut: { size: 12, buildings } }) });
    const offered = await api.buildingsAt({ cx: 0, cy: 0, squares: 12 });
    expect(offered?.map((b) => b.id)).toEqual(["in", "half"]);
    // Its number is written on the part inside the square.
    expect(offered?.[1].at[0]).toBe(0.5);
  });

  it("lists landmarks first, each group in the town's order (bug: the named buildings below forty houses)", async () => {
    const at = (id: string, x: number, landmark?: true) => ({ id, name: id, rings: [[[x, 0], [x + 2, 0], [x + 2, 2], [x, 2]]], landmark });
    const buildings = [at("h1", 0), at("hall", 2, true), at("h2", 4), at("temple", 6, true)];
    const { api } = session({ cutAt: async () => ({ cut: { size: 12, buildings } }) });
    const offered = await api.buildingsAt({ cx: 0, cy: 0, squares: 12 });
    expect(offered?.map((b) => b.id)).toEqual(["hall", "temple", "h1", "h2"]);
  });

  it("gives each picked building its own ids as a room of the cut (bug: rooms sharing an id, or lost on the way)", () => {
    const { api, make } = session();
    const picked = [
      { buildingId: "a", name: "House 1" },
      { buildingId: "b", name: "Mill" },
    ];
    api.make({ name: "Mill Lane", location_type: "wilds", frame: { cx: 0, cy: 0, squares: 12 }, rooms: picked });
    const place = make.mock.calls[0][0];
    expect(place.cut.rooms).toMatchObject(picked);
    const ids = place.cut.rooms.flatMap((room: { id: string; regionId: string }) => [room.id, room.regionId]);
    expect(new Set([...ids, place.id, place.cut.mapId]).size).toBe(6);
  });
});
