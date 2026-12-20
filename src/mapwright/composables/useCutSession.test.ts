import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, shallowRef } from "vue";
import { useCutSession } from "@/mapwright/composables/useCutSession";
import { METRES_PER_SQUARE as M } from "@/mapwright/lib/cut/frame";

vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: String }) }));

const PRESS = { tapSlopMetres: 1, metresPerPixel: 1 };
const bitmap = () => ({ width: 8, height: 8, close: vi.fn() }) as unknown as ImageBitmap;

function session() {
  const replies: ((b: ImageBitmap) => void)[] = [];
  const closeUp = vi.fn(() => new Promise<ImageBitmap>((resolve) => replies.push(resolve)));
  const made = shallowRef<never[]>([]);
  let api!: ReturnType<typeof useCutSession>;
  const wrapper = mount(
    defineComponent({
      setup() {
        api = useCutSession({
          preview: { result: shallowRef(null), cutAt: async () => null, closeUp, hitAt: async () => null },
          pins: { made, make: vi.fn(), chosen: shallowRef(null), remove: vi.fn() },
          parentAt: () => "p",
          nameOf: () => "Ashby",
          newId: () => "n",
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
  return { api, wrapper, replies, closeUp, tap };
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
