import { describe, it, expect } from "vitest";
import {
  drawDoorToolHoverPass,
  drawFogPass,
  drawGridPass,
  drawLitSpacePass,
  drawLitWayPass,
  drawPenOverlay,
  drawSpacesPass,
  drawTemplatePreview,
  drawWaysPass,
  drawZonesPass,
  regionFillColor,
  type RenderGeometry,
} from "./planCanvas";
import type { CellKey } from "@/types/dungeonMap.types";
import type { GridCalibration } from "@/types/location.types";
import type { LocationMapRegion } from "@/types/locationMapRegion.types";

// A minimal, call-recording stand-in for CanvasRenderingContext2D — every
// draw pass in this module is `(ctx, geometry, data) => void` with no other
// side channel, so recording exactly the calls a real 2D context would see
// is enough to assert what each pass drew without a real canvas (absent in
// the test DOM, same reason `canAnimate` exists for Web Animations).
function createRecordingCtx(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const ctx = {} as CanvasRenderingContext2D;

  const round = (v: unknown): unknown => (typeof v === "number" ? Math.round(v * 100) / 100 : v);

  for (const prop of ["fillStyle", "strokeStyle", "lineWidth", "lineCap", "font", "textAlign", "textBaseline"] as const) {
    let value: unknown;
    Object.defineProperty(ctx, prop, {
      get: () => value,
      set: (v: unknown) => {
        value = v;
        calls.push(`${prop}=${v}`);
      },
    });
  }

  for (const method of ["fillRect", "strokeRect", "beginPath", "arc", "moveTo", "lineTo", "closePath", "stroke", "fill", "setLineDash", "fillText", "save", "restore", "clip"] as const) {
    (ctx as unknown as Record<string, (...args: unknown[]) => void>)[method] = (...args: unknown[]) => {
      calls.push(`${method}(${args.map(round).join(",")})`);
    };
  }

  return { ctx, calls };
}

/** Grid point to canvas pixel for GEOMETRY below: four cells across a 400px canvas, so one cell is 100px. */
const POINT = (p: readonly [number, number]): { x: number; y: number } => ({ x: p[0] * 100, y: p[1] * 100 });

const CALIBRATION: GridCalibration = {
  cells_per_image_width: 4,
  origin_x_pct: 0,
  origin_y_pct: 0,
  origin_cell_x: 0,
  origin_cell_y: 0,
};

const GEOMETRY: RenderGeometry = {
  calibration: CALIBRATION,
  imageWidth: 100,
  imageHeight: 100,
  canvasWidth: 400,
  canvasHeight: 400,
};

