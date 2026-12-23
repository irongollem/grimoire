import { describe, expect, it, vi } from "vitest";
import { cellsOf, pairKey, type Cells } from "@/mapwright/lib/land/cells";
import { landAt, realmEra } from "@/mapwright/lib/land/eras";
import { heldBy } from "@/mapwright/lib/land/holds";
import { generateLand } from "@/mapwright/lib/land/generate";
import { landOf, rolledLand } from "@/mapwright/lib/land/landKit";
import { colOf, latticeOf, nodeOf, nodeX, nodeY, onSheet, riverFlowOf, rowOf, SHEET_INSET } from "@/mapwright/lib/land/nodes";
import { borderChains, borderLine, realmsOf } from "@/mapwright/lib/land/realms";
import { storyOf } from "@/mapwright/lib/land/story";
import type { LandEdit, LandHistory, LandModel, LandRecipe } from "@/mapwright/public/land";
import type { Point } from "@/mapwright/public/types";

// Each test grows whole lands, and CI runs them two to three times slower than a laptop.
vi.setConfig({ testTimeout: 120_000 });

const SEEDS = [7, 11, 23];
const at = (seed: number, contested: number, more: Partial<LandRecipe> = {}): LandModel =>
  landOf(rolledLand({ seed, contested, ...more }));
const historyOf = (model: LandModel): LandHistory => {
  if (!model.history) throw new Error("No history.");
  return model.history;
};

/** The cells of a land, laid again as the generator lays them, for the lines the model does not keep. */
function cellsFor(model: LandModel): Cells {
  return laidAgain(model).cells;
}

function laidAgain(model: LandModel) {
  const height = model.grid.height.map((h, i) => (model.grid.realm[i] >= 0 ? h : -1));
  const grid = { ...model.grid, height, realm: new Int8Array(height.length), edge: new Float32Array(height.length) };
  const riverFlow = riverFlowOf(model.grid, model.rivers);
  const settlements = model.settlements.map((s) => ({ ...s }));
  const { realms, reach } = realmsOf(grid, model.seed, settlements, riverFlow);
  if (!reach) throw new Error("No realms.");
  return { grid, settlements, realms, cells: cellsOf(grid, realms, settlements, reach, riverFlow, model.passes) };
}

