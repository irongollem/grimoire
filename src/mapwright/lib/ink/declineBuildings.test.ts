import { describe, expect, it } from "vitest";
import { falls, fallenShare, stillLit } from "@/mapwright/lib/ink/decline";
import { gapSkips, houseState, patchRing } from "@/mapwright/lib/ink/declineBuildings";
import { landmarkFalls } from "@/mapwright/lib/ink/decline";
import { NIGHT, digestOf, draw, idsIn, landmarkIdWhere, townOf } from "@/mapwright/lib/ink/declineKit";
import { testTown } from "@/mapwright/lib/ink/testTown";
import { CULTURES, DECLINES, DEFAULT_MOOD, type Culture, type Hand } from "@/mapwright/public/ink";

/** Recorded from the buildings' layers as they were before decline existed (testTown at t 1). */
const BEFORE_DECLINE: Record<string, string> = {
  "surveyor/human/day": "a1fa9eff",
  "surveyor/human/night": "c420baaf",
  "surveyor/dwarven/day": "df649a91",
  "surveyor/dwarven/night": "453c2478",
  "surveyor/elven/day": "1b6616a1",
  "surveyor/elven/night": "4a327e4e",
  "surveyor/halfling/day": "70c81f0f",
  "surveyor/halfling/night": "e0f6b1f7",
  "quill/human/day": "cddd96",
  "quill/human/night": "fa1860ca",
  "quill/dwarven/day": "d97a223c",
  "quill/dwarven/night": "9e24e1d8",
  "quill/elven/day": "61d1e23",
  "quill/elven/night": "aefb6648",
  "quill/halfling/day": "ba8e4785",
  "quill/halfling/night": "67b3c171",
  "monk/human/day": "a3b440f6",
  "monk/human/night": "9a0a358",
  "monk/dwarven/day": "4da83685",
  "monk/dwarven/night": "1b68b80f",
  "monk/elven/day": "c0992e28",
  "monk/elven/night": "9a1f6e4a",
  "monk/halfling/day": "40259ecb",
  "monk/halfling/night": "69fe0e82",
};

const HANDS: Hand[] = ["surveyor", "quill", "monk"];

describe("no decline", () => {
  it.each(HANDS.flatMap((hand) => CULTURES.flatMap((culture) => ["day", "night"].map((light) => [hand, culture, light] as const))))(
    "draws %s %s %s exactly as the buildings were drawn before decline existed, with none and with no decline at all",
    (hand, culture, light) => {
      // Bug: a decline step leaking into a recipe that never chose one: every old map redrawn.
      const mood = light === "night" ? NIGHT : DEFAULT_MOOD;
      const want = BEFORE_DECLINE[`${hand}/${culture}/${light}`];
      expect(digestOf(draw(hand, culture, testTown(), "none", mood))).toBe(want);
      expect(digestOf(draw(hand, culture, testTown(), undefined, mood))).toBe(want);
    },
  );

  it("changes the drawing at every other step, in every hand", () => {
    // Bug: a step wired to nothing in one hand, so the slider moves and the buildings do not.
    for (const hand of HANDS) {
      const whole = digestOf(draw(hand, "human", townOf(idsIn("whole", "ruined", 6)), "none"));
      for (const decline of ["ruined", "abandoned"] as const) {
        expect(digestOf(draw(hand, "human", townOf(idsIn("shell", decline, 6)), decline))).not.toBe(whole);
      }
    }
  });
});

