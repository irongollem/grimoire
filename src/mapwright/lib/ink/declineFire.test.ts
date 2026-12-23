import { describe, expect, it } from "vitest";
import { house, rect, townWith } from "@/mapwright/lib/ink/cultureTestKit";
import { landmarkLit } from "@/mapwright/lib/ink/decline";
import { ashGround, charPlot } from "@/mapwright/lib/ink/declineAsh";
import { harmed, harmInput, houses } from "@/mapwright/lib/ink/declineHarmKit";
import { breakWall, inkOvergrowth, wallStands } from "@/mapwright/lib/ink/declineLand";
import { smokeOver } from "@/mapwright/lib/ink/declineSmoke";
import { inkGround } from "@/mapwright/lib/ink/inkGround";
import { inkLights } from "@/mapwright/lib/ink/inkLights";
import { inkStanding } from "@/mapwright/lib/ink/inkMonk";
import { inkRoofs } from "@/mapwright/lib/ink/inkRoofs";
import { testTown } from "@/mapwright/lib/ink/testTown";
import type { Point } from "@/mapwright/public/types";

const NIGHT = { light: "night" } as const;
const burned = harmed({ burn: () => 1 });
const scorched = harmed({ burn: () => 0.3 });
const fire = harmed({ cause: "fire", burn: () => 1 });

/** testTown with nothing on it but its temple. */
const templeAlone = () => ({ ...townWith(), landmarks: testTown().landmarks });

/** A dozen temples in two rows, so that some of their windows are lit: the roll is by place. */
const temples = () => {
  const [temple] = testTown().landmarks;
  const moved = (dx: number, dy: number) => (p: Point): Point => [p[0] + dx, p[1] + dy];
  const landmarks = Array.from({ length: 12 }, (_, i) => {
    const move = moved(-140 + (i % 6) * 34, (i < 6 ? 0 : 50));
    const stages = temple.stages.map((stage) => ({ ...stage, parts: stage.parts.map((part) => ({ ...part, ring: part.ring.map(move), ridge: part.ridge && (part.ridge.map(move) as [Point, Point]) })) }));
    return { ...temple, id: `temple${i}`, at: move(temple.at), stages };
  });
  return { ...townWith(), landmarks };
};

function roofs(asked: Parameters<typeof harmInput>[1], town = houses()) {
  const drawn = harmInput(town, asked);
  inkRoofs(drawn.input, drawn.sink);
  return drawn;
}

describe("burned ground", () => {
  it("says fire in pen marks when the paint lays no colour", () => {
    // Bug: the ash laid as washes only, so an ink sheet shows a burned town as bare paper.
    const colour = harmInput(houses(), { harm: burned });
    const ink = harmInput(houses(), { harm: burned, inkOnly: true });
    ashGround(colour.input, colour.sink);
    ashGround(ink.input, ink.sink);
    expect(ink.strokes("ash-stick").length).toBeGreaterThan(0);
    expect(ink.discs().length).toBeGreaterThan(1.5 * colour.discs().length);
  });

  it("leaves no charcoal on water", () => {
    // Bug: ash laid over a flooded street, floating on the water.
    const drawn = harmInput(houses(), { harm: harmed({ burn: () => 1, depth: (x) => (x < 0 ? 2 : -1) }) });
    ashGround(drawn.input, drawn.sink);
    const xs = drawn.discs().filter((_, i) => i % 3 === 0);
    expect(xs.length).toBeGreaterThan(0);
    const shore = drawn.input.sheet.x(0);
    expect(Math.min(...xs)).toBeGreaterThan(shore - drawn.input.sheet.len(5));
  });

  it("draws a city's ash with few corners, a street's with torn edges", () => {
    // Bug: thousands of many-cornered patches lying over each other take seconds to fill on a city sheet.
    const corners = (width: number) => {
      const drawn = harmInput(houses(), { harm: burned, view: { cx: 0, cy: 0, width } });
      ashGround(drawn.input, drawn.sink);
      return Math.max(...drawn.shapes.flatMap((s) => Array.from(s.starts, (from, i) => (i + 1 < s.starts.length ? s.starts[i + 1] : s.points.length / 2) - from)));
    };
    expect(corners(3000)).toBeLessThanOrEqual(7);
    expect(corners(420)).toBeGreaterThan(12);
  });

  it("chars a burned plot in patches, never as one solid block", () => {
    // Bug: a burned yard washed wall to wall reads as a grey rectangle.
    const area = (ring: readonly number[]) => {
      let twice = 0;
      for (let i = 0; i < ring.length; i += 2) twice += ring[i] * ring[(i + 3) % ring.length] - ring[(i + 2) % ring.length] * ring[i + 1];
      return Math.abs(twice) / 2;
    };
    const { input } = harmInput(houses(), { harm: burned });
    const plot = rect(-20, -15, 20, 15);
    const patches = charPlot(input, plot, [], 11);
    const whole = area(plot.flatMap(([x, y]) => [input.sheet.x(x), input.sheet.y(y)]));
    expect(patches.length).toBeGreaterThan(0);
    expect(patches.reduce((sum, ring) => sum + area(ring), 0)).toBeLessThan(whole * 0.6);
  });

  it("turns a garden to ash exactly when its house is burned", () => {
    // Bug: ash taken from the ground's own field, so a scorched house stands in a burned plot.
    const washed = (harm: ReturnType<typeof harmed> | undefined) => {
      const drawn = harmInput(testTown(), { harm });
      inkGround(drawn.input, drawn.sink);
      return drawn.washIds().includes("gardens:ash");
    };
    expect(washed(burned)).toBe(true);
    expect(washed(scorched)).toBe(false);
    expect(washed(undefined)).toBe(false);
  });
});

