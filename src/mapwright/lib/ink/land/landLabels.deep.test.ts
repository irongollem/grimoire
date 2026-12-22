import { describe, expect, it, vi } from "vitest";
import { grown, overlaps } from "@/mapwright/lib/ink/collide";
import { fieldOf } from "@/mapwright/lib/ink/land/landStampKit";
import { proceduralFurniture } from "@/mapwright/lib/ink/furniture";
import { gapsOf, landLabelOps, placeSize } from "@/mapwright/lib/ink/land/landLabelKit";
import { REALM_LEAST, byTurn, landCandidates } from "@/mapwright/lib/ink/land/landLabelCandidates";
import type { LandCandidate } from "@/mapwright/lib/ink/land/landLabelCandidates";
import { landLabels, placeLand, symbolsOf } from "@/mapwright/lib/ink/land/landLabels";
import { buildLandScene, landDrawOf } from "@/mapwright/lib/ink/land/landScene";
import { landInput, landOptions, testLand, withRealms } from "@/mapwright/lib/ink/land/landSceneKit";
import { mountainBoxes } from "@/mapwright/lib/ink/land/landMountains";
import { nearness } from "@/mapwright/lib/ink/land/landLabelKit";
import { tierAt } from "@/mapwright/lib/ink/land/landStampKit";
import type { LandSceneInput } from "@/mapwright/lib/ink/land/landTypes";
import { createOpList } from "@/mapwright/lib/ink/opList";
import type { Box, PlacedLabel } from "@/mapwright/lib/ink/types";
import { landDetail } from "@/mapwright/lib/land/detail";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { stemsOf } from "@/mapwright/lib/land/stems";
import { nearestOnPolyline, simplifyLine } from "@/mapwright/lib/polyline";
import { pathOf } from "@/mapwright/lib/ink/textPath";
import { HANDS } from "@/mapwright/public/ink";
import type { Culture, Hand } from "@/mapwright/public/ink";
import type { LandModel } from "@/mapwright/public/land";
import type { View } from "@/mapwright/public/types";

// Each test grows whole models, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 60_000 });

const SEEDS = [7, 11, 23];
const WHOLE: View = { cx: 0, cy: 0, width: 640_000 };
/** The land of a seed, made once, with the window the view asks for (the base land for a wide view). */
function landFor(seed: number, view: View): Pick<LandSceneInput, "model" | "detail" | "view" | "seed"> {
  const recipe = rolledLand({ seed });
  const model = landOf(recipe);
  const detail = landDetail(model, recipe, view);
  return { model, detail: detail.grid === model.grid ? undefined : detail, view, seed };
}

/** The names a scene's lettering places for an input, with what they have to keep clear of. */
function lettered(over: Partial<LandSceneInput> = {}) {
  const input = landInput(over);
  const draw = landDrawOf(input);
  const laid = proceduralFurniture.layout(draw.sheet, { name: input.model.name, band: "land", souls: 0 }, draw.options.units, draw.fonts, draw.measure);
  const out = landLabels(draw, laid.boxes);
  return { draw, ...out, furniture: laid.boxes, symbols: symbolsOf(draw) };
}

const boxesOf = (label: PlacedLabel): Box[] => label.boxes;
const idsOf = (labels: readonly PlacedLabel[]): string[] => labels.map((l) => l.id);
const glyphKey = (label: PlacedLabel): string => label.glyphs.map((g) => `${g.ch}${g.x.toFixed(2)},${g.y.toFixed(2)}`).join(";");
const place = (labels: readonly PlacedLabel[]) => labels.filter((l) => l.kind === "place");