describe("which houses fall", () => {
  it("follows the one answer in decline.ts: a shell is a house that falls, and the share grows with the step", () => {
    // Bug: a layer rolling its own dice, so a roof is gone and its window still lit.
    const ids = Array.from({ length: 400 }, (_, i) => `h${i}`);
    const share = (decline: "waning" | "ruined" | "abandoned") => ids.filter((id) => falls(decline, id)).length / ids.length;
    expect(share("waning")).toBeLessThan(share("ruined"));
    expect(share("ruined")).toBeLessThan(share("abandoned"));
    for (const id of ids) {
      expect(houseState("ruined", id) === "shell").toBe(falls("ruined", id));
      expect(houseState("none", id)).toBe("whole");
    }
    expect(Math.abs(share("ruined") - fallenShare("ruined"))).toBeLessThan(0.08);
    // Bug: a step's share changed (ruined 0.62 to 0.26) and every test above still held, since they compare the step to itself.
    const many = Array.from({ length: 3000 }, (_, i) => `x${i}`);
    const among = (decline: "waning" | "ruined" | "abandoned") => many.filter((id) => falls(decline, id)).length / many.length;
    expect(Math.abs(among("waning") - 0.2)).toBeLessThan(0.03);
    expect(Math.abs(among("ruined") - 0.62)).toBeLessThan(0.03);
    expect(Math.abs(among("abandoned") - 0.92)).toBeLessThan(0.03);
  });

  it("makes a waning town's fallen houses patched, with a few already shells", () => {
    // Bug: a waning town drawn as a ruined one, or with no roof mended at all.
    const states = Array.from({ length: 600 }, (_, i) => houseState("waning", `h${i}`));
    expect(states.filter((s) => s === "patched").length).toBeGreaterThan(40);
    expect(states.filter((s) => s === "shell").length).toBeLessThan(states.filter((s) => s === "patched").length);
    expect(states.filter((s) => s === "shell").length).toBeGreaterThan(0);
  });

  it("never makes a ring of wall all gaps, and gives the same gaps to the same house", () => {
    // Bug: a shell that vanishes (every edge fallen) or whose gaps move at a redraw.
    for (let i = 0; i < 200; i++) {
      const skip = gapSkips("abandoned", `h${i}`, 4);
      if (skip) expect(skip.some((s) => !s)).toBe(true);
      expect(gapSkips("abandoned", `h${i}`, 4)).toEqual(skip);
    }
    const gaps = (decline: "ruined" | "abandoned") => Array.from({ length: 200 }, (_, i) => gapSkips(decline, `h${i}`, 4)?.filter(Boolean).length ?? 0).reduce((a, b) => a + b, 0);
    expect(gaps("abandoned")).toBeGreaterThan(gaps("ruined"));
  });

  it("lays a patch inside the roof it mends", () => {
    // Bug: a patch that overhangs the roof.
    const ring: [number, number][] = [[0, 0], [10, 0], [10, 6], [0, 6]];
    for (const [x, y] of patchRing(ring)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(10);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(6);
    }
  });
});

describe("a fallen house in plan", () => {
  const roofTicks = (hand: Hand, culture: Culture, ids: string[], decline: "ruined" | "waning" | "abandoned") =>
    draw(hand, culture, townOf(ids), decline).spy.calls.filter((c) => c.stroke.id === "building-roof").length;

  it.each(CULTURES.flatMap((culture) => ["surveyor", "quill"].map((hand) => [culture, hand as Hand] as const)))(
    "leaves a %s shell in the %s hand with no roof, and a whole house with one",
    (culture, hand) => {
      // Bug: a shell that keeps its ridge, or a standing house that loses it.
      const shells = idsIn("shell", "ruined", 8);
      const whole = idsIn("whole", "ruined", 8);
      expect(roofTicks(hand, culture, shells, "ruined")).toBe(0);
      expect(roofTicks(hand, culture, whole, "ruined")).toBeGreaterThan(0);
    },
  );

  it("draws a shell's wall with a finer wall inside it and rubble, a whole house with neither", () => {
    // Bug: a shell that is only a house outline, which reads as a house.
    const shell = draw("surveyor", "human", townOf(idsIn("shell", "ruined", 8)), "ruined").spy.calls;
    const whole = draw("surveyor", "human", townOf(idsIn("whole", "ruined", 8)), "ruined").spy.calls;
    expect(shell.filter((c) => c.stroke.id === "building-inner")).toHaveLength(8);
    expect(shell.filter((c) => c.stroke.id === "rubble").length).toBeGreaterThanOrEqual(8);
    expect(whole.filter((c) => c.stroke.id === "building-inner" || c.stroke.id === "rubble")).toHaveLength(0);
  });

  it("counts as many shells as the one answer says, in a town of both", () => {
    // Bug: the plan deciding for itself which houses are shells.
    const ids = Array.from({ length: 48 }, (_, i) => `h${i}`);
    const inner = draw("surveyor", "human", townOf(ids), "ruined").spy.calls.filter((c) => c.stroke.id === "building-inner").length;
    expect(inner).toBe(ids.filter((id) => falls("ruined", id)).length);
  });

  it("mends a waning roof: the patch is there and the ridge is not", () => {
    // Bug: a waning town with whole roofs, or one that keeps the ridge of a roof it patched.
    const patched = idsIn("patched", "waning", 8);
    const drawn = draw("surveyor", "human", townOf(patched), "waning");
    expect(drawn.spy.calls.filter((c) => c.stroke.id === "building-patch").length).toBeGreaterThanOrEqual(8);
    expect(drawn.spy.calls.filter((c) => c.stroke.id === "building-roof")).toHaveLength(0);
  });
});