describe("burned houses", () => {
  it("draws a burned shell with rafters and a chimney, and a scorched house with a hole in its roof", () => {
    // Bug: a burned house drawn as any fallen shell, a scorched one as any patched roof.
    const gone = roofs({ harm: burned });
    expect(gone.strokes("burnt-rafter").length).toBeGreaterThan(0);
    expect(gone.strokes("burnt-chimney").length).toBeGreaterThan(0);
    const licked = roofs({ harm: scorched });
    expect(licked.strokes("scorch-hole").length).toBeGreaterThan(0);
    expect(licked.strokes("burnt-rafter")).toHaveLength(0);
    const fallen = roofs({ decline: "ruined" });
    expect(fallen.strokes("burnt-rafter")).toHaveLength(0);
  });

  it("breaks the walls of a burned shell in a town that has not declined", () => {
    // Bug: the gaps read off the decline, so a painted burn leaves every wall whole.
    const walls = roofs({ harm: burned }).strokes("building").filter((c) => c.kind === "edges");
    expect(walls.some((c) => c.skip?.some(Boolean))).toBe(true);
  });

  it("stands a burned house on a snow floor under frost, its walls still black", () => {
    // Bug: a soot floor drawn over winter's snow (or the snow taking the char off the walls).
    const drawn = roofs({ decline: "ruined", cause: "frost", harm: burned });
    expect(drawn.washIds()).not.toContain("char-floor");
    expect(drawn.washes.some((w) => w.pigment === "snow")).toBe(true);
    expect(drawn.strokes("burnt-rafter").length).toBeGreaterThan(0);
  });

  it("lights no window in a burned house", () => {
    // Bug: lamps asking only the decline, so a burned town glows at night.
    const lamps = (harm: ReturnType<typeof harmed> | undefined) => {
      const drawn = harmInput(houses(), { harm, mood: NIGHT });
      inkLights(drawn.input, drawn.sink);
      return Object.values(drawn.sink.layers).flat().length;
    };
    expect(lamps(undefined)).toBeGreaterThan(0);
    // A house the fire spared (scorched) may still be lit.
    expect(lamps(burned)).toBeLessThan(lamps(undefined) / 4);
  });

  it("puts out the street lamps of a burned town", () => {
    // Bug: the lamps along a burned street asking only the decline.
    const lamps = (harm: ReturnType<typeof harmed> | undefined) => {
      const town = testTown();
      town.buildings = [];
      const drawn = harmInput(town, { harm, mood: NIGHT });
      inkLights(drawn.input, drawn.sink);
      return drawn.discs().length;
    };
    expect(lamps(undefined)).toBeGreaterThan(0);
    expect(lamps(burned)).toBe(0);
  });

  it("stands a burned house as black walls and a chimney in the monk's view, its great buildings dark", () => {
    // Bug: the standing pass drawing a burned house as any ruin, or lighting a gutted church's windows.
    const standing = (town: ReturnType<typeof houses>, harm: ReturnType<typeof harmed> | undefined) => {
      const drawn = harmInput(town, { harm, hand: "monk", mood: NIGHT });
      inkStanding(drawn.input, drawn.sink);
      const lit = drawn.sink.layers.ink.filter((op) => op.t === "fill" && op.rgb === drawn.input.mood.lit.window).length;
      return { lit, chimneys: drawn.washIds().filter((id) => id === "standing-chimney").length };
    };
    expect(standing(houses(), burned).chimneys).toBeGreaterThan(0);
    expect(standing(houses(), undefined).chimneys).toBe(0);
    expect(standing(temples(), undefined).lit).toBeGreaterThan(0);
    expect(standing(temples(), burned).lit).toBe(0);
  });

  it("guts a landmark: every wall whole, timbers for a roof, no light", () => {
    // Bug: a stone temple broken like a timber house, or still roofed and lit inside the burn.
    const stone = roofs({ harm: burned }, templeAlone());
    expect(stone.strokes("burnt-rafter").length).toBeGreaterThan(0);
    expect(stone.spy.calls.some((c) => c.skip?.some(Boolean))).toBe(false);
    const at = testTown().landmarks[0].at;
    expect(landmarkLit("none", "temple1", { harm: burned, at })).toBe(false);
    expect(landmarkLit("none", "temple1", { harm: harmed(), at })).toBe(true);
  });
});