describe("a land's names keep clear of each other, the symbols, the furniture and the margin", () => {
  for (const seed of SEEDS) {
    for (const hand of HANDS) {
      for (const [where, view] of [
        ["the whole land", WHOLE],
        ["a region", { cx: -110_000, cy: 10_000, width: 50_000 }],
      ] as const) {
        it(`on seed ${seed} in ${hand} over ${where}`, () => {
          // Bug: two names stacked in a crowded part of the land, a name over a town's symbol or under the title plate.
          const { draw, placed, furniture, symbols } = lettered({ ...landFor(seed, view), options: landOptions({ hand }) });
          expect(placed.length).toBeGreaterThan(where === "a region" ? 2 : 10);
          const clash = (a: Box, b: Box) => overlaps(a, b);
          for (let i = 0; i < placed.length; i++) {
            for (let j = i + 1; j < placed.length; j++) {
              for (const a of boxesOf(placed[i])) for (const b of boxesOf(placed[j])) expect(clash(a, b), `${placed[i].id} over ${placed[j].id}`).toBe(false);
            }
            for (const box of boxesOf(placed[i])) {
              for (const other of [...furniture, ...symbols.map((s) => s.box)]) expect(clash(box, other), `${placed[i].id} over a symbol or the furniture`).toBe(false);
              expect(box.x0).toBeGreaterThanOrEqual(0);
              expect(box.y0).toBeGreaterThanOrEqual(0);
              expect(box.x1).toBeLessThanOrEqual(draw.sheet.width);
              expect(box.y1).toBeLessThanOrEqual(draw.sheet.height);
            }
          }
        });
      }
    }
  }
});

describe("the symbols the names keep clear of", () => {
  it("are all owned: each box of `settlementBoxes` is read as the place, pass, ruin or hamlet it marks", () => {
    // Bug: a symbol list read in another order than the boxes, so a name is allowed to stand on a neighbour's mark and
    // refused beside its own.
    const view = { cx: -110_000, cy: 10_000, width: 50_000 };
    const { symbols } = lettered(landFor(7, view));
    expect(symbols.length).toBeGreaterThan(10);
    expect(symbols.every((s) => s.owner.startsWith("place:") || s.owner.startsWith("pass:") || s.owner.startsWith("ruin:"))).toBe(true);
    expect(new Set(symbols.map((s) => s.owner)).size).toBe(symbols.length);
  });
});