describe("a mended roof from a city's height", () => {
  it("is one wash in the patch colour and no second wash per house", () => {
    // Bug: a separate patch wash for every mended house at city height: its own pigment breaks the wash groups and doubled the ink time at 50,000 souls.
    const patched = idsIn("patched", "waning", 8);
    const town = townOf(patched);
    const city = { cx: 0, cy: 0, width: 40000 };
    const drawn = draw("surveyor", "human", town, "waning", DEFAULT_MOOD, city);
    const whole = draw("surveyor", "human", town, "none", DEFAULT_MOOD, city);
    expect(drawn.spy.calls.filter((c) => c.stroke.id === "building-patch")).toHaveLength(0);
    expect(drawn.washes.length).toBeLessThanOrEqual(whole.washes.length);
    expect(digestOf(drawn)).not.toBe(digestOf(whole));
  });
});

describe("a fallen landmark", () => {
  function temple(id: string) {
    const town = testTown();
    const mine = { ...town.landmarks[0], id };
    town.landmarks = [mine];
    town.walls = [];
    return town;
  }
  const outlines = (id: string, decline: "none" | "abandoned") => draw("surveyor", "human", temple(id), decline).spy.calls.filter((c) => c.stroke.id === "landmark" && c.kind === "edges");

  it("keeps every part of the temple, so it is still a temple, and loses its roof", () => {
    // Bug: a fallen temple drawn as a house shell, or with its transept missing.
    const fallen = landmarkIdWhere(true, "abandoned");
    const kept = landmarkIdWhere(false, "abandoned");
    const parts = testTown().landmarks[0].stages.at(-1)!.parts.length;
    const broken = outlines(fallen, "abandoned");
    expect(broken).toHaveLength(parts);
    expect(broken.map((c) => c.pts)).toEqual(outlines(fallen, "none").map((c) => c.pts));
    for (const c of broken) expect(c.skip?.every(Boolean) ?? false).toBe(false);
    const ticks = (id: string) => draw("surveyor", "human", temple(id), "abandoned").spy.calls.filter((c) => c.stroke.id === "landmark-roof").length;
    expect(ticks(fallen)).toBe(0);
    expect(ticks(kept)).toBeGreaterThan(0);
  });

  it("falls after the houses at every step, and not at all while waning", () => {
    // Bug: a landmark that falls with the houses around it, or a temple lost while the town is only thinning.
    const ids = Array.from({ length: 800 }, (_, i) => i);
    const count = (of: (i: number) => boolean) => ids.filter(of).length;
    const lm = (d: "waning" | "ruined" | "abandoned") => count((i) => landmarkFalls(d, `L${i}`));
    const hs = (d: "waning" | "ruined" | "abandoned") => count((i) => falls(d, `h${i}`));
    expect(lm("waning")).toBe(0);
    expect(lm("ruined")).toBeGreaterThan(0);
    expect(lm("ruined")).toBeLessThan(hs("ruined") * 0.6);
    expect(lm("abandoned")).toBeGreaterThan(lm("ruined"));
    expect(lm("abandoned")).toBeLessThan(hs("abandoned"));
  });
});