describe("what else the fire reaches", () => {
  it("burns a timber palisade and leaves a stone wall", () => {
    // Bug: fire treating every wall alike.
    const wall = { id: "w1", born: 0, gates: [], towers: [], runs: [[...rect(-60, -40, 60, 40)]] };
    const drawn = harmInput(houses(), { harm: burned });
    const pieces = (kind: "stone" | "palisade") => JSON.stringify(breakWall(drawn.input, { ...wall, kind } as never));
    const untouched = harmInput(houses(), { harm: harmed() });
    const whole = (kind: "stone" | "palisade") => JSON.stringify(breakWall(untouched.input, { ...wall, kind } as never));
    expect(pieces("stone")).toBe(whole("stone"));
    expect(pieces("palisade")).not.toBe(whole("palisade"));
    // Drawn whole without being broken up, unless it is timber in the fire: the decline alone would say whole.
    expect(wallStands(drawn.input, { ...wall, kind: "palisade" } as never)).toBe(false);
    expect(wallStands(drawn.input, { ...wall, kind: "stone" } as never)).toBe(true);
  });

  it("lets an abandoned town grow back where the fire never came", () => {
    // Bug: under a fire cause nothing outside the burn falls (rest is 0), so nothing grew over either.
    const grown = (harm: ReturnType<typeof harmed> | undefined) => {
      const drawn = harmInput(townWith(house("h", rect(200, 200, 210, 208))), { decline: "abandoned", cause: harm && "fire", harm });
      inkOvergrowth(drawn.input, drawn.sink);
      return drawn.spy.calls.length + drawn.washes.length + drawn.sink.layers.ink.length;
    };
    expect(grown(harmed({ cause: "fire", rest: 0 }))).toBe(grown(undefined));
    expect(grown(undefined)).toBeGreaterThan(0);
  });

  it("smokes only while a fire under the fire cause is fresh", () => {
    // Bug: smoke from ruins years old, from a painted scar with no fire cause, or in a slider's draft.
    const smoke = (asked: Parameters<typeof harmInput>[1]) => {
      const town = townWith(...Array.from({ length: 120 }, (_, i) => house(`s${i}`, rect(-120 + (i % 12) * 20, -80 + Math.floor(i / 12) * 16, -112 + (i % 12) * 20, -74 + Math.floor(i / 12) * 16))));
      const drawn = harmInput(town, asked);
      smokeOver(drawn.input, drawn.sink);
      return drawn.strokes("smoke").length;
    };
    expect(smoke({ decline: "waning", cause: "fire", harm: fire })).toBeGreaterThan(0);
    expect(smoke({ decline: "ruined", cause: "fire", harm: fire })).toBe(0);
    expect(smoke({ decline: "waning", harm: burned })).toBe(0);
    expect(smoke({ decline: "waning", cause: "fire", harm: fire, quality: "draft" })).toBe(0);
  });
});