function makeRegion(overrides: Partial<LocationMapRegion>): LocationMapRegion {
  return {
    id: "region-1",
    user_id: "user-1",
    site_location_id: "site-1",
    space_location_id: null,
    cells: [],
    label: null,
    sort_order: null,
    region_role: "space",
    zone_kind: null,
    zone_payload: {},
    derived_from: "floodfill",
    cell_signature: null,
    vertices: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

const identityPointToCanvas = (p: readonly [number, number]): { x: number; y: number } => ({ x: p[0], y: p[1] });

describe("drawGridPass", () => {
  it("draws a full grid for a valid calibration", () => {
    const { ctx, calls } = createRecordingCtx();
    drawGridPass(ctx, GEOMETRY);
    // cells_per_image_width=4 on a square image → 4 cols, 4 rows → 5 vertical + 5 horizontal lines.
    expect(calls.filter((c) => c.startsWith("moveTo"))).toHaveLength(10);
    expect(calls.filter((c) => c.startsWith("lineTo"))).toHaveLength(10);
    expect(calls).toContain("stroke()");
  });

  it("draws nothing for a degenerate calibration", () => {
    const { ctx, calls } = createRecordingCtx();
    drawGridPass(ctx, { ...GEOMETRY, calibration: { ...CALIBRATION, cells_per_image_width: 0 } });
    expect(calls).toHaveLength(0);
  });
});

describe("regionFillColor", () => {
  it("reads bound/unbound/active in browse mode", () => {
    const opts = { mode: "browse" as const, activeRegionId: "active", partyRoomId: null, reachableRoomIds: null };
    expect(regionFillColor(makeRegion({ id: "active" }), opts)).toBe("rgba(96, 165, 250, 0.45)");
    expect(regionFillColor(makeRegion({ id: "bound", space_location_id: "room-1" }), opts)).toBe("rgba(74, 222, 128, 0.28)");
    expect(regionFillColor(makeRegion({ id: "unbound" }), opts)).toBe("rgba(251, 191, 36, 0.28)");
  });

  it("never confuses null-party with an untraced region in run mode", () => {
    const opts = { mode: "run" as const, activeRegionId: null, partyRoomId: null, reachableRoomIds: null };
    // Both `partyRoomId` and an unbound region's `space_location_id` are null —
    // that must read as "not the party", not as a match.
    expect(regionFillColor(makeRegion({ space_location_id: null }), opts)).toBe("rgba(255, 255, 255, 0.04)");
  });

  it("in run mode: the party's room is blue, a reachable room green, an unreachable one grey", () => {
    const base = { mode: "run" as const, activeRegionId: null, partyRoomId: "here", reachableRoomIds: new Set(["here", "next"]) };
    expect(regionFillColor(makeRegion({ space_location_id: "here" }), base)).toBe("rgba(96, 165, 250, 0.55)");
    expect(regionFillColor(makeRegion({ space_location_id: "next" }), base)).toBe("rgba(74, 222, 128, 0.28)");
    expect(regionFillColor(makeRegion({ space_location_id: "far" }), base)).toBe("rgba(120, 113, 108, 0.35)");
  });

  it("in run mode with no reachability set, every traced room counts as reachable", () => {
    const base = { mode: "run" as const, activeRegionId: null, partyRoomId: "here", reachableRoomIds: null };
    expect(regionFillColor(makeRegion({ space_location_id: "far" }), base)).toBe("rgba(74, 222, 128, 0.28)");
  });

  it("shades a bound space by its room facts in browse mode (#868 frame 01)", () => {
    const opts = { mode: "browse" as const, activeRegionId: null, partyRoomId: null, reachableRoomIds: null };
    const region = makeRegion({ space_location_id: "room-1" });
    expect(regionFillColor(region, { ...opts, roomState: new Map([["room-1", { explored: false, cleared: true, looted: true }]]) })).toBe(
      "rgba(167, 139, 250, 0.34)",
    );
    expect(regionFillColor(region, { ...opts, roomState: new Map([["room-1", { explored: false, cleared: true, looted: false }]]) })).toBe(
      "rgba(74, 222, 128, 0.32)",
    );
    expect(regionFillColor(region, { ...opts, roomState: new Map([["room-1", { explored: false, cleared: false, looted: true }]]) })).toBe(
      "rgba(217, 158, 44, 0.32)",
    );
    expect(regionFillColor(region, { ...opts, roomState: new Map([["room-1", { explored: true, cleared: false, looted: false }]]) })).toBe(
      "rgba(148, 163, 184, 0.28)",
    );
  });

  it("falls back to the plain bound green when the room has no facts yet", () => {
    const opts = { mode: "browse" as const, activeRegionId: null, partyRoomId: null, reachableRoomIds: null };
    const region = makeRegion({ space_location_id: "room-1" });
    expect(regionFillColor(region, opts)).toBe("rgba(74, 222, 128, 0.28)");
    expect(regionFillColor(region, { ...opts, roomState: new Map() })).toBe("rgba(74, 222, 128, 0.28)");
  });

  it("keeps the active-selection blue over any room facts", () => {
    const opts = { mode: "browse" as const, activeRegionId: "active", partyRoomId: null, reachableRoomIds: null };
    const region = makeRegion({ id: "active", space_location_id: "room-1" });
    expect(regionFillColor(region, { ...opts, roomState: new Map([["room-1", { explored: true, cleared: true, looted: true }]]) })).toBe(
      "rgba(96, 165, 250, 0.45)",
    );
  });
});

describe("drawSpacesPass", () => {
  const opts = { mode: "browse" as const, activeRegionId: null, partyRoomId: null, reachableRoomIds: null };

  it("fills every cell of a two-cell region and stops there when unhighlighted", () => {
    const { ctx, calls } = createRecordingCtx();
    const region = makeRegion({ cells: ["0,0", "1,0"] });
    drawSpacesPass(ctx, GEOMETRY, [region], opts, identityPointToCanvas);
    expect(calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(2);
    expect(calls.filter((c) => c.startsWith("strokeRect"))).toHaveLength(0);
  });

  it("strokes a highlight box per cell for the active region", () => {
    const { ctx, calls } = createRecordingCtx();
    const region = makeRegion({ id: "active", cells: ["0,0", "1,0"] });
    drawSpacesPass(ctx, GEOMETRY, [region], { ...opts, activeRegionId: "active" }, identityPointToCanvas);
    expect(calls.filter((c) => c.startsWith("strokeRect"))).toHaveLength(2);
  });

  // #1460, frames 06 and 27: the room the Atlas lights is gold on the plan, whichever room it is.
  const GOLD = "strokeStyle=rgba(234, 179, 8, 1)";
  it("lights only the region bound to the lit space (bug: every room lit, or the lit id matched against the region's own id)", () => {
    const lit = createRecordingCtx();
    const here = makeRegion({ id: "r-here", space_location_id: "here", cells: ["0,0"] });
    const away = makeRegion({ id: "r-away", space_location_id: "away", cells: ["1,0", "2,0"] });
    drawSpacesPass(lit.ctx, GEOMETRY, [here, away], { ...opts, litSpaceId: "here" }, identityPointToCanvas);
    expect(lit.calls).toContain(GOLD);
    // Two rooms but one lit: one gold box (the lit region's one cell), not three.
    expect(lit.calls.filter((c) => c.startsWith("strokeRect"))).toHaveLength(1);
  });

  // Bug: with the Spaces layer off, "the room this place is" vanishing from the plan along with every room's fill.
  it("lights the lit room alone, and only that one, when the rooms' own fills are not drawn", () => {
    const lit = createRecordingCtx();
    const here = makeRegion({ id: "r-here", space_location_id: "here", cells: ["0,0"] });
    const away = makeRegion({ id: "r-away", space_location_id: "away", cells: ["1,0", "2,0"] });
    drawLitSpacePass(lit.ctx, GEOMETRY, [here, away], "here", identityPointToCanvas);
    expect(lit.calls).toContain(GOLD);
    expect(lit.calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(1);
    const none = createRecordingCtx();
    drawLitSpacePass(none.ctx, GEOMETRY, [away], "stranger", identityPointToCanvas);
    expect(none.calls).toEqual([]);
  });

  it("lights nothing when no space is lit", () => {
    const { ctx, calls } = createRecordingCtx();
    drawSpacesPass(ctx, GEOMETRY, [makeRegion({ space_location_id: "here", cells: ["0,0"] })], opts, identityPointToCanvas);
    expect(calls).not.toContain(GOLD);
  });

  it("draws the pen-traced polygon outline over a region with vertices", () => {
    const { ctx, calls } = createRecordingCtx();
    const region = makeRegion({
      cells: ["0,0"],
      vertices: [
        [0, 0],
        [2, 0],
        [1, 2],
      ],
    });
    drawSpacesPass(ctx, GEOMETRY, [region], opts, identityPointToCanvas);
    expect(calls).toContain("strokeStyle=rgba(74, 222, 128, 0.8)");
    // One closed path for the fill, one for the outline stroke.
    expect(calls.filter((c) => c.startsWith("closePath"))).toHaveLength(2);
  });

  it("draws an in-flight stroke's cells instead of the region's own", () => {
    const { ctx, calls } = createRecordingCtx();
    const region = makeRegion({ cells: ["0,0"] });
    const overrides = new Map<string, readonly CellKey[]>([[region.id, ["0,0", "1,0", "2,0"]]]);
    drawSpacesPass(ctx, GEOMETRY, [region], opts, identityPointToCanvas, overrides);
    expect(calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(3);
  });

  it("in run mode, outlines only the party's room", () => {
    const { ctx, calls } = createRecordingCtx();
    const here = makeRegion({ id: "r-here", space_location_id: "here", cells: ["0,0"] });
    const away = makeRegion({ id: "r-away", space_location_id: "away", cells: ["1,0"] });
    drawSpacesPass(
      ctx,
      GEOMETRY,
      [here, away],
      { mode: "run", activeRegionId: null, partyRoomId: "here", reachableRoomIds: null },
      identityPointToCanvas,
    );
    expect(calls.filter((c) => c.startsWith("strokeRect"))).toHaveLength(1);
  });

  it("skips zone regions entirely", () => {
    const { ctx, calls } = createRecordingCtx();
    const zone = makeRegion({ region_role: "zone", zone_kind: "hazard", cells: ["0,0"] });
    drawSpacesPass(ctx, GEOMETRY, [zone], opts, identityPointToCanvas);
    expect(calls).toHaveLength(0);
  });
});

describe("drawZonesPass", () => {
  it("fills, dashes, and labels a zone", () => {
    const { ctx, calls } = createRecordingCtx();
    const zone = makeRegion({ region_role: "zone", zone_kind: "hazard", cells: ["0,0", "1,0"], label: "Ash" });
    drawZonesPass(ctx, GEOMETRY, [zone], null, 1, POINT);
    expect(calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(2);
    // Dashed stroke set, then cleared.
    expect(calls.some((c) => c.startsWith("setLineDash(7,5)"))).toBe(true);
    expect(calls.some((c) => c.startsWith("setLineDash()"))).toBe(true);
    expect(calls.some((c) => c.startsWith("fillText(ASH"))).toBe(true);
  });

  it("labels a zone with its kind when it has no label of its own, and skips a zone with no kind", () => {
    const { ctx, calls } = createRecordingCtx();
    drawZonesPass(
      ctx,
      GEOMETRY,
      [
        makeRegion({ id: "z1", region_role: "zone", zone_kind: "hazard", cells: ["0,0"] }),
        makeRegion({ id: "z2", region_role: "zone", zone_kind: null, cells: ["1,0"] }),
      ],
      null,
      1,
      POINT,
    );
    expect(calls.some((c) => c.startsWith("fillText(HAZARD"))).toBe(true);
    expect(calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(1);
  });

  it("adds the active-region highlight box on top", () => {
    const { ctx, calls } = createRecordingCtx();
    const zone = makeRegion({ id: "z1", region_role: "zone", zone_kind: "hazard", cells: ["0,0"] });
    drawZonesPass(ctx, GEOMETRY, [zone], "z1", 1, POINT);
    expect(calls).toContain("strokeStyle=rgba(96, 165, 250, 0.9)");
  });

  it("highlights only the active zone, not the others", () => {
    const { ctx, calls } = createRecordingCtx();
    drawZonesPass(
      ctx,
      GEOMETRY,
      [
        makeRegion({ id: "z1", region_role: "zone", zone_kind: "hazard", cells: ["0,0"] }),
        makeRegion({ id: "z2", region_role: "zone", zone_kind: "hazard", cells: ["1,0"] }),
      ],
      "z1",
      1,
      POINT,
    );
    // Each zone's own dashed box (2) plus one highlight box on z1 (1).
    expect(calls.filter((c) => c.startsWith("strokeRect"))).toHaveLength(3);
  });
});

describe("drawLitWayPass", () => {
  it("draws a heavier gold bar over the way, and nothing for a way with no edge on the plan", () => {
    const placed = createRecordingCtx();
    const way = { edge_key: "0,0:N", segment: null, door_kind: "door" as const, starts_locked: false, is_secret: false, to_location_id: "room-b" };
    drawLitWayPass(placed.ctx, GEOMETRY, way, identityPointToCanvas);
    expect(placed.calls).toContain("strokeStyle=rgba(234, 179, 8, 1)");
    expect(placed.calls).toContain("stroke()");
    // A door is a few pixels on a zoomed-out plan, so a ring around it is what the eye finds.
    expect(placed.calls.filter((c) => c.startsWith("arc("))).toHaveLength(1);
    const unplaced = createRecordingCtx();
    drawLitWayPass(unplaced.ctx, GEOMETRY, { ...way, edge_key: null }, identityPointToCanvas);
    expect(unplaced.calls).not.toContain("stroke()");
    expect(unplaced.calls.some((c) => c.startsWith("arc("))).toBe(false);
  });
});

describe("drawWaysPass", () => {
  it("draws a bar across a plain door's edge", () => {
    const { ctx, calls } = createRecordingCtx();
    drawWaysPass(
      ctx,
      GEOMETRY,
      [{ edge_key: "0,0:N", segment: null, door_kind: "door", starts_locked: false, is_secret: false, to_location_id: "room-b" }],
      identityPointToCanvas,
    );
    expect(calls).toContain("strokeStyle=#e7d9bd");
    expect(calls.filter((c) => c.startsWith("moveTo"))).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith("lineTo"))).toHaveLength(1);
    expect(calls).toContain("stroke()");
  });

  it("prioritises secret over locked over arch in colour, and dashes only the secret bar", () => {
    const { ctx, calls } = createRecordingCtx();
    drawWaysPass(
      ctx,
      GEOMETRY,
      [{ edge_key: "0,0:N", segment: null, door_kind: "arch", starts_locked: true, is_secret: true, to_location_id: "room-b" }],
      identityPointToCanvas,
    );
    expect(calls).toContain("strokeStyle=#a78bfa");
    expect(calls.some((c) => c.startsWith("setLineDash(") && c !== "setLineDash()")).toBe(true);
  });

  it("colours a locked door gold and an arch in the muted stone", () => {
    const locked = createRecordingCtx();
    drawWaysPass(
      locked.ctx,
      GEOMETRY,
      [{ edge_key: "0,0:N", segment: null, door_kind: "door", starts_locked: true, is_secret: false, to_location_id: "room-b" }],
      identityPointToCanvas,
    );
    expect(locked.calls).toContain("strokeStyle=#fbbf24");
    const arch = createRecordingCtx();
    drawWaysPass(
      arch.ctx,
      GEOMETRY,
      [{ edge_key: "0,0:N", segment: null, door_kind: "arch", starts_locked: false, is_secret: false, to_location_id: "room-b" }],
      identityPointToCanvas,
    );
    expect(arch.calls).toContain("strokeStyle=#6b5c47");
  });

  it("draws nothing when the calibration leaves no cell width", () => {
    const { ctx, calls } = createRecordingCtx();
    drawWaysPass(
      ctx,
      { ...GEOMETRY, calibration: { ...CALIBRATION, cells_per_image_width: 0 } },
      [{ edge_key: "0,0:N", segment: null, door_kind: "door", starts_locked: false, is_secret: false, to_location_id: "room-b" }],
      identityPointToCanvas,
    );
    expect(calls).toHaveLength(0);
  });

  // Line (0,0)-(2,2) has unit direction (0.7071, 0.7071); the 0.05 inset moves
  // each end 0.0354 along it, so on the 100px-per-cell POINT scale it runs
  // from (3.54, 3.54) to (196.46, 196.46). identityPointToCanvas is 1px per
  // cell, so scale the expectation to that: (0.04, 0.04) to (1.96, 1.96).
  it("draws a wall-uuid way along its own stored line, not along a grid edge", () => {
    const { ctx, calls } = createRecordingCtx();
    drawWaysPass(
      ctx,
      GEOMETRY,
      [
        {
          edge_key: "6f1c2d3e-0000-4000-8000-000000000001",
          segment: [
            [0, 0],
            [2, 2],
          ],
          door_kind: "door",
          starts_locked: false,
          is_secret: false,
          to_location_id: "room-b",
        },
      ],
      identityPointToCanvas,
    );
    expect(calls).toContain("moveTo(0.04,0.04)");
    expect(calls).toContain("lineTo(1.96,1.96)");
  });

  it("skips a wall-uuid way whose line is missing instead of drawing at NaN", () => {
    const { ctx, calls } = createRecordingCtx();
    drawWaysPass(
      ctx,
      GEOMETRY,
      [{ edge_key: "6f1c2d3e-0000-4000-8000-000000000001", segment: null, door_kind: "door", starts_locked: false, is_secret: false, to_location_id: "room-b" }],
      identityPointToCanvas,
    );
    expect(calls).toHaveLength(0);
  });

  it("skips a way with no edge key", () => {
    const { ctx, calls } = createRecordingCtx();
    drawWaysPass(
      ctx,
      GEOMETRY,
      [{ edge_key: null, segment: null, door_kind: "door", starts_locked: false, is_secret: false, to_location_id: "room-b" }],
      identityPointToCanvas,
    );
    expect(calls).toHaveLength(0);
  });

  it("dashes a one-sided door (leads to untraced space) without changing its colour", () => {
    const { ctx, calls } = createRecordingCtx();
    drawWaysPass(
      ctx,
      GEOMETRY,
      [{ edge_key: "0,0:N", segment: null, door_kind: "door", starts_locked: false, is_secret: false, to_location_id: null }],
      identityPointToCanvas,
    );
    expect(calls).toContain("strokeStyle=#e7d9bd");
    expect(calls.some((c) => c.startsWith("setLineDash(") && c !== "setLineDash()")).toBe(true);
    expect(calls).toContain("setLineDash()");
  });
});

describe("drawFogPass", () => {
  it("covers every glimpsed cell with fog and an outline, and leaves the dash cleared", () => {
    const { ctx, calls } = createRecordingCtx();
    drawFogPass(ctx, GEOMETRY, [{ cells: ["0,0", "1,0"] }, { cells: ["3,3"] }], POINT);
    expect(calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(3);
    expect(calls.filter((c) => c.startsWith("strokeRect"))).toHaveLength(3);
    expect(calls[calls.length - 1]).toBe("setLineDash()");
  });

  it("draws nothing when nothing is glimpsed", () => {
    const { ctx, calls } = createRecordingCtx();
    drawFogPass(ctx, GEOMETRY, [], POINT);
    expect(calls).toHaveLength(0);
  });
});

describe("drawDoorToolHoverPass", () => {
  it("draws a highlighted bar across the hovered edge", () => {
    const { ctx, calls } = createRecordingCtx();
    drawDoorToolHoverPass(ctx, GEOMETRY, "0,0:N", identityPointToCanvas);
    expect(calls).toContain("strokeStyle=rgba(96, 165, 250, 0.9)");
    expect(calls.filter((c) => c.startsWith("moveTo"))).toHaveLength(1);
    expect(calls).toContain("stroke()");
  });
});

describe("drawPenOverlay", () => {
  it("draws an open ring's outline, rubber-band, and nodes", () => {
    const { ctx, calls } = createRecordingCtx();
    const ring: [number, number][] = [
      [0, 0],
      [2, 0],
    ];
    drawPenOverlay(ctx, identityPointToCanvas, ring, false, [3, 0], 9, 0.4);
    expect(calls).toContain("strokeStyle=rgba(96, 165, 250, 0.9)"); // open-ring outline colour
    expect(calls.some((c) => c.startsWith("setLineDash(5,4)"))).toBe(true); // rubber-band dash
    expect(calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(2); // one square node per point
    expect(calls).not.toContain("fill()"); // an open ring is not filled
  });

  it("golds the first node when the cursor is close enough to close", () => {
    const { ctx, calls } = createRecordingCtx();
    const ring: [number, number][] = [
      [0, 0],
      [4, 0],
      [2, 4],
    ];
    drawPenOverlay(ctx, identityPointToCanvas, ring, false, [0.1, 0.1], 9, 0.5);
    // Only the first node turns gold; the others stay paper.
    expect(calls.filter((c) => c === "fillStyle=#fbbf24")).toHaveLength(1);
  });

  it("fills a closed ring in the persisted colour and skips the rubber-band", () => {
    const { ctx, calls } = createRecordingCtx();
    const ring: [number, number][] = [
      [0, 0],
      [4, 0],
      [2, 4],
    ];
    drawPenOverlay(ctx, identityPointToCanvas, ring, true, null, 9, 0.4);
    expect(calls).toContain("fillStyle=rgba(74, 222, 128, 0.28)");
    expect(calls.some((c) => c.startsWith("setLineDash(5,4)"))).toBe(false);
  });
});

describe("drawTemplatePreview", () => {
  it("draws nothing for an empty ring", () => {
    const { ctx, calls } = createRecordingCtx();
    drawTemplatePreview(ctx, identityPointToCanvas, []);
    expect(calls).toHaveLength(0);
  });

  it("fills and strokes a non-empty ring", () => {
    const { ctx, calls } = createRecordingCtx();
    drawTemplatePreview(
      ctx,
      identityPointToCanvas,
      [
        [0, 0],
        [2, 0],
        [1, 2],
      ],
    );
    expect(calls).toContain("fillStyle=rgba(167, 139, 250, 0.22)");
    expect(calls).toContain("fill()");
    expect(calls).toContain("stroke()");
  });
});

describe("regions drawn along their outline", () => {
  const ring: [number, number][] = [[0, 0], [2, 0], [1, 2]];

  it("a room found from the walls fills its outline, not its squares, so a curved wall is not a staircase", () => {
    const { ctx, calls } = createRecordingCtx();
    drawSpacesPass(ctx, GEOMETRY, [makeRegion({ cells: ["0,0", "1,0", "1,1"], vertices: ring })], { mode: "browse", activeRegionId: null, partyRoomId: null, reachableRoomIds: null }, POINT);
    expect(calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(0);
    expect(calls).toContain("moveTo(0,0)");
    expect(calls).toContain("lineTo(200,0)");
    expect(calls).toContain("lineTo(100,200)");
    expect(calls).toContain("fill()");
  });

  it("a room whose squares are being painted right now falls back to the squares in flight", () => {
    const { ctx, calls } = createRecordingCtx();
    drawSpacesPass(ctx, GEOMETRY, [makeRegion({ id: "r", cells: ["0,0"], vertices: ring })], { mode: "browse", activeRegionId: null, partyRoomId: null, reachableRoomIds: null }, POINT, new Map([["r", ["3,3"]]]));
    expect(calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(1);
  });

  it("a zone painted by squares inside a room is clipped to the room's outline", () => {
    const { ctx, calls } = createRecordingCtx();
    const room = makeRegion({ id: "room", cells: ["0,0", "1,0"], vertices: [[0, 0], [3, 0], [3, 3], [0, 3]] });
    const zone = makeRegion({ id: "z", region_role: "zone", zone_kind: "hazard", cells: ["1,1"] });
    drawZonesPass(ctx, GEOMETRY, [room, zone], null, 1, POINT);
    expect(calls).toContain("clip()");
    expect(calls.indexOf("clip()")).toBeLessThan(calls.findIndex((c) => c.startsWith("fillRect")));
  });

  it("a zone that is not inside any room's outline is not clipped", () => {
    const { ctx, calls } = createRecordingCtx();
    const room = makeRegion({ id: "room", cells: ["0,0"], vertices: [[0, 0], [1, 0], [1, 1], [0, 1]] });
    const zone = makeRegion({ id: "z", region_role: "zone", zone_kind: "hazard", cells: ["2,2"] });
    drawZonesPass(ctx, GEOMETRY, [room, zone], null, 1, POINT);
    expect(calls).not.toContain("clip()");
  });

  it("an unexplored room with an outline is fogged along it", () => {
    const { ctx, calls } = createRecordingCtx();
    drawFogPass(ctx, GEOMETRY, [{ cells: ["0,0"], vertices: ring }], POINT);
    expect(calls.filter((c) => c.startsWith("fillRect"))).toHaveLength(0);
    expect(calls).toContain("lineTo(100,200)");
  });
});
