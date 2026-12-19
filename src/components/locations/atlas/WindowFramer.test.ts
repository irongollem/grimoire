import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppButton from "@/components/common/controls/AppButton.vue";
import type { HostRow } from "@/mapwright/public/usePlaceMap";
import type { WindowHost } from "@/mapwright/public/window";
import type { Location } from "@/types/location.types";
import WindowFramer from "./WindowFramer.vue";

const mocks = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@/composables/locations/useLocations", () => ({ useUpdateLocation: () => ({ mutateAsync: mocks.update, isPending: false }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: vi.fn(), fromError: String }) }));
vi.mock("@/mapwright/public/usePlaceMap", () => ({}));

const view = { cx: 0, cy: 0, width: 1000 };
const host = {
  id: "town", view, recipe: { maker: "town" },
  place: { name: "Harmere", map_url: "h.webp", map_pins: [{ child_location_id: "quay", x: 0.75, y: 0.5 }] },
} as unknown as WindowHost<HostRow>;
const location = { id: "quay", name: "Quay", location_type: "district", map_recipe: null } as unknown as Location;

async function keep(drag?: { clientX: number; clientY: number }) {
  const wrapper = mount(WindowFramer, { props: { location, host } });
  if (drag) {
    const board = wrapper.get(".touch-none");
    vi.spyOn(board.element, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 100, height: 100 } as DOMRect);
    await board.trigger("pointerdown", drag);
  }
  wrapper.findAllComponents(AppButton).find((b) => b.props("label") === "Keep this window")!.vm.$emit("click");
  await flushPromises();
  return mocks.update.mock.calls[0]![0].update.map_recipe.window;
}

beforeEach(() => mocks.update.mockReset().mockResolvedValue({}));

describe("WindowFramer", () => {
  it("keeps a window on the place's own pin, and nothing else of the map", async () => {
    expect(await keep()).toMatchObject({ cx: 250, cy: 0, width: 300 });
    expect(Object.keys(mocks.update.mock.calls[0]![0].update)).toEqual(["map_recipe"]);
  });

  it("follows the pointer and stays on the ancestor's sheet", async () => {
    // Bug: a frame dragged off the picture, keeping ground that was never drawn.
    expect((await keep({ clientX: 0, clientY: 50 })).cx).toBe(-350);
  });
});
