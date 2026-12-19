import { describe, expect, it } from "vitest";
import { type BareLocationCandidate, type BareNpcCandidate, deriveBareRecords } from "./bareRecords";

const doc = (...content: unknown[]) => JSON.stringify({ type: "doc", content });
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

function npc(id: string, over: Partial<BareNpcCandidate> = {}): BareNpcCandidate {
  return { id, name: id, created_at: "2026-01-01T00:00:00Z", appearance: null, personality: null, backstory: null, ...over };
}

function place(id: string, over: Partial<BareLocationCandidate> = {}): BareLocationCandidate {
  return {
    id,
    name: id,
    created_at: "2026-01-01T00:00:00Z",
    description: null,
    player_summary: null,
    image_url: null,
    map_url: null,
    map_layer_url: null,
    ...over,
  };
}

const ids = (result: ReturnType<typeof deriveBareRecords>) => result.rows.map((row) => row.id);

describe("deriveBareRecords", () => {
  it.each(["appearance", "personality", "backstory"] as const)("lists an NPC as bare although its %s is written", (field) => {
    expect(ids(deriveBareRecords([npc("a", { [field]: doc(paragraph("Scarred.")) })], []))).toEqual([]);
  });

  it("hides an NPC that only has a quick-create line in its notes", () => {
    const quick = { ...npc("a"), notes: "A shifty innkeeper", occupation: "Innkeeper" };
    expect(ids(deriveBareRecords([quick], []))).toEqual(["a"]);
  });

  it("counts an empty or whitespace-only document as written", () => {
    const empty = npc("a", { appearance: doc({ type: "paragraph" }), personality: doc(paragraph("   ")), backstory: "  " });
    expect(ids(deriveBareRecords([empty], []))).toEqual(["a"]);
  });

  it("treats a legacy plain-text value as empty", () => {
    expect(ids(deriveBareRecords([npc("a", { backstory: "Born at sea." })], []))).toEqual([]);
  });

  it("treats a field holding only an @mention as empty", () => {
    const mention = doc({ type: "paragraph", content: [{ type: "entityMention", attrs: { id: "n1", entityType: "npc" } }] });
    expect(ids(deriveBareRecords([npc("a", { backstory: mention })], []))).toEqual([]);
  });

  it.each([
    ["description", doc(paragraph("A tavern."))],
    ["player_summary", doc(paragraph("Smells of ale."))],
    ["image_url", "https://x/y.webp"],
    ["map_url", "https://x/map.webp"],
    ["map_layer_url", "https://x/published.webp"],
  ])("lists a place as bare although it has a %s", (field, value) => {
    expect(ids(deriveBareRecords([], [place("p", { [field]: value })]))).toEqual([]);
  });

  it("drops a place whose picture fields are empty strings", () => {
    expect(ids(deriveBareRecords([], [place("p", { image_url: "", map_url: "" })]))).toEqual(["p"]);
  });

  it("orders by kind or oldest first, or reports the capped length as the total", () => {
    const day = (n: number) => `2026-01-${String(n).padStart(2, "0")}T00:00:00Z`;
    const npcs = [1, 3, 5, 7, 9].map((n) => npc(`n${n}`, { created_at: day(n) }));
    const places = [2, 4, 6, 8, 10].map((n) => place(`p${n}`, { created_at: day(n) }));
    const result = deriveBareRecords(npcs, places);
    expect(ids(result)).toEqual(["p10", "n9", "p8", "n7", "p6", "n5", "p4", "n3"]);
    expect(result.total).toBe(10);
  });
});

describe("a place that is a window on another map", () => {
  it("has a map, so it is not bare", () => {
    // Bug: a district shown on its town's map nagged as a place with nothing.
    expect(deriveBareRecords([], [place("a", { map_maker: "window" }), place("b")]).rows.map((r) => r.id)).toEqual(["b"]);
  });
});
