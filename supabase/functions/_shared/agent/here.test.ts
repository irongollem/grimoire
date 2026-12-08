import { describe, expect, it } from "vitest";
import { makeHereTool, parseHereInput, type HereToolDeps } from "./here";
import type { SceneView } from "./scene";
import { A, B } from "./speechTestKit";

const PLACE = "44444444-4444-4444-8444-444444444444";
const PARENT = "55555555-5555-4555-8555-555555555555";
const ELSEWHERE = "66666666-6666-4666-8666-666666666666";
const FOLIO = "77777777-7777-4777-8777-777777777777";

const scene = (id: string, over: Partial<SceneView> = {}): SceneView => ({
  id, name: id === PLACE ? "Cellar" : "Elsewhere", kind: null, description: "", within: "Inn", withinId: PARENT,
  beside: [], places: [], characters: [], hasMap: true, ...over,
});

function setup(over: Partial<HereToolDeps> = {}) {
  const writes: Array<{ to: string | null; ids: string[] }> = [];
  const deps: HereToolDeps = {
    campaignId: "c1",
    place: () => PLACE,
    loadScene: async (_c, id) => (id === PLACE || id === ELSEWHERE ? scene(id) : null),
    findRecorded: async (name) => (name.toLowerCase() === "alda" ? [{ id: A, shownName: "Alda" }] : name.toLowerCase() === "bren" ? [{ id: B, shownName: "Bren" }] : []),
    recordedById: async (id) => (id === A ? { id: A, shownName: "Alda" } : null),
    party: { ids: new Set([FOLIO]), names: ["Wren Ashfield", "Folio"] },
    moveCharacters: async (_c, to, ids) => { writes.push({ to, ids }); },
    ...over,
  };
  const tool = makeHereTool(deps);
  return { call: tool.call, writes };
}

describe("parseHereInput", () => {
  it.each([
    ["nothing said", {}],
    ["empty lists", { arrive: [], leave: [] }],
    ["more than eight arriving", { arrive: Array.from({ length: 9 }, (_, i) => `n${i}`) }],
    ["more than eight leaving", { leave: Array.from({ length: 9 }, (_, i) => ({ who: `n${i}` })) }],
    ["a leave without who", { leave: [{ to: PARENT }] }],
    ["a to that is not an id", { leave: [{ who: "Alda", to: "the road" }] }],
  ])("refuses %s", (_t, input) => {
    expect(parseHereInput(input).ok).toBe(false);
  });
});

describe("here", () => {
  // Bug caught: arrivals written somewhere other than the party's place, or not at all.
  it("puts an arriving character at the party's place and says who is here", async () => {
    const t = setup({ loadScene: async (_c, id) => scene(id, { characters: [{ id: A, name: "Alda", occupation: null }] }) });
    const got = await t.call({ arrive: ["Alda"] });
    expect(got.isError).toBe(false);
    expect(t.writes).toEqual([{ to: PLACE, ids: [A] }]);
    expect(JSON.parse(got.content).here_now).toEqual([{ id: A, name: "Alda" }]);
  });

  it("takes an id as well as a name", async () => {
    const t = setup();
    await t.call({ arrive: [A] });
    expect(t.writes).toEqual([{ to: PLACE, ids: [A] }]);
  });

  // Bug caught: a leaver with no destination left in the room, or sent nowhere when there is an enclosing place.
  it("sends a leaver to the place named, else to the place this one is inside of", async () => {
    const t = setup();
    await t.call({ leave: [{ who: "Alda", to: ELSEWHERE }, { who: "Bren" }] });
    expect(t.writes).toEqual([{ to: ELSEWHERE, ids: [A] }, { to: PARENT, ids: [B] }]);
  });

  it("sends a leaver nowhere when this place is inside nothing", async () => {
    const t = setup({ loadScene: async (_c, id) => scene(id, { withinId: null, within: null }) });
    await t.call({ leave: [{ who: "Alda" }] });
    expect(t.writes).toEqual([{ to: null, ids: [A] }]);
  });

  // Bug caught: one good name moved while a bad one in the same call was reported and left behind.
  it("changes nothing at all when one name is unknown, and names it", async () => {
    const t = setup();
    const got = await t.call({ arrive: ["Alda", "Nobody Atall"] });
    expect(got.isError).toBe(true);
    expect(got.content).toContain("Nobody Atall");
    expect(t.writes).toEqual([]);
  });

  it("changes nothing for a destination that is not a place of this campaign", async () => {
    const t = setup();
    const got = await t.call({ leave: [{ who: "Alda", to: "99999999-9999-4999-8999-999999999999" }] });
    expect(got.isError).toBe(true);
    expect(t.writes).toEqual([]);
  });

  // Bug caught: the party's own members moved by here, which would write a party member's id into npcs.
  it.each([["a companion by name", "Folio"], ["the played character by name", "Wren Ashfield"], ["a party member by id", FOLIO]])("refuses %s: the party moves with go_to", async (_t, who) => {
    const t = setup();
    const got = await t.call({ arrive: [who] });
    expect(got.isError).toBe(true);
    expect(got.content).toContain("go_to");
    expect(t.writes).toEqual([]);
  });

  it("refuses when the party has no place yet", async () => {
    const t = setup({ place: () => null });
    const got = await t.call({ arrive: ["Alda"] });
    expect(got.isError).toBe(true);
    expect(got.content).toContain("no place");
    expect(t.writes).toEqual([]);
  });

  it("answers an error, and writes nothing, when the write fails", async () => {
    const t = setup({ moveCharacters: async () => { throw new Error("db down"); } });
    const got = await t.call({ arrive: ["Alda"] });
    expect(got.isError).toBe(true);
  });
});
