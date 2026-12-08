import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { loadHooks } from "./hooksIo";

const C = "00000000-0000-4000-8000-0000000000c1";
const OTHER_C = "00000000-0000-4000-8000-0000000000c2";
const TOWN = "00000000-0000-4000-8000-0000000000a1";
const INN = "00000000-0000-4000-8000-0000000000a2";
const FAR = "00000000-0000-4000-8000-0000000000a3";
const FLOSS = "00000000-0000-4000-8000-0000000000f1";
const q = (n: number) => `00000000-0000-4000-8000-0000000000e${n}`;
const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: q(n), campaign_id: C, title: `Quest ${n}`, status: "undiscovered", giver_npc_id: null, location_id: null, entry_beat_id: `beat-${n}`, created_at: `2026-12-0${n}`, ...over,
});

function world() {
  const fake = createSupabaseFake();
  fake.seed("locations", [
    { id: TOWN, campaign_id: C, name: "Cuptown", parent_id: null },
    { id: INN, campaign_id: C, name: "The Inn", parent_id: TOWN },
    { id: FAR, campaign_id: C, name: "Farhold", parent_id: null },
  ]);
  return fake;
}
const run = (fake: ReturnType<typeof createSupabaseFake>, place: string | null = INN) => loadHooks(fake.client as unknown as SupabaseClient, C, place);

describe("loadHooks", () => {
  // Bug caught: a finished quest, another campaign's, or one with no beat to open at offered as work.
  it("lists only the open quests of this campaign that have a beat to open at", async () => {
    const fake = world();
    fake.seed("quests", [row(1), row(2, { status: "completed" }), row(3, { status: "failed" }), row(4, { campaign_id: OTHER_C }), row(5, { entry_beat_id: null }), row(6, { status: "active" })]);
    expect((await run(fake)).map((h) => h.title).sort()).toEqual(["Quest 1", "Quest 6"]);
  });

  // Bug caught: an active quest whose thread ended or went idle offered again as a Hook, so take_up_quest opened a second thread at its entry beat.
  it("leaves out a quest that has any runtime row or thread, whatever its status", async () => {
    const fake = world();
    fake.seed("quests", [row(1), row(2), row(3), row(4), row(5, { status: "active" })]);
    fake.seed("quest_runtime_state", [
      { campaign_id: C, quest_id: q(1), status: "running" },
      { campaign_id: C, quest_id: q(2), status: "waiting" },
      { campaign_id: C, quest_id: q(3), status: "completed" },
    ]);
    fake.seed("quest_threads", [{ campaign_id: C, quest_id: q(5) }]);
    expect((await run(fake)).map((h) => h.questId)).toEqual([q(4)]);
  });

  // Bug caught: a disguised giver's true name told to the narrator before the reveal.
  it("names the giver by the disguise until it is revealed, and the place by its name", async () => {
    const fake = world();
    fake.seed("npcs", [{ id: FLOSS, campaign_id: C, name: "Floss Truename", disguise_name: "The Stranger", is_revealed: false }]);
    fake.seed("quests", [row(1, { giver_npc_id: FLOSS, location_id: INN })]);
    expect(await run(fake)).toMatchObject([{ giver: "The Stranger", place: "The Inn", placeId: INN, entryBeatId: "beat-1" }]);
  });

  // Bug caught: the nearest work not first, so a quest at the far end of the map crowded out the inn's own.
  it("puts the quest at the party's place before the one above it and the one far away", async () => {
    const fake = world();
    fake.seed("quests", [row(1, { title: "A far", location_id: FAR }), row(2, { title: "B town", location_id: TOWN }), row(3, { title: "C inn", location_id: INN })]);
    expect((await run(fake)).map((h) => h.title)).toEqual(["C inn", "B town", "A far"]);
  });
});
