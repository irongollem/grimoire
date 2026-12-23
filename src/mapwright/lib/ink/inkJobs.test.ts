import { describe, expect, it, vi } from "vitest";
import { createInkQueue, createInkRunner, type InkEnv, type InkReply, type TownRenderJob } from "@/mapwright/lib/ink/inkJobs";
import { fakeMeasurer } from "@/mapwright/lib/ink/opList";
import * as sceneModule from "@/mapwright/lib/ink/scene";
import { recordingCanvases } from "@/mapwright/lib/ink/testCanvas";
import { testTown } from "@/mapwright/lib/ink/testTown";
import { DEFAULT_MOOD } from "@/mapwright/public/ink";
import type { TownModel, TownRecipe } from "@/mapwright/public/town";

const recipe: TownRecipe = { seed: 1456, strokes: [], pins: [], population: 2800, order: null, sprawl: 0.5, fortification: 0.5, greenery: 0.5, locks: [] };
const named = (name: string): TownRecipe => ({ ...recipe, site: { name } });
const job = (over: Partial<TownRenderJob> = {}): TownRenderJob => ({
  kind: "render",
  recipe,
  options: { hand: "quill", paint: "flat", mood: DEFAULT_MOOD, culture: "human", decline: "none", units: "feet", labels: true, furniture: true, pins: [], title: {} },
  size: { width: 400, height: 283 },
  pixelRatio: 1,
  view: null,
  output: "bitmap",
  ...over,
});

/** A recipe as the roll screen holds it: app key order. */
const rolled: TownRecipe = {
  seed: 1456,
  strokes: [{ id: "s1", kind: "river", paths: [[[-400, 20], [0, 35], [400, 10]]], radius: 12 }],
  pins: [
    { id: "p1", kind: "temple", x: 40, y: -60, locationId: "loc-temple", angle: 0.5 },
    { id: "p2", kind: "market", x: 0, y: 0 },
  ],
  population: 2800,
  order: null,
  sprawl: 0.5,
  fortification: 0.5,
  greenery: 0.5,
  locks: [
    {
      id: "k1",
      ring: [[-50, -50], [50, -50], [50, 50], [-50, 50]],
      roads: [{ id: "r1", way: "w1", kind: "street", points: [[-50, 0], [50, 0]], since: [[0.1, 0.1], [0.2, 0.2], [2, 2], [2, 2]], drawn: [{ from: 0.1, named: 0.3 }] }],
      lots: [],
      buildings: [],
      landmarks: [],
      squares: [],
      trees: [1, 2, 3, 0, 2, 0],
      names: { w1: [{ born: 0.3, text: "Tanner Street" }] },
      walls: [],
    },
  ],
  site: { rivers: [{ enter: [-700, 0], leave: [700, 0], width: 24, name: "Aller" }], name: "Docks" },
  names: { town: "Wyrmford", w1: "Tanner Street" },
};
/** `rolled` out of a real jsonb column: the exact output of `select '<its JSON>'::jsonb::text` on the local database. */
const fromPostgres = `{"pins": [{"x": 40, "y": -60, "id": "p1", "kind": "temple", "angle": 0.5, "locationId": "loc-temple"}, {"x": 0, "y": 0, "id": "p2", "kind": "market"}], "seed": 1456, "site": {"name": "Docks", "rivers": [{"name": "Aller", "enter": [-700, 0], "leave": [700, 0], "width": 24}]}, "locks": [{"id": "k1", "lots": [], "ring": [[-50, -50], [50, -50], [50, 50], [-50, 50]], "names": {"w1": [{"born": 0.3, "text": "Tanner Street"}]}, "roads": [{"id": "r1", "way": "w1", "kind": "street", "drawn": [{"from": 0.1, "named": 0.3}], "since": [[0.1, 0.1], [0.2, 0.2], [2, 2], [2, 2]], "points": [[-50, 0], [50, 0]]}], "trees": [1, 2, 3, 0, 2, 0], "walls": [], "squares": [], "buildings": [], "landmarks": []}], "names": {"w1": "Tanner Street", "town": "Wyrmford"}, "order": null, "sprawl": 0.5, "strokes": [{"id": "s1", "kind": "river", "paths": [[[-400, 20], [0, 35], [400, 10]]], "radius": 12}], "greenery": 0.5, "population": 2800, "fortification": 0.5}`;

const townName = (model: TownModel) => model.labels.find((label) => label.id === "town")?.texts[0].text;

/** A device store shared by the runners made over it, as one device is by two visits. */
function device() {
  const kept = new Map<string, TownModel>();
  return {
    kept,
    ticket: vi.fn(async () => 0),
    read: vi.fn(async (key: string) => kept.get(key) ?? null),
    keep: vi.fn(async (key: string, model: TownModel) => void kept.set(key, model)),
  };
}

function visit(towns: InkEnv["towns"]) {
  const canvases = recordingCanvases();
  const generate = vi.fn((_grown: TownRecipe) => testTown());
  const env: InkEnv = {
    makeCanvas: canvases.make,
    loadFonts: async () => [],
    measure: fakeMeasurer,
    generate,
    towns,
    generateLand: () => {
      throw new Error("a town test asked for a land");
    },
    detailLand: () => {
      throw new Error("a town test asked for a land");
    },
    toBitmap: async () => ({}) as ImageBitmap,
    toPng: async () => new Blob(),
  };
  return { run: createInkRunner(env), generate };
}