describe("lights in a decline", () => {
  const lit = (decline: "none" | "waning" | "ruined" | "abandoned", ids: string[], hand: Hand = "surveyor") => {
    const drawn = draw(hand, "human", townOf(ids), decline, NIGHT);
    return hand === "monk"
      ? drawn.ops.flatMap((op) => (op.t === "fill" && op.alpha === 0.95 ? [op] : [])).length
      : drawn.ops.reduce((sum, op) => sum + (op.t === "discs" && op.alpha === 0.95 ? op.xyr.length / 3 : 0), 0);
  };
  const town48 = Array.from({ length: 48 }, (_, i) => `h${i}`);

  it("has fewer lit windows at every step down, and none in a town of shells", () => {
    // Bug: a ruined town glowing like a market town at night.
    const steps = DECLINES.map((d) => lit(d, town48));
    expect(steps[0]).toBeGreaterThan(steps[1]);
    expect(steps[1]).toBeGreaterThan(steps[2]);
    expect(steps[2]).toBeGreaterThan(steps[3]);
    expect(lit("abandoned", idsIn("shell", "abandoned", 40))).toBe(0);
    expect(steps[1] / steps[0]).toBeGreaterThan(0.3);
    expect(steps[1] / steps[0]).toBeLessThan(0.7);
  });

  it("asks the same question of a house in the lights as in the roofs", () => {
    // Bug: a shell with a lit window.
    for (let i = 0; i < 300; i++) if (falls("ruined", `h${i}`)) expect(stillLit("ruined", `h${i}`)).toBe(false);
    expect(stillLit("none", "h1")).toBe(true);
  });

  it("lights fewer windows in the monk's elevation too", () => {
    // Bug: the plan's lights thinned and the elevation's not.
    const night = (decline: "none" | "abandoned") => lit(decline, town48, "monk");
    expect(night("abandoned")).toBeLessThan(night("none"));
  });
});

describe("the monk's fallen house", () => {
  const roofWashes = (ids: string[], decline: "ruined" | "waning") => draw("monk", "human", townOf(ids), decline).washes.filter((w) => w.id === "standing-roof").length;

  it.each(CULTURES)("stands a %s shell with no roof wash and a whole house with one", (culture) => {
    // Bug: a shell with a roof on it in the elevation.
    const roofs = (ids: string[]) => draw("monk", culture, townOf(ids), "ruined").washes.filter((w) => w.id === "standing-roof" || w.id === "standing-roof-shade").length;
    expect(roofs(idsIn("shell", "ruined", 8))).toBe(0);
    if (culture === "human") expect(roofs(idsIn("whole", "ruined", 8))).toBeGreaterThan(0);
  });

  it("mends a waning roof with a patch of another colour", () => {
    // Bug: a waning elevation indistinguishable from none.
    expect(draw("monk", "human", townOf(idsIn("patched", "waning", 8)), "waning").washes.filter((w) => w.id === "standing-patch")).toHaveLength(8);
    expect(roofWashes(idsIn("whole", "waning", 8), "waning")).toBeGreaterThan(0);
  });

  it("breaks the top of a shell: its wall edges are drawn open, not as a closed house outline", () => {
    // Bug: a shell that is a house with the roof wash left off.
    const calls = draw("monk", "human", townOf(idsIn("shell", "ruined", 4)), "ruined").spy.calls.filter((c) => c.kind === "edges");
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => !c.closed)).toBe(true);
  });
});

describe("gardens of the fallen", () => {
  const scrub = (culture: Culture, hand: Hand, ids: string[], decline: "ruined") => draw(hand, culture, townOf(ids), decline).spy.calls.filter((c) => c.stroke.id === "scrub").length;

  it.each([
    ["elven", "surveyor"],
    ["halfling", "surveyor"],
    ["elven", "monk"],
    ["halfling", "monk"],
  ] as const)("goes to scrub beside a fallen %s house in the %s hand, and not beside a whole one", (culture, hand) => {
    // Bug: a garden flourishing beside a shell.
    expect(scrub(culture, hand, idsIn("shell", "ruined", 40), "ruined")).toBeGreaterThan(0);
    expect(scrub(culture, hand, idsIn("whole", "ruined", 40), "ruined")).toBe(0);
  });
});

describe("the monk's wall towers in a decline", () => {
  const towersOnly = () => {
    const town = testTown();
    town.buildings = [];
    town.landmarks = [];
    return town;
  };
  const shades = (decline: "none" | "abandoned") =>
    draw("monk", "human", towersOnly(), decline).washes.filter((w) => w.id === "standing-shade").length;

  it("lose the towers that fell, as the plan hands' walls lose their runs", () => {
    // Bug: a broken wall whose towers all stand upright in the monk's hand, a ruin with a pristine rampart.
    const whole = shades("none");
    expect(whole).toBeGreaterThan(0);
    expect(shades("abandoned")).toBeLessThan(whole);
  });
});