/** A ring round the box of some nodes, a kilometre wide of them. */
function ringRound(model: LandModel, nodes: readonly number[]): Point[] {
  const xs = nodes.map((i) => nodeX(model.grid, i));
  const ys = nodes.map((i) => nodeY(model.grid, i));
  const [x0, x1, y0, y1] = [Math.min(...xs) - 1000, Math.max(...xs) + 1000, Math.min(...ys) - 1000, Math.max(...ys) + 1000];
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

/** The nodes of `cell` on today's border with another realm's cell. */
function borderNodes(cells: Cells, cell: number, other: number): number[] {
  const line = cells.lines.get(pairKey(cell, other));
  if (!line) throw new Error("No line.");
  return [...line.segments].filter((i) => cells.cell[i] === cell);
}

describe("a land with no history", () => {
  it("is the land made before the field existed, and keeps no past", () => {
    // Bug: the default drifting off 0, or the history running at 0: every kept land would change.
    const { contested: _dropped, ...bare } = rolledLand({ seed: 7, contested: 0 });
    const without = generateLand(bare as LandRecipe);
    const zero = at(7, 0);
    expect(zero).toEqual(without);
    expect("history" in zero).toBe(false);
    expect(zero.borders.every((b) => b.until === undefined)).toBe(true);
  });
});

describe("today is the end of the story", () => {
  it("has today's realms, ground and borders at every dial", () => {
    // Bug: a cell crossing a border of today, the last state rebuilt, or a take that never hands the cell back.
    for (const seed of SEEDS) {
      const plain = at(seed, 0);
      const lines = (m: LandModel) => landAt(m, 1).borders.map(({ id, points, between }) => ({ id, points, between }));
      for (const contested of [0.05, 0.5, 1]) {
        const model = at(seed, contested);
        expect(model.grid.realm).toEqual(plain.grid.realm);
        expect(model.grid.edge).toEqual(plain.grid.edge);
        expect(model.realms).toEqual(plain.realms);
        expect(lines(model)).toEqual(lines(plain));
        expect(realmEra(model, 1).realm).toBe(model.grid.realm);
        expect(realmEra(model, 1).edge).toBe(model.grid.edge);
        expect(landAt(model, 1).realms).toEqual(plain.realms);
      }
    }
  });
});

describe("the history", () => {
  it("is the same every time, and a renamed town changes nothing in it", () => {
    // Bug: a counter, a Map order, a name or a list index in a key, so the past differs between machines or edits.
    for (const seed of SEEDS) {
      const model = at(seed, 0.5);
      expect(generateLand(rolledLand({ seed, contested: 0.5 })).history).toEqual(model.history);
      const town = model.settlements.find((s) => s.tier === 1);
      if (!town) throw new Error("No town.");
      const renamed = at(seed, 0.5, { edits: [{ of: town.id, name: "Elsewhere", tier: 1 }] });
      expect(renamed.history).toEqual(model.history);
    }
  });

  it("keeps every cell's holdings in order, ending with its realm of today, over exactly the dry land", () => {
    // Bug: a list out of order, or an island left out of every cell.
    for (const seed of SEEDS) {
      const model = at(seed, 1);
      const h = historyOf(model);
      for (const c of h.cells) {
        c.held.forEach((held, i) => expect(i === 0 || held.from > c.held[i - 1].from).toBe(true));
        expect(c.held[c.held.length - 1].realm).toBe(c.owner);
        // Flicker: a march changes hands once at most.
        expect(c.held.length).toBeLessThanOrEqual(2);
      }
      let wrong = 0;
      for (let i = 0; i < h.cell.length; i++) {
        const k = h.cell[i];
        if (k >= 0 !== model.grid.realm[i] >= 0 || (k >= 0 && h.cells[k].owner !== model.grid.realm[i])) wrong++;
      }
      expect(wrong).toBe(0);
    }
  });

  it("shows every state for a 32nd of the years or more (bug: a march that blinks past under the slider)", () => {
    for (const seed of SEEDS) {
      const { moments } = historyOf(at(seed, 1));
      moments.forEach((from, k) => expect((moments[k + 1] ?? 1) - from).toBeGreaterThanOrEqual(1 / 32));
    }
  });

  it("never cuts a realm in pieces that today's shape and the sea do not", () => {
    // Bug: a split, a fall or a take that leaves part of a realm standing alone for some years, or a scrap of a cell
    // lying apart from it. Seeds 2, 5, 8 and 14 each did before the story checked its states.
    for (const seed of [2, 5, 8, 14, 23]) {
      const model = at(seed, 1);
      const { cols } = model.grid;
      const h = historyOf(model);
      const lots = (of: ArrayLike<number>): number[][] => {
        const seen = new Uint8Array(of.length);
        const out: number[][] = [];
        for (let start = 0; start < of.length; start++) {
          if (seen[start] || of[start] < 0) continue;
          seen[start] = 1;
          const lot = [start];
          for (let n = 0; n < lot.length; n++) {
            const c = lot[n] % cols;
            for (const dr of [-cols, 0, cols]) {
              for (const dc of [-1, 0, 1]) {
                const to = lot[n] + dr + dc;
                if (c + dc < 0 || c + dc >= cols || to < 0 || to >= of.length || seen[to] || of[to] !== of[start]) continue;
                seen[to] = 1;
                lot.push(to);
              }
            }
          }
          out.push(lot);
        }
        return out;
      };
      // A lot counts from forty nodes (160 square kilometres): an island's scrap is the sea's doing.
      // Pieces are counted island by island: a realm over the water from itself is not cut.
      const island = new Int32Array(model.grid.realm.length);
      lots(Int8Array.from(model.grid.realm, (r) => (r < 0 ? -1 : 0))).forEach((lot, n) => lot.forEach((i) => (island[i] = n)));
      const great = (of: ArrayLike<number>) => {
        const count = new Map<string, number>();
        for (const lot of lots(of)) {
          if (lot.length < 40) continue;
          const key = `realm ${of[lot[0]]} on island ${island[lot[0]]}`;
          count.set(key, (count.get(key) ?? 0) + 1);
        }
        return count;
      };
      const today = great(model.grid.realm);
      for (const year of h.moments) {
        for (const [key, pieces] of great(realmEra(model, year).realm)) expect(pieces, `seed ${seed}, ${key}, year ${year}`).toBeLessThanOrEqual(Math.max(1, today.get(key) ?? 0));
      }
    }
  });

  it("starts each realm at its seat and grows it in few rings, with few events", () => {
    // Bug: growth that jumps to the whole realm, the dial not scaling the story, or an unending flicker of events.
    for (const seed of SEEDS) {
      const h = historyOf(at(seed, 0.5));
      const split = h.events.find((e) => e.kind === "split");
      for (const realm of h.realms) {
        const k = h.moments.indexOf(realm.from);
        const held = Array.from(h.owners[k], (owner, c) => (owner === realm.id ? c : -1)).filter((c) => c >= 0);
        if (split?.realm !== realm.id) {
          expect(held).toEqual(realm.until === undefined ? [realm.id] : [h.cells.findIndex((c) => c.of === realm.seat)]);
        }
        const rings = new Set(h.cells.flatMap((c) => c.held.filter((x) => x.realm === realm.id).map((x) => x.from)));
        expect(rings.size).toBeLessThanOrEqual(10);
      }
      for (let k = 1; k < h.moments.length; k++) {
        h.owners[k].forEach((owner, c) => expect(h.owners[k - 1][c] < 0 || owner >= 0).toBe(true));
      }
      for (const [contested, most, takes] of [
        [0.5, 3, 2],
        [1, 6, 4],
      ]) {
        const events = historyOf(at(seed, contested)).events;
        const fought = events.filter((e) => e.kind === "take" || e.kind === "dispute");
        expect(fought.length).toBeGreaterThan(0);
        expect(fought.length).toBeLessThanOrEqual(most);
        expect(fought.filter((e) => e.kind === "take").length).toBeLessThanOrEqual(takes);
        expect(events.filter((e) => e.kind === "fall").length).toBeLessThanOrEqual(1);
        expect(events.filter((e) => e.kind === "split").length).toBeLessThanOrEqual(1);
      }
      expect(historyOf(at(seed, 1)).events.length).toBeGreaterThan(historyOf(at(seed, 0.5)).events.length - 1);
    }
  });

  it("splits a realm from the mother that first held its home", () => {
    // Bug: a child that appears from nowhere, its mother never having held its seat.
    const h = historyOf(at(23, 0.5));
    const split = h.events.find((e) => e.kind === "split");
    if (split?.kind !== "split") throw new Error("Seed 23 has no split.");
    const home = h.cells[split.realm].held;
    expect(home.map((x) => x.realm)).toEqual([split.from, split.realm]);
    expect(home[1].from).toBe(split.at);
    expect(h.realms[split.realm].from).toBe(split.at);
    // Nothing the mother handed over is fought over afterwards: it goes to the child and stays.
    for (const seed of [2, 5, 23]) {
      const past = historyOf(at(seed, 1));
      for (const e of past.events) {
        if (e.kind !== "split") continue;
        for (const c of e.cells) {
          expect(past.cells[c].held.map((x) => x.realm)).toEqual([e.from, e.realm]);
          expect(past.cells[c].held[1].from).toBe(e.at);
        }
      }
    }
  });

  it("takes a march that shares a real front with its rival, along rivers and passes rather than mountain walls", () => {
    // Bug: a cell handed to a realm it barely touches, or takes piled into mountains, where no border is fought over
    // and the hatch cannot be seen.
    let taken = 0;
    let all = 0;
    let count = 0;
    // Over three lands the preference is within one take of nothing: it takes a dozen to show it.
    const lands = Array.from({ length: 12 }, (_, k) => k + 1);
    for (const seed of lands) {
      const model = at(seed, 1);
      const cells = cellsFor(model);
      const share = (lines: { shared: number; river: number; pass: number; ridge: number }[]): number =>
        lines.reduce((s, l) => s + l.river + l.pass - 0.5 * l.ridge, 0) / lines.reduce((s, l) => s + l.shared, 0);
      const fought = historyOf(model).events.flatMap((e) =>
        e.kind === "take" ? [{ cell: e.cell, rival: e.from }] : e.kind === "dispute" ? [{ cell: e.cell, rival: e.rival }] : [],
      );
      for (const { cell, rival } of fought) {
        const front = [...cells.lines.values()].filter((l) => {
          const other = l.a === cell ? l.b : l.b === cell ? l.a : -1;
          return other >= 0 && cells.cells[other].owner === rival;
        });
        expect(front.reduce((s, l) => s + l.shared, 0)).toBeGreaterThanOrEqual(4);
        // Two fronts side by side would read as one jumble.
        for (const other of fought) expect(cells.neighbours[cell]).not.toContain(other.cell);
        taken += share(front);
        count++;
      }
      all += share([...cells.lines.values()].filter((l) => cells.cells[l.a].owner !== cells.cells[l.b].owner));
    }
    expect(taken / count).toBeGreaterThan(all / lands.length);
  });

  it("leaves a march alone that only grazes its rival", () => {
    // Bug: a province taken across a border a few paces long, where nothing could be fought over.
    const model = at(7, 1);
    const { grid, settlements, realms, cells } = laidAgain(model);
    // Every front between two realms cut to one segment a pair of marches: most marches now only graze their rivals.
    const lines = new Map(
      [...cells.lines].map(([key, l]) => [key, cells.cells[l.a].owner === cells.cells[l.b].owner ? l : { ...l, shared: 1, natural: 1 }]),
    );
    const story = storyOf({ grid, seed: 7, contest: 1, cells: { ...cells, lines }, held: { cells: new Set(), pairs: new Set() }, realms, settlements });
    for (const e of story.events) {
      if (e.kind !== "take" && e.kind !== "dispute") continue;
      const rival = e.kind === "take" ? e.from : e.rival;
      expect(cells.neighbours[e.cell].filter((q) => cells.cells[q].owner === rival && lines.has(pairKey(e.cell, q))).length).toBeGreaterThanOrEqual(4);
    }
  });

  it("draws the borders of every year, one line while it stands", () => {
    // Bug: a line left standing after the border moved, one missing, or the same line entered twice.
    for (const seed of SEEDS) {
      const model = at(seed, 1);
      const h = historyOf(model);
      for (const year of h.moments) {
        const era = realmEra(model, year);
        const realm = Int8Array.from(model.grid.realm, (today, i) => (today < 0 ? -1 : era.realm[i] < 0 ? 15 : era.realm[i]));
        const want = borderChains(model.grid, realm).map((chain) => JSON.stringify(borderLine(model.grid, chain)));
        const have = landAt(model, year).borders.map((b) => JSON.stringify(b.points));
        // Before any realm is born there is nothing to draw; after, the sets are equal.
        expect(have.sort()).toEqual(year === 0 ? [] : want.sort());
      }
      for (const line of model.borders) {
        const next = model.borders.find(
          (b) => b.born === line.until && `${b.between}` === `${line.between}` && JSON.stringify(b.points) === JSON.stringify(line.points),
        );
        expect(next).toBeUndefined();
      }
    }
  });
});

/** What a hold promises of a story: in every year both its realms stand, the two cells are theirs and uncontested. */
function expectHeld(model: LandModel, ring: Point[]): void {
  const h = historyOf(model);
  const held = heldBy(model.grid, h.cell, [ring]);
  expect(held.pairs.size).toBeGreaterThan(0);
  for (const key of held.pairs) {
    const [a, b] = [Math.floor(key / 96), key % 96];
    const [ra, rb] = [h.cells[a].owner, h.cells[b].owner];
    const since = Math.max(h.realms[ra].from, h.realms[rb].from);
    h.moments.forEach((moment, k) => {
      if (moment < since) return;
      expect([h.owners[k][a], h.owners[k][b]]).toEqual([ra, rb]);
    });
    expect(h.strips.some((strip) => strip.cell === a || strip.cell === b)).toBe(false);
    for (const e of h.events) {
      if (e.kind !== "fall" && e.kind !== "split") continue;
      expect(e.cells).not.toContain(a);
      expect(e.cells).not.toContain(b);
    }
  }
}

describe("a held stretch", () => {
  it("is never taken or disputed, where the unheld land does take it", () => {
    // Bug: a held cell left in the candidates, or claimed late so the border is not yet there.
    for (const seed of SEEDS) {
      const free = at(seed, 1);
      const cells = cellsFor(free);
      for (const event of historyOf(free).events) {
        if (event.kind !== "take" && event.kind !== "dispute") continue;
        const rival = event.kind === "take" ? event.from : event.rival;
        const other = cells.neighbours[event.cell].find((q) => cells.cells[q].owner === rival && cells.lines.has(pairKey(event.cell, q)));
        const ring = ringRound(free, borderNodes(cells, event.cell, other as number));
        const held = at(seed, 1, { holds: [{ id: "h", ring }] });
        expect(historyOf(held).events.some((e) => (e.kind === "take" || e.kind === "dispute") && e.cell === event.cell)).toBe(false);
        expectHeld(held, ring);
      }
    }
  });

  it("is never carried off by a fallen realm", () => {
    // Bug: a corner that once stood alone takes a held border with it.
    let tried = 0;
    for (const seed of SEEDS) {
      const free = at(seed, 1);
      const cells = cellsFor(free);
      const fall = historyOf(free).events.find((e) => e.kind === "fall");
      if (fall?.kind !== "fall") continue;
      for (const cell of fall.cells) {
        const other = cells.neighbours[cell].find((q) => cells.cells[q].owner !== fall.to && cells.lines.has(pairKey(cell, q)));
        if (other === undefined) continue;
        const ring = ringRound(free, borderNodes(cells, cell, other));
        expectHeld(at(seed, 1, { holds: [{ id: "h", ring }] }), ring);
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(0);
  });

  it("is not swept off beside the seat of a realm that falls", () => {
    // Bug: a held march taken into the fallen corner with its neighbour, which itself is not held.
    const free = at(7, 1);
    const fall = historyOf(free).events.find((e) => e.kind === "fall");
    if (fall?.kind !== "fall") throw new Error("Seed 7 has no fall.");
    const { grid, settlements, realms, cells } = laidAgain(free);
    const beside = fall.cells[1];
    const story = storyOf({ grid, seed: 7, contest: 1, cells, held: { cells: new Set([beside]), pairs: new Set() }, realms, settlements });
    const again = story.events.find((e) => e.kind === "fall");
    expect(again?.kind === "fall" && again.cells).not.toContain(beside);
    expect(story.cells[beside].held.map((x) => x.realm)).toEqual([cells.cells[beside].owner]);
  });

  it("stops the two realms it parts from having been one", () => {
    // Bug: a held border that did not exist before the child split from its mother.
    const free = at(23, 0.5);
    const cells = cellsFor(free);
    const split = historyOf(free).events.find((e) => e.kind === "split");
    if (split?.kind !== "split") throw new Error("Seed 23 has no split.");
    const line = [...cells.lines.values()].find(
      (l) => [cells.cells[l.a].owner, cells.cells[l.b].owner].sort().join() === [split.realm, split.from].sort().join(),
    );
    if (!line) throw new Error("Mother and child do not meet.");
    const ring = ringRound(free, [...line.segments]);
    const held = at(23, 0.5, { holds: [{ id: "h", ring }] });
    const again = historyOf(held).events.find((e) => e.kind === "split");
    expect(again?.kind === "split" && again.realm === split.realm && again.from === split.from).toBe(false);
    expectHeld(held, ring);
  });
});

describe("the border forts", () => {
  it("stand on dry land clear of towns, passes, ruins and each other, and each event names a real one", () => {
    // Bug: a fort in a lake or on a town, two forts in a heap, or a story pointing at a fort that is not there.
    for (const seed of SEEDS) {
      const model = at(seed, 1);
      const h = historyOf(model);
      const { grid } = model;
      expect(h.forts.length).toBeGreaterThan(0);
      const nodes = (a: number, b: number): number =>
        Math.sqrt((colOf(grid, a) - colOf(grid, b)) * (colOf(grid, a) - colOf(grid, b)) + (rowOf(grid, a) - rowOf(grid, b)) * (rowOf(grid, a) - rowOf(grid, b)));
      const marks = [...model.settlements, ...model.passes, ...model.ruins].map((m) => nodeOf(grid, m.x, m.y));
      h.forts.forEach((fort, i) => {
        const node = nodeOf(grid, fort.x, fort.y);
        expect(grid.realm[node]).toBeGreaterThanOrEqual(0);
        expect(onSheet(grid, node, SHEET_INSET)).toBe(true);
        expect(fort.id).toBe(`f-${latticeOf(grid, node).join("-")}`);
        expect(Math.min(...marks.map((m) => nodes(node, m)))).toBeGreaterThanOrEqual(2);
        for (const other of h.forts.slice(i + 1)) expect(nodes(node, nodeOf(grid, other.x, other.y))).toBeGreaterThanOrEqual(8);
      });
      expect(new Set(h.forts.map((f) => f.name)).size).toBe(h.forts.length);
      for (const e of h.events) {
        if (e.kind !== "split" && e.fort) expect(h.forts.map((f) => f.id)).toContain(e.fort);
      }
    }
  });
});

describe("a hold when a realm's seat is edited", () => {
  it("still leaves today whole and the held stretch unmoved once the seat is moved or removed", () => {
    // Bug: a hold kept from the old realms breaking the story, or the land, when the seat they grew from moves or goes.
    const plain = at(7, 1);
    const seat = plain.settlements.find((s) => s.id === plain.realms[0].seat);
    if (!seat) throw new Error("No seat.");
    const border = plain.borders[0].points;
    const [x, y] = border[Math.floor(border.length / 2)];
    const ring: Point[] = [[x - 8_000, y - 8_000], [x + 8_000, y - 8_000], [x + 8_000, y + 8_000], [x - 8_000, y + 8_000]];
    const edits: LandEdit[] = [{ of: seat.id, gone: true }, { of: seat.id, name: seat.name, tier: seat.tier, at: [seat.x + 40_000, seat.y + 20_000] }];
    for (const edit of edits) {
      const model = at(7, 1, { edits: [edit], holds: [{ id: "h", ring }] });
      expect(realmEra(model, 1).realm).toBe(model.grid.realm);
      expect(historyOf(model).cells.every((c) => c.held[c.held.length - 1].realm === c.owner)).toBe(true);
      const cells = historyOf(model).cell;
      const held = heldBy(model.grid, cells, [ring]);
      const h = historyOf(model);
      for (const e of h.events) if (e.kind === "take" || e.kind === "dispute") expect(held.cells.has(e.cell)).toBe(false);
    }
  });
});
