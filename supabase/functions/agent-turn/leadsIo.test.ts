import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { loadLeads } from "./leadsIo";

const C = "00000000-0000-4000-8000-0000000000c1";
const OTHER_C = "00000000-0000-4000-8000-0000000000c2";
const FLOSS = "00000000-0000-4000-8000-0000000000f1";
const TOWN = "00000000-0000-4000-8000-0000000000a1";
const INN = "00000000-0000-4000-8000-0000000000a2";
const FAR = "00000000-0000-4000-8000-0000000000a3";
const ratsBeat = "00000000-0000-4000-8000-0000000000b1";
const q = (n: number) => `00000000-0000-4000-8000-0000000000e${n}`;

function world() {
  const fake = createSupabaseFake();
  fake.seed("locations", [
    { id: TOWN, campaign_id: C, parent_id: null },
    { id: INN, campaign_id: C, parent_id: TOWN },
    { id: FAR, campaign_id: C, parent_id: null },
  ]);
  return fake;
}
const run = (fake: ReturnType<typeof createSupabaseFake>, place: string | null = INN) =>
  loadLeads(fake.client as unknown as SupabaseClient, C, FLOSS, place);
const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: q(n), campaign_id: C, title: `Quest ${n}`, summary: `About ${n}`, status: "undiscovered", giver_npc_id: null, location_id: null,
  entry_beat_id: null, created_at: `2026-12-0${n}`, ...over,
});

describe("loadLeads, the work a character can offer", () => {
  // Bug caught (#1419 4a): Floss had no leads, so she pointed the party at a place the campaign lacks. And a finished
  // quest must not be offered again.
  it("lists the open quests this character gives and not a completed one, another's or another campaign's", async () => {
    const fake = world();
    fake.seed("quests", [
      row(1, { giver_npc_id: FLOSS }),
      row(2, { giver_npc_id: FLOSS, status: "completed" }),
      row(3, { giver_npc_id: "someone-else" }),
      row(4, { giver_npc_id: FLOSS, campaign_id: OTHER_C }),
    ]);
    const text = await run(fake);
    expect(text).toContain("Quest 1: About 1");
    expect(text).not.toContain("Quest 2");
    expect(text).not.toContain("Quest 3");
    expect(text).not.toContain("Quest 4");
  });

  it("says a quest the party has taken up is taken up", async () => {
    const fake = world();
    fake.seed("quests", [row(1, { giver_npc_id: FLOSS })]);
    fake.seed("quest_runtime_state", [{ campaign_id: C, quest_id: q(1), status: "running" }]);
    expect(await run(fake)).toContain("(the party has already taken this up)");
  });
});

describe("loadLeads, a thread that has ended", () => {
  // Bug caught: only running or waiting counted as begun, so a quest whose thread had ended (or only a thread row) read as work nobody took up.
  it("still counts as taken up, from either table", async () => {
    const fake = world();
    fake.seed("quests", [row(1, { giver_npc_id: FLOSS })]);
    fake.seed("quest_runtime_state", [{ campaign_id: C, quest_id: q(1), status: "ended" }]);
    expect(await run(fake)).toContain("taken this up");
    const threaded = world();
    threaded.seed("quests", [row(1, { giver_npc_id: FLOSS })]);
    threaded.seed("quest_threads", [{ campaign_id: C, quest_id: q(1) }]);
    expect(await run(threaded)).toContain("taken this up");
  });
});

describe("loadLeads, the talk a character has heard", () => {
  const rumoured = (fake: ReturnType<typeof createSupabaseFake>, over: Record<string, unknown> = {}, beat: Record<string, unknown> = {}) => {
    fake.seed("quests", [row(1, { location_id: TOWN, entry_beat_id: ratsBeat, ...over })]);
    fake.seed("quest_beats", [{ id: ratsBeat, campaign_id: C, visibility: "rumored", rumor_text: "Folk say the cellars are alive with rats.", reveal_text: "THE BEAT'S OWN TEXT", ...beat }]);
  };

  // Bug caught: a rumour was only heard at the quest's own place, or by every character wherever they stood.
  it("reaches a character under the quest's place and not one elsewhere", async () => {
    const fake = world();
    rumoured(fake);
    expect(await run(fake, INN)).toContain("Folk say the cellars are alive with rats.");
    expect(await run(fake, FAR)).toBe("");
    expect(await run(fake, null)).toBe("");
  });

  // Bug caught: the beat's other text (a reveal) reached a character that only has the talk.
  it("gives rumor_text only", async () => {
    const fake = world();
    rumoured(fake);
    expect(await run(fake)).not.toContain("BEAT'S OWN TEXT");
  });

  it("is not told for a beat that is not rumoured, a quest in play or a finished quest", async () => {
    const hidden = world();
    rumoured(hidden, {}, { visibility: "hidden" });
    expect(await run(hidden)).toBe("");

    const taken = world();
    rumoured(taken);
    taken.seed("quest_runtime_state", [{ campaign_id: C, quest_id: q(1), status: "waiting" }]);
    expect(await run(taken)).toBe("");

    const ended = world();
    rumoured(ended);
    ended.seed("quest_runtime_state", [{ campaign_id: C, quest_id: q(1), status: "ended" }]);
    expect(await run(ended)).toBe("");

    const done = world();
    rumoured(done, { status: "failed" });
    expect(await run(done)).toBe("");
  });
});