describe("the ink runner and the towns it keeps", () => {
  it("grows once for two windows of one town with different names (bug: every district regrows its town)", async () => {
    const { run, generate } = visit(device());
    await run(job({ recipe: named("Docks") }));
    await run(job({ recipe: named("Old Ward") }));
    await run(job());
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it("draws the name each job asks for on a held town (bug: one district's title stays on another)", async () => {
    const built = vi.spyOn(sceneModule, "buildScene");
    const { run } = visit(device());
    await run(job({ recipe: named("Docks") }));
    await run(job({ recipe: named("Old Ward") }));
    // The ink layer is cut again, and from a town that goes by the new name.
    expect(built).toHaveBeenCalledTimes(2);
    expect(built.mock.calls.map(([input]) => townName(input.model))).toEqual(["Docks", "Old Ward"]);
    expect(built.mock.calls[1][0].parts).toMatchObject({ ink: true });
    built.mockRestore();
  });

  it("redraws both layers when only the cause changes (bug: Frost picked after Ruined changed only the title plate)", async () => {
    const built = vi.spyOn(sceneModule, "buildScene");
    const { run } = visit(device());
    const ruined = { ...job().options, decline: "ruined" as const };
    await run(job({ options: ruined }));
    await run(job({ options: { ...ruined, cause: "frost" } }));
    expect(built.mock.calls[1][0].parts).toEqual({ base: true, ink: true });
    built.mockRestore();
  });

  it("redraws for a painted burn without growing the town again (bug: a stroke of fire waits for the growing, or is not drawn)", async () => {
    const built = vi.spyOn(sceneModule, "buildScene");
    const { run, generate } = visit(device());
    await run(job());
    await run(job({ options: { ...job().options, scars: [{ id: "b1", kind: "burned", paths: [[[0, 0], [40, 0]]], radius: 40 }] } }));
    expect(generate).toHaveBeenCalledTimes(1);
    expect(built.mock.calls[1][0].parts).toEqual({ base: true, ink: true });
    built.mockRestore();
  });

  it("reads a town grown on an earlier visit instead of growing it (bug: a reopen waits for the growing again)", async () => {
    const towns = device();
    const before = visit(towns);
    await before.run(job({ recipe: named("Docks") }));
    before.run.replied();
    const after = visit(towns);
    const built = vi.spyOn(sceneModule, "buildScene");
    await after.run(job({ recipe: named("Old Ward") }));
    expect(after.generate).not.toHaveBeenCalled();
    expect(townName(built.mock.calls[0][0].model)).toBe("Old Ward");
    built.mockRestore();
  });

  it("stores a grown town only after the reply is posted (bug: storing delays the picture)", async () => {
    const towns = device();
    const { run } = visit(towns);
    const order: string[] = [];
    towns.keep.mockImplementation(async () => void order.push("keep"));
    await new Promise<void>((done) => {
      const queue = createInkQueue(run, (reply: InkReply) => {
        if (!("ok" in reply)) return;
        order.push("reply");
        setTimeout(done, 0);
      });
      queue({ id: 1, job: job() });
    });
    expect(order).toEqual(["reply", "keep"]);
  });

  it("takes the ticket before it grows (bug: a town being grown at sign-out is stored for the next account)", async () => {
    let signOuts = 0;
    const towns = device();
    towns.ticket.mockImplementation(async () => signOuts);
    const { run, generate } = visit(towns);
    generate.mockImplementation(() => {
      signOuts += 1;
      return testTown();
    });
    await run(job());
    run.replied();
    expect(towns.keep.mock.calls[0]).toEqual([expect.any(String), expect.anything(), 0]);
  });

  it("grows once for a recipe and for it as Postgres gives it back (bug: the first window after Keep takes a second slot)", async () => {
    const stored = JSON.parse(fromPostgres) as TownRecipe;
    expect(stored).toEqual(rolled);
    expect(Object.keys(stored)).not.toEqual(Object.keys(rolled));
    const towns = device();
    const rollScreen = visit(towns);
    await rollScreen.run(job({ recipe: rolled }));
    rollScreen.run.replied();
    const window = visit(towns);
    await window.run(job({ recipe: stored }));
    window.run.replied();
    expect(window.generate).not.toHaveBeenCalled();
    expect(towns.kept.size).toBe(1);
  });

  it("takes the ticket before it reads the device (bug: a sign-out during the read still keeps the town)", async () => {
    let signOuts = 0;
    const towns = device();
    towns.ticket.mockImplementation(async () => signOuts);
    towns.read.mockImplementation(async () => {
      signOuts += 1;
      return null;
    });
    const { run } = visit(towns);
    await run(job());
    run.replied();
    expect(towns.keep.mock.calls[0]).toEqual([expect.any(String), expect.anything(), 0]);
  });

  it("stops when disposed during the device read (bug: a closed screen still grows a town)", async () => {
    const towns = device();
    const { run, generate } = visit(towns);
    towns.read.mockImplementation(async () => {
      run.dispose();
      return null;
    });
    await expect(run(job())).rejects.toThrow("stopped");
    expect(generate).not.toHaveBeenCalled();
  });

  it("stores nothing once disposed (bug: a town grown before sign-out is stored after it)", async () => {
    const towns = device();
    const { run } = visit(towns);
    await run(job());
    run.dispose();
    run.replied();
    expect(towns.keep).not.toHaveBeenCalled();
  });

  it("still draws over a store that throws (bug: blocked storage fails the map)", async () => {
    const towns = device();
    towns.read.mockRejectedValue(new Error("SecurityError"));
    towns.keep.mockRejectedValue(new Error("QuotaExceededError"));
    const { run, generate } = visit(towns);
    await expect(run(job())).resolves.toMatchObject({ bitmap: expect.anything() });
    run.replied();
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