describe("a name is never squashed", () => {
  it("is set at the size its kind and the view ask for, or dropped", () => {
    // Bug: a name shrunk until it squeezes into the room it was offered, which reads smaller than its neighbours of
    // the same rank and, at 8 units, is a smudge.
    for (const [seed, view] of [[7, WHOLE], [11, { cx: -110_000, cy: 10_000, width: 120_000 }]] as const) {
      const { draw, placed, symbols } = lettered(landFor(seed, view));
      const wanted = new Map(landCandidates(draw, new Map(symbols.map((s) => [s.owner, s.box]))).list.map((c) => [c.id, c.font.size]));
      expect(placed.length).toBeGreaterThan(5);
      for (const label of placed) {
        // A realm's name alone may be set smaller, to stand clear of the mountains; never under the least it may be.
        if (label.kind === "realm") expect(label.font.size).toBeGreaterThanOrEqual(REALM_LEAST);
        else expect(label.font.size).toBe(wanted.get(label.id));
        expect(label.font.size).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it("is dropped, and listed, where nothing is left for it", () => {
    // Bug: a name that finds no room still written (over the title, or off the sheet), or lost without a word.
    const full = lettered();
    const none = lettered({ options: landOptions() });
    expect(full.placed.length).toBeGreaterThan(10);
    expect(none.dropped).toEqual(full.dropped);
    const draw = landDrawOf(landInput());
    const walled = landLabels(draw, [{ x0: -10, y0: -10, x1: draw.sheet.width + 10, y1: draw.sheet.height + 10 }]);
    expect(walled.placed).toEqual([]);
    expect(walled.dropped.length).toBe(full.placed.length + full.dropped.length);
  });
});

describe("a name is where the year has put what it names", () => {
  const model: LandModel = testLand();
  const town = model.settlements.find((s) => s.tier >= 1 && s.born > 0.3 && s.born < 0.9);
  if (!town) throw new Error("the test land has no town born in the middle of the year");

  it("is absent before the place is born, and there from its birth", () => {
    // Bug: names read from the fullest land at every year, so a place is lettered a century before it is founded.
    // A place is a village at its founding, named on a view near enough for villages.
    const view = { cx: town.x, cy: town.y, width: 200_000 };
    const before = lettered({ view, growth: town.born - 0.01 });
    const at = lettered({ view, growth: town.born });
    const heard = (r: { placed: PlacedLabel[]; dropped: string[] }) => [...idsOf(r.placed), ...r.dropped];
    expect(heard(before)).not.toContain(`place:${town.id}`);
    expect(heard(at)).toContain(`place:${town.id}`);
  });

  it("is set at the tier the year has grown the place to", () => {
    // Bug: a name sized from the place's final tier, so a young village is lettered like a capital and the year slider
    // changes the map and not its names.
    const capital = model.settlements.find((s) => s.tier === 3);
    if (!capital) throw new Error("the test land has no capital");
    const view = { cx: capital.x, cy: capital.y, width: 200_000 };
    const size = (growth: number) => place(lettered({ view, growth }).placed).find((l) => l.id === `place:${capital.id}`)?.font.size;
    const young = size(capital.born);
    const grown = size(1);
    expect(tierAt(capital, capital.born)).toBe(0);
    expect(young).toBeDefined();
    expect(grown).toBeDefined();
    expect(grown).toBeGreaterThan((young ?? 0) + 5);
  });

  it("is greater for a capital than for a village, at every view", () => {
    // Bug: tiers lettered alike, so nothing on the sheet says which place matters.
    for (const width of [640_000, 320_000, 160_000, 80_000]) {
      const near = nearness(landDrawOf(landInput({ view: { cx: 0, cy: 0, width } })));
      const sizes = [3, 2, 1, 0].map((tier) => placeSize(tier, near));
      const named = sizes.filter((s): s is number => s !== null);
      expect(named[0]).toBeGreaterThan(named[named.length - 1]);
      expect([...named].sort((a, b) => b - a)).toEqual(named);
    }
    expect(placeSize(0, 0.9)).toBeNull();
    expect(placeSize(0, 2.0)).not.toBeNull();
  });
});

describe("realm names", () => {
  const realmed = withRealms(testLand());

  it("lie across no mountain stamp", () => {
    // Bug: a realm's name lettered over a range, hundreds of letters on peaks (60 stamps under one name on seed 7).
    for (const seed of [1, 7, 42]) {
      const { draw, placed } = lettered({ ...landFor(seed, WHOLE) });
      const realms = placed.filter((label) => label.kind === "realm");
      expect(realms.length, `seed ${seed}`).toBeGreaterThan(1);
      const stamps = mountainBoxes(draw);
      for (const label of realms) {
        expect(stamps.filter((stamp) => label.boxes.some((box) => overlaps(box, stamp))), `${label.text} of seed ${seed}`).toEqual([]);
      }
    }
  });

  it("are drawn unless the zoning is off, and the border still is", () => {
    // Bug: a zoning switch that hides the border and leaves the name, or the other way about.
    const ids = (zoning: "edges" | "off") => idsOf(lettered({ model: realmed, options: landOptions({ zoning }) }).placed);
    expect(ids("edges").filter((id) => id.startsWith("realm:")).length).toBe(2);
    expect(ids("off").filter((id) => id.startsWith("realm:"))).toEqual([]);
    const off = buildLandScene(landInput({ model: realmed, options: landOptions({ zoning: "off" }) }));
    const edges = buildLandScene(landInput({ model: realmed, options: landOptions({ zoning: "edges" }) }));
    expect(edges.layers.ink.length).toBeGreaterThan(off.layers.ink.length);
    expect(off.placed.some((l) => l.kind === "realm")).toBe(false);
  });

  it("are left out for a realm the year has not founded", () => {
    // Bug: a realm lettered before it exists, since its name is part of the fullest model.
    const named = (growth: number) => idsOf(lettered({ model: realmed, growth }).placed).filter((id) => id.startsWith("realm:"));
    expect(named(0.1)).toEqual([]);
    expect(named(0.3)).toEqual(["realm:0"]);
    expect(named(0.6).sort()).toEqual(["realm:0", "realm:1"]);
  });

  it("are dropped, and listed, where the realm is too small for a legible name", () => {
    // Bug: a realm's name squeezed to fit a patch of land that cannot hold it, an unreadable scrap.
    const { grid } = realmed;
    const [lx, ly] = realmed.realms[1].label;
    const scrap = Int8Array.from(grid.realm, (r, i) => {
      const x = (grid.ix0 + (i % grid.cols)) * grid.step;
      const y = (grid.iy0 + Math.floor(i / grid.cols)) * grid.step;
      return r === 1 && (x - lx) ** 2 + (y - ly) ** 2 > 12_000 ** 2 ? -1 : r;
    });
    const small = lettered({ model: { ...realmed, grid: { ...grid, realm: scrap } }, growth: 0.6 });
    expect(small.dropped).toContain("realm:1");
    expect(idsOf(small.placed)).not.toContain("realm:1");
  });

  it("stand on land, and a sea's name on water", () => {
    // Bug: a realm lettered out over the sea, or a sea's name run across the shore.
    const { placed, draw } = lettered(landFor(7, WHOLE));
    const heights = (label: PlacedLabel) => {
      const { grid } = draw.model;
      return label.glyphs.map((g) => {
        const mx = draw.view.cx + (g.x - draw.sheet.width / 2) / draw.sheet.k;
        const my = draw.view.cy + (g.y - draw.sheet.height / 2) / draw.sheet.k;
        const c = Math.round(mx / grid.step - grid.ix0);
        const r = Math.round(my / grid.step - grid.iy0);
        return grid.height[r * grid.cols + c];
      });
    };
    const realms = placed.filter((l) => l.kind === "realm");
    const seas = placed.filter((l) => l.kind === "sea");
    expect(realms.length).toBeGreaterThan(0);
    for (const label of realms) expect(heights(label).filter((h) => h > 0).length / label.glyphs.length).toBeGreaterThan(0.6);
    for (const label of seas) expect(heights(label).filter((h) => h <= 0).length / label.glyphs.length).toBeGreaterThan(0.55);
  });
});

describe("seas and ranges", () => {
  for (const seed of [1, 3, 7]) {
    it(`never put a sea's name over land, and keep range names apart, on seed ${seed}`, () => {
      // Bug: a sea's name straddling the shore (a corner of its box on land), and range names stacked one on the next.
      const { placed, draw } = lettered(landFor(seed, WHOLE));
      const ground = fieldOf(draw);
      const { sheet } = draw;
      const wet = (x: number, y: number) => !ground.at(sheet.view.cx + (x - sheet.width / 2) / sheet.k, sheet.view.cy + (y - sheet.height / 2) / sheet.k) || ground.height() <= 0;
      for (const label of placed.filter((l) => l.kind === "sea")) {
        for (const b of label.boxes) for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) expect(wet(x, y), `${label.id} corner on land`).toBe(true);
      }
      const ranges = placed.filter((l) => l.id.startsWith("feature:range:"));
      for (let i = 0; i < ranges.length; i++) {
        for (let j = i + 1; j < ranges.length; j++) {
          for (const a of ranges[i].boxes) for (const b of ranges[j].boxes) expect(overlaps(grown(a, 23), b), `${ranges[i].id} crowds ${ranges[j].id}`).toBe(false);
        }
      }
    });
  }
});

describe("two ranges that wish for one spot", () => {
  it("are set a name's breadth apart, the second drifting off", () => {
    // Bug: a range's name set hard against its neighbour's (only the 2-unit clearance between names), the stacked
    // "The Ashhorns / The Torhorns / The Oakdowns" of a crowded range.
    const { draw, symbols } = lettered(landFor(7, WHOLE));
    const first = landCandidates(draw, new Map(symbols.map((s) => [s.owner, s.box]))).list.find((c) => c.id.startsWith("feature:range:"));
    if (!first) throw new Error("no range to name");
    const twin = { ...first, id: `${first.id}:twin` };
    const { placed } = placeLand(draw, [first, twin], [], [], () => 0);
    expect(placed.length).toBe(2);
    for (const a of placed[0].boxes) for (const b of placed[1].boxes) expect(overlaps(grown(a, 23), b)).toBe(false);
  });
});

describe("river names", () => {
  it("run along the river, beside its line", () => {
    // Bug: a river's name laid straight across the valley, or on the line itself where the ink would eat its letters.
    const view = { cx: -100_000, cy: 0, width: 320_000 };
    const { draw, placed } = lettered(landFor(7, view));
    const names = placed.filter((l) => l.kind === "river");
    expect(names.length).toBeGreaterThan(1);
    for (const label of names) {
      // The name rides the river's whole course, through its lakes, not only the reach that carries it.
      const stem = stemsOf(draw.model.rivers).find((s) => s.some((i) => `river:${draw.model.rivers[i].id}` === label.id));
      if (!stem) throw new Error(`no river for ${label.id}`);
      const line = stem.flatMap((i) => draw.model.rivers[i].points).map(([x, y]): [number, number] => [draw.sheet.x(x), draw.sheet.y(y)]);
      for (const g of label.glyphs) {
        const { distance } = nearestOnPolyline(line, g.x, g.y);
        expect(distance).toBeGreaterThan(label.font.size * 0.3);
        expect(distance).toBeLessThan(label.font.size * 4);
        // Direction is read off the course's big bends: a single node's meander, or the hop over a lake, says nothing.
        const bends = simplifyLine(line, label.font.size);
        const { segment } = nearestOnPolyline(bends, g.x, g.y);
        const [a, b] = [bends[segment], bends[segment + 1]];
        const length = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
        const along = Math.abs((g.cos * (b[0] - a[0]) + g.sin * (b[1] - a[1])) / length);
        expect(along).toBeGreaterThan(0.25);
      }
    }
  });

  it("are lettered only from a view near enough, and never for a brook", () => {
    // Bug: every river named on the whole land at once, a hundred names in a column of water.
    const whole = lettered(landFor(7, WHOLE)).placed.filter((l) => l.kind === "river");
    expect(whole).toEqual([]);
    const near = lettered(landFor(7, { cx: -100_000, cy: 0, width: 320_000 }));
    const named = near.placed.find((l) => l.kind === "river");
    if (!named) throw new Error("no river named on the near view");
    const model = { ...near.draw.model, rivers: near.draw.model.rivers.map((r) => (`river:${r.id}` === named.id ? { ...r, brook: true } : r)) };
    expect(idsOf(lettered({ ...landFor(7, near.draw.view), model }).placed)).not.toContain(named.id);
  });

  it("never run over the river's own line, even where its bends bring the line back beside the name", () => {
    // Bug: a name laid beside one reach of a river whose next reach doubles back under the letters, so the ink eats them.
    const draw = landDrawOf(landInput());
    const legs = [480, 500, 520].map((y) => [[100, y], [500, y]] as [number, number][]);
    const serpentine = pathOf([...legs[0], ...legs[1].reverse(), ...legs[2]]);
    const river = (path: ReturnType<typeof pathOf>): LandCandidate => ({
      id: "river:x",
      kind: "river",
      weight: 55,
      born: 0,
      text: "Wey",
      font: { family: "Alegreya", weight: 400, style: "italic", size: 20, tracking: 0, caps: false },
      rgb: [0, 0, 0],
      alpha: 1,
      anchor: [0, 0],
      owner: null,
      place: { form: "along", lines: [{ path, halfWidth: 2, centred: false }] },
    });
    const walls: Box[] = [{ x0: 0, y0: 0, x1: draw.sheet.width, y1: 470 }, { x0: 0, y0: 530, x1: draw.sheet.width, y1: draw.sheet.height }];
    // The same name beside a lone reach (a control: the room is there) and beside the serpentine (every spot is within a reach's line).
    expect(placeLand(draw, [river(pathOf(legs[0]))], walls, [], () => 0).placed).toHaveLength(1);
    expect(placeLand(draw, [river(serpentine)], walls, [], () => 0).dropped).toEqual(["river:x"]);
  });
});

describe("hamlet names", () => {
  it("come only on a view that draws hamlets, and bounded", () => {
    // Bug: a name for a hamlet the view does not draw (the whole land), or no bound on how many a close view letters.
    const hamlets = (view: View) => place(lettered(landFor(7, view)).placed).filter((l) => l.id.startsWith("place:h-"));
    expect(hamlets(WHOLE)).toEqual([]);
    expect(hamlets({ cx: -110_000, cy: 10_000, width: 177_000 })).toEqual([]);
    expect(hamlets({ cx: -110_000, cy: 10_000, width: 169_000 }).length).toBeGreaterThan(5);
    const close = hamlets({ cx: -130_000, cy: 10_000, width: 40_000 });
    expect(close.length).toBeGreaterThan(3);
    expect(close.length).toBeLessThanOrEqual(120);
  });

  it("are named from the hamlet's own name, never invented again", () => {
    // Bug: a second name rolled for a hamlet that the region already named, so the map and the model disagree.
    const view = { cx: -130_000, cy: 10_000, width: 40_000 };
    const { draw, placed } = lettered(landFor(7, view));
    const byId = new Map((draw.detail?.hamlets ?? []).map((h) => [`place:${h.id}`, h.name]));
    const named = placed.filter((l) => byId.has(l.id));
    expect(named.length).toBeGreaterThan(3);
    for (const label of named) expect(label.text).toBe(byId.get(label.id));
  });
});

describe("the same land, lettered again", () => {
  it("places the same names in the same spots", () => {
    // Bug: a placer that reads a clock or an unseeded random, so a redraw moves the names.
    const a = lettered(landFor(11, WHOLE)).placed.map(glyphKey);
    const b = lettered(landFor(11, WHOLE)).placed.map(glyphKey);
    expect(a.length).toBeGreaterThan(10);
    expect(a).toEqual(b);
  });

  it("takes the greater names first, and of equal rank the older first", () => {
    // Bug: names taken in id order, so a village can claim the room a capital's name needed.
    const first = lettered(landFor(7, { cx: -100_000, cy: 0, width: 320_000 }));
    const { list } = landCandidates(first.draw, new Map(first.symbols.map((s) => [s.owner, s.box])));
    expect(list.length).toBeGreaterThan(15);
    for (let i = 1; i < list.length; i++) {
      const [a, b] = [list[i - 1], list[i]];
      expect(a.weight > b.weight || (a.weight === b.weight && a.born <= b.born), `${a.id} before ${b.id}`).toBe(true);
    }
  });

  it("keeps what was placed when a younger, lesser place is added", () => {
    // Bug: an order that reads the whole list (by id, or by the number of names), so one new village shifts every name.
    const view = { cx: 0, cy: 0, width: 320_000 };
    const base = landFor(7, view);
    const first = lettered(base);
    const candidates = landCandidates(first.draw, new Map(first.symbols.map((s) => [s.owner, s.box]))).list;
    const last = [...candidates].sort(byTurn).filter((c) => c.kind === "place").pop();
    if (!last) throw new Error("no place to leave out");
    const without = { ...base, model: { ...base.model, settlements: base.model.settlements.filter((s) => `place:${s.id}` !== last.id) } };
    const less = lettered(without);
    const keep = new Map(first.placed.map((l) => [l.id, glyphKey(l)]));
    expect(less.placed.length).toBeGreaterThan(5);
    for (const label of less.placed) expect(keep.get(label.id), label.id).toBe(glyphKey(label));
  });
});

describe("the hand and the culture", () => {
  it("change the face and not what is named", () => {
    // Bug: a culture whose lettering is so wide that half the names are dropped, or one that keeps the hand's faces.
    const count = (hand: Hand, culture: Culture) => lettered({ ...landFor(7, WHOLE), options: landOptions({ hand, culture }) });
    const base = count("surveyor", "human");
    for (const [hand, culture] of [["quill", "human"], ["monk", "human"], ["surveyor", "dwarven"], ["surveyor", "elven"], ["quill", "halfling"]] as const) {
      const other = count(hand, culture);
      expect(Math.abs(other.placed.length - base.placed.length), `${hand} ${culture}`).toBeLessThanOrEqual(4);
    }
    const family = (r: { placed: PlacedLabel[] }) => new Set(r.placed.map((l) => l.font.family));
    expect(family(count("quill", "human"))).not.toEqual(family(base));
    expect(family(count("surveyor", "dwarven"))).not.toEqual(family(base));
  });
});

describe("obstacles", () => {
  it("are kept clear of: a pin's plate or the title, put where a name stood, moves the name or drops it", () => {
    // Bug: lettering laid before the pins and furniture are known, so a name sits under a pin's plate.
    const free = lettered(landFor(7, WHOLE));
    const target = free.placed.find((l) => l.kind === "place");
    if (!target) throw new Error("no place named");
    const box = target.boxes[0];
    const draw = landDrawOf(landInput(landFor(7, WHOLE)));
    const blocked = landLabels(draw, [...free.furniture, { x0: box.x0 - 4, y0: box.y0 - 4, x1: box.x1 + 4, y1: box.y1 + 4 }]);
    const again = blocked.placed.find((l) => l.id === target.id);
    expect(again === undefined ? blocked.dropped : [target.id]).toContain(target.id);
    if (again) expect(glyphKey(again)).not.toBe(glyphKey(target));
    for (const label of blocked.placed) for (const b of label.boxes) expect(overlaps(b, { x0: box.x0 - 4, y0: box.y0 - 4, x1: box.x1 + 4, y1: box.y1 + 4 })).toBe(false);
  });
});

describe("the lettering on the sheet", () => {
  it("is drawn: every placed letter is a glyph on the letters layer, over a halo that lifts the ink", () => {
    // Bug: names placed and reported, and never written on the sheet.
    const scene = buildLandScene(landInput());
    const glyphs = scene.placed.reduce((n, l) => n + l.glyphs.length, 0);
    expect(glyphs).toBeGreaterThan(100);
    const letters = scene.layers.letters.filter((op) => op.t === "glyph" && !op.halo).length;
    expect(letters).toBe(glyphs);
    expect(scene.layers.ink.filter((op) => op.t === "glyph" && op.erase).length).toBe(glyphs);
    const bare = buildLandScene(landInput({ options: landOptions({ labels: false }) }));
    expect(bare.placed).toEqual([]);
    expect(bare.layers.letters.filter((op) => op.t === "glyph")).toEqual([]);
  });

  it("lays a bed of paper under a place's name and not under a river's", () => {
    // Bug: names on stamps with no paper under them, unreadable on a mountain; or a bed under the water's names that
    // greys the river.
    const label = (kind: PlacedLabel["kind"]): PlacedLabel => ({
      id: kind,
      kind,
      text: "A",
      font: { family: "Alegreya", weight: 400, style: "normal", size: 16, tracking: 0, caps: false },
      rgb: [0, 0, 0],
      alpha: 1,
      glyphs: [{ ch: "A", x: 10, y: 10, cos: 1, sin: 0, scale: 1 }],
      boxes: [],
    });
    const lettersOf = (kind: PlacedLabel["kind"]) => {
      const sink = createOpList();
      landLabelOps([label(kind)], sink, [250, 240, 220]);
      return sink.layers.letters.filter((op) => op.t === "glyph");
    };
    // The place: two beds of paper, then the letter. The river: the letter alone.
    expect(lettersOf("place")).toHaveLength(3);
    expect(lettersOf("river")).toHaveLength(1);
  });
});

describe("a realm's name over its border", () => {
  it("lifts the ink between its letters too, and only a realm's", () => {
    // Bug (#1456, M2h): wide-tracked letters, each with its own halo, the border's dashes showing through between them.
    const label = (kind: PlacedLabel["kind"]): PlacedLabel => ({
      id: kind,
      kind,
      text: "AB C",
      font: { family: "Alegreya", weight: 400, style: "normal", size: 10, tracking: 0, caps: false },
      rgb: [0, 0, 0],
      alpha: 1,
      // Two letters of a line, a word space, and a letter on the line below.
      glyphs: [
        { ch: "A", x: 10, y: 10, cos: 1, sin: 0, scale: 1 },
        { ch: "B", x: 20, y: 10, cos: 1, sin: 0, scale: 1 },
        { ch: "C", x: 40, y: 10, cos: 1, sin: 0, scale: 1 },
        { ch: "D", x: 10, y: 24, cos: 1, sin: 0, scale: 1 },
      ],
      boxes: [],
    });
    const erased = (kind: PlacedLabel["kind"]) => {
      const sink = createOpList();
      landLabelOps([label(kind)], sink, [250, 240, 220]);
      return sink.layers.ink.flatMap((op) => (op.t === "fill" && op.erase ? [op.shape] : []));
    };
    expect(gapsOf(label("realm"))).toHaveLength(2);
    expect(erased("realm")).toHaveLength(1);
    expect(erased("river")).toHaveLength(0);
  });
});

describe("names left off a land", () => {
  it("letters none of them (bug: a child place's name printed on the players' land map)", () => {
    const names = (options = {}) => lettered({ ...landFor(SEEDS[0], WHOLE), options: landOptions(options) }).placed.map((label) => label.text.toLowerCase());
    const all = names();
    const gone = all[0];
    expect(names({ unlettered: [` ${gone.toUpperCase()} `] })).not.toContain(gone);
  });
});
