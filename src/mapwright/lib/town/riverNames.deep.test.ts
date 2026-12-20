/*
 * A town on a land letters its rivers as the land names them (#1456), through the real handoff and the real town.
 */
import { describe, expect, it, vi } from "vitest";
import { landHandoff } from "@/mapwright/lib/land/handoff";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { townFor } from "@/mapwright/lib/town/townMemo";
import { nearestOnPolyline } from "@/mapwright/lib/polyline";

vi.setConfig({ testTimeout: 60_000 });

// Seed 7's river mouth, where two rivers meet at the spot the handoff is read from.
const recipe = rolledLand({ seed: 7 });
const hand = landHandoff(landOf(recipe), { at: [-141312, -26624], name: "" }, recipe.growth)!;
const town = townFor({
  seed: 1456, population: 2800, order: null, sprawl: 0.5, fortification: 0.5, greenery: hand.greenery,
  strokes: [], pins: [], locks: [], site: hand.site, land: hand.land,
});

describe("a town on a land's rivers", () => {
  it("letters every river the land hands it by the land's name", () => {
    // Bug: only the first river takes the land's name, so the town calls the second something else.
    const given = hand.site.rivers!.map((river) => river.name);
    expect(given).toHaveLength(2);
    const lettered = town.labels.filter((label) => label.kind === "water").map((label) => label.texts[0].text);
    expect(lettered.sort()).toEqual([...given].sort());
  });

  it("ends a tributary on the line of the river it joins", () => {
    // Bug: the tributary stops at the point the main river only passes near, and its end pokes past the far bank.
    const [main, tributary] = town.water.filter((body) => body.kind === "river").map((body) => body.course!);
    const [x, y] = tributary.points[tributary.points.length - 1];
    expect(nearestOnPolyline(main.points, x, y).distance).toBeLessThan(0.5);
  });
});
