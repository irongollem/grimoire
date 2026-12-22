// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const draw = vi.hoisted(() => ({
  spaces: vi.fn(), lit: vi.fn(), litWay: vi.fn(), ways: vi.fn(), zones: vi.fn(), grid: vi.fn(), fog: vi.fn(),
}));
vi.mock("@/lib/locations/planCanvas", () => ({
  drawSpacesPass: draw.spaces, drawLitSpacePass: draw.lit, drawLitWayPass: draw.litWay, drawWaysPass: draw.ways,
  drawZonesPass: draw.zones, drawGridPass: draw.grid, drawFogPass: draw.fog,
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import MapRegionsLayer from "./MapRegionsLayer.vue";

const region = { id: "r1", region_role: "space", space_location_id: "nave", cells: ["0,0"], vertices: null };
const props = {
  regions: [region] as never,
  calibration: { cells_per_image_width: 10, origin_x_pct: 0, origin_y_pct: 0 },
  imageNaturalWidth: 1000,
  imageNaturalHeight: 1000,
  mode: "browse" as const,
  toImageFraction: () => ({ x: 0, y: 0 }),
};

beforeEach(() => {
  Object.values(draw).forEach((f) => f.mockReset());
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ clearRect: vi.fn() } as never);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

describe("MapRegionsLayer's lit room (#1460, frames 06 and 27)", () => {
  // The overlay draws when something it reads changes after mounting, as it does once the image has loaded.
  async function litWith(showSpaces: boolean, litRoomId: string | null) {
    const w = mount(MapRegionsLayer, { props: { ...props, showSpaces } });
    draw.spaces.mockClear();
    draw.lit.mockClear();
    await w.setProps({ litRoomId, showZones: true });
    await w.vm.$nextTick();
  }

  // Bug: the lit room vanishing with the Spaces layer, so "the room this place is" reads as no room at all.
  it("lights the room alone when the Spaces layer is off, and leaves it to the spaces pass when on", async () => {
    await litWith(false, "nave");
    expect(draw.spaces).not.toHaveBeenCalled();
    expect(draw.lit).toHaveBeenCalledWith(expect.anything(), expect.anything(), props.regions, "nave", expect.anything());

    await litWith(true, "nave");
    expect(draw.spaces).toHaveBeenCalledTimes(1);
    expect(draw.lit).not.toHaveBeenCalled();
  });

  // Bug: a lit pass drawn for no room, over a bare picture.
  it("draws no lit pass when no room is lit", async () => {
    await litWith(false, null);
    expect(draw.lit).not.toHaveBeenCalled();
  });
});
