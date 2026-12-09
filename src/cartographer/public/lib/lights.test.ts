import { describe, it, expect } from "vitest";
import { FIRE_FLICKER, isFireColor, lightMotion, lightReachCells, lightRgba, lightStops } from "./lights";
import { DEFAULT_LIGHT_INTENSITY } from "@/cartographer/public/lib/packSchema";

describe("lightRgba", () => {
  it("turns a hex colour and an alpha into an rgba string", () => {
    expect(lightRgba("#ff8030", 0.5)).toBe("rgba(255,128,48,0.5)");
    expect(lightRgba("#000000", 0)).toBe("rgba(0,0,0,0)");
  });

  it("trims float noise from the alpha", () => {
    expect(lightRgba("#ffffff", 0.55 * 0.45)).toBe("rgba(255,255,255,0.248)");
  });
});

describe("lightReachCells", () => {
  it("adds the bright radius and the dim ring, at five feet a cell", () => {
    expect(lightReachCells({ color: "#ff8030", bright: 20, dim: 20 })).toBe(8);
    expect(lightReachCells({ color: "#ff8030", bright: 0, dim: 5 })).toBe(1);
  });
});

describe("lightStops", () => {
  it("is strongest at the flame, falls fast through the bright light and fades to nothing through the dim ring", () => {
    expect(lightStops({ color: "#ff0000", bright: 30, dim: 30, intensity: 1 })).toEqual([
      [0, "rgba(255,0,0,1)"],
      [0.125, "rgba(255,0,0,0.55)"],
      [0.5, "rgba(255,0,0,0.22)"],
      [1, "rgba(255,0,0,0)"],
    ]);
  });

  it("puts the bright edge where the rules put it: a lamp's 15 feet of 45", () => {
    expect(lightStops({ color: "#ff0000", bright: 15, dim: 30 })[2][0]).toBeCloseTo(1 / 3);
  });

  it("fades a dim-only light (a glowing mushroom) the whole way from a softer start", () => {
    expect(lightStops({ color: "#00ff00", bright: 0, dim: 20, intensity: 1 })).toEqual([
      [0, "rgba(0,255,0,0.5)"],
      [0.3, "rgba(0,255,0,0.2)"],
      [1, "rgba(0,255,0,0)"],
    ]);
  });

  it("ends a light with no dim ring at its bright edge", () => {
    const stops = lightStops({ color: "#0000ff", bright: 10, dim: 0, intensity: 1 });
    expect(stops.at(-1)).toEqual([1, "rgba(0,0,255,0.22)"]);
  });

  it("uses the default intensity when none is given", () => {
    expect(lightStops({ color: "#00ff00", bright: 20, dim: 20 })[0][1]).toBe(`rgba(0,255,0,${DEFAULT_LIGHT_INTENSITY})`);
  });
});

describe("what counts as a fire", () => {
  // The pack and prop colours the maintainer's fires use: torch, campfire, brazier, candle, hearth coals.
  it.each(["#ffb347", "#ff8030", "#ff7a1a", "#ffd080", "#ff5a1f"])("%s is a flame's colour", (hex) => {
    expect(isFireColor(hex)).toBe(true);
  });

  // Cool or pale lights must not flicker as if burning: moonlight, a lit crystal, glowing moss, a plain lantern's white.
  it.each(["#88aaff", "#30ff80", "#ffffff", "#c8c8d8", "#ff30c0", "#331100", "#ffe4d0"])("%s is not", (hex) => {
    expect(isFireColor(hex)).toBe(false);
  });
});

describe("lightMotion", () => {
  it("lets a light that declares its own flicker or pulse keep it, fire-coloured or not", () => {
    expect(lightMotion({ color: "#88aaff", flicker: 0.4 })).toEqual({ kind: "flicker", amount: 0.4 });
    expect(lightMotion({ color: "#ff8030", pulse: 0.2 })).toEqual({ kind: "pulse", amount: 0.2 });
  });

  // The maintainer, 2 Nov 2026: most lights flicker, the rest pulse, none is steady.
  it("flickers a fire-coloured light that declares nothing, and makes a cool one pulse rather than stand still", () => {
    expect(lightMotion({ color: "#ff8030" })).toEqual({ kind: "flicker", amount: FIRE_FLICKER });
    expect(lightMotion({ color: "#88aaff" }).kind).toBe("pulse");
  });
});
