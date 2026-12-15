import { describe, expect, it } from "vitest";
import type { Coins, HandsChange } from "../_shared/agent/hands.ts";
import { makeTurnTools, THING_FIRST_TEXT, type FiledFact, type TurnToolsInput } from "./turnTools";
import { NO_QUESTS, type QuestMove } from "../_shared/agent/quests";
import type { FightPlan, FightState } from "../_shared/agent/fight";
import type { FightChange } from "../_shared/agent/fightChange";
import type { CallOffHow } from "../_shared/agent/callOffFight";
import type { PendingRoll } from "../_shared/agent/playerRoll";
import type { SessionRow } from "./turnTypes";
import type { CallModel } from "../_shared/agent/types";
import { NO_CANON_HERE, type BroughtOut } from "../_shared/agent/canon";
import { NO_CHECK_MATERIAL } from "../_shared/agent/canonCheck";
import type { PreppedBack } from "../_shared/agent/downtime";
import type { DowntimeDeckBack } from "../../../src/types/downtime.types";
import { campaignTerrains, campaignWays } from "../../../src/rules/travelSpeed.ts";

const CAMPAIGN = "00000000-0000-4000-8000-0000000000c1";
const PLACE = "00000000-0000-4000-8000-0000000000a5";
const FAR = "00000000-0000-4000-8000-0000000000a6";
const FIGHT = "00000000-0000-4000-8000-0000000000f7";
const MEMBER = "00000000-0000-4000-8000-0000000000e1";
const HONEYCOMB_ID = "00000000-0000-4000-8000-0000000000d7";
const PLACED = "00000000-0000-4000-8000-0000000000b9";
const ATTIC_FIGHT = "00000000-0000-4000-8000-0000000000f8";
const session: SessionRow = {
  id: "00000000-0000-4000-8000-0000000000a1",
  user_id: "00000000-0000-4000-8000-0000000000d1",
  campaign_id: CAMPAIGN,
  summary: null,
  summary_through_seq: 0,
  campaign_session_id: null,
  opened_play_session: false,
  left_at: null, updated_at: "2026-11-18T20:00:00Z",
  pressure_clock_id: null,
  party_member_id: null,
  pending_roll: null,
  fight_encounter_id: null,
};

const HANDOUT = "00000000-0000-4000-8000-0000000000f2";
const PICTURED = "00000000-0000-4000-8000-0000000000f1";
const SHOWN_PLACE = "00000000-0000-4000-8000-0000000000f3";

type HandsFixture = Omit<NonNullable<TurnToolsInput["hands"]>, "memberId" | "onChange">;

function build(quests: TurnToolsInput["quests"] = null, played = false, hands: HandsFixture | null = null, canon: Partial<TurnToolsInput["canon"]> = {}, startedAt: string | null = null, correcting = false, fightSet: { fight: FightState; rolled: boolean | null } | null = null, deck: PreppedBack[] | null = null) {
  const dealt: DowntimeDeckBack[] = [];
  const brought: BroughtOut[] = [];
  const handed: HandsChange[] = [];
  const handedOut: string[] = [];
  const placesShared: Array<{ id: string; withMap: boolean }> = [];
  const asked: PendingRoll[] = [];
  const fights: FightPlan[] = [];
  const calls: string[] = [];
  const filed: FiledFact[] = [];
  const moves: Array<{ id: string; name: string }> = [];
  const callModel: CallModel = async () => {
    throw new Error("no model in this test");
  };
  const mapReads = { count: 0 };
  const arrivals: string[] = [];
  const sceneKinds: Record<string, string> = {};
  const scenePlaces: Record<string, { id: string; name: string }[]> = {};
  let setPlaceFails = false;
  const passed: number[] = [];
  const onRoad: boolean[] = [];
  const takenBack: number[] = [];
  const calledOff: CallOffHow[] = [];
  const changed: FightChange[] = [];
  const turn = makeTurnTools({
    deps: {
      tools: [{ name: "search", description: "", inputSchema: {} }],
      findCharacters: async () => [],
    findHazard: async () => null,
      isTableMadeCharacter: async () => false,
      callTool: async (name) => {
        calls.push(`campaign:${name}`);
        return { content: "from the campaign", isError: false };
      },
      loadSpeaker: async () => null,
      loadScene: async (_c, id) => ({ id, name: "Cellar", kind: sceneKinds[id] ?? null, description: "", within: null, withinId: null, beside: [], places: scenePlaces[id] ?? [], characters: [], hasMap: true }),
      moveParty: {
        setPlace: async (_c, id) => { if (setPlaceFails) throw new Error("denied"); arrivals.push(`place:${id}`); },
        revealRoom: async (_c, id) => { arrivals.push(`reveal:${id}`); },
        seatParty: async (_c, id, members) => { arrivals.push(`seat:${id}:${members.join(",")}`); },
      },
      charactersAt: async () => [],
      moveCharacters: async () => {},
      fileFact: async () => ({ id: "00000000-0000-4000-8000-00000000f001" }),
    },
    campaignId: CAMPAIGN,
    session,
    startedAt,
    stored: [],
    provider: "openai",
    model: "m1",
    callModel,
    onMove: (p) => moves.push(p),
    peoples: [],
    canon: {
      here: NO_CANON_HERE,
      lookup: async () => [],
      material: async () => NO_CHECK_MATERIAL,
      judge: null,
      onBroughtOut: (b) => { brought.push(b); },
      ...canon,
    },
    onIntroduce: () => {},
    fightChange: fightSet === null || fightSet.fight.phase !== "running" ? null : { fight: fightSet.fight, budget: null, rolled: fightSet.rolled, onChange: (c) => { changed.push(c); } },
    callOffFight: fightSet === null ? null : { fight: fightSet.fight, onCallOff: (how) => { calledOff.push(how); } },
    hitPoints: null,
    hands: hands === null ? null : { memberId: MEMBER, ...hands, onChange: (change) => { handed.push(change); } },
    filed,
    quests,
    askRoll: played ? (pending) => asked.push(pending) : null,
    onDaysPassed: (days, road) => { passed.push(days); onRoad.push(road); },
    onDaysTakenBack: (days) => { takenBack.push(days); },
    correcting,
    downtime: deck === null ? null : { backs: async () => deck, roll: () => 1, onDrawn: ({ back }) => { if (back !== null) dealt.push(back); } },
    travel: {
      // The die only seeds the engine; seed 1 is a 3 on a d4.
      roll: () => 1,
      map: async () => {
        mapReads.count += 1;
        return {
          places: [{ id: PLACE, name: "Cellar", parentId: null }, { id: FAR, name: "Farholt", parentId: null }],
          roads: [{ id: "r1", from_location_id: PLACE, to_location_id: FAR, distance: 48, unit: "mi" as const, name: "", going: "road" as const, terrain: "road", roll_table_id: "t2", hours: null }],
          food: null,
          terrains: campaignTerrains([]),
          ways: campaignWays([]),
          companionSpeed: () => null, openLand: { terrain: "difficult", winding: 1 }, mapOf: async () => null,
          roadTables: [{ roadId: "r1", table: { id: "t2", name: "The long road", dice: "1d4", entries: [{ min: 1, max: 4, label: "Pilgrims, {{table:11111111-1111-4111-8111-111111111111}}", notes: null, encounterId: null }] } }],
          nestedTables: [{ id: "11111111-1111-4111-8111-111111111111", name: "Carrying", dice: null, entries: [{ min: 0, max: 0, label: "salt", notes: null, encounterId: null }] }],
          tables: [{ id: "t1", name: "Farholt road", dice: "1d4", placeId: FAR, entries: [{ min: 1, max: 2, label: "A lame horse", notes: null, encounterId: null }, { min: 3, max: 4, label: "Wolves", notes: null, encounterId: null }] }],
        };
      },
    },
    show: played
      ? {
        handouts: [{ id: HANDOUT, title: "The Guild's letter" }],
        picture: async (_what, id) => (id === PICTURED ? { title: "Honeycomb", url: "https://assets.example/h.webp" } : null),
        place: async (id) => (id === SHOWN_PLACE ? { title: "The Salt Hall", url: "https://assets.example/s.webp", hasMapPicture: true, mapShared: false, hasNook: false } : null),
        onPlace: (place) => { placesShared.push(place); },
        onHandout: (handout) => { handedOut.push(handout.id); },
      }
      : null,
    fight: played ? { view: { prepared: [{ id: FIGHT, name: "The cellar rats", creatures: "" }], fight: null }, viewAt: async () => ({ prepared: [{ id: ATTIC_FIGHT, name: "The attic bats", creatures: "" }], fight: null }), onStart: (plan) => { fights.push(plan); }, statless: async () => ({ monsters: [], people: [] }), profiles: async () => [] } : null,
  });
  return { turn, dealt, calls, filed, moves, asked, fights, handed, handedOut, placesShared, mapReads, passed, onRoad, takenBack, brought, calledOff, changed, arrivals, sceneKinds, scenePlaces, failPlace: () => { setPlaceFails = true; } };
}

const PREPPED: PreppedBack = {
  rewardName: "Sela",
  back: { id: "b1", campaign_id: CAMPAIGN, activity_key: "carouse", reward_type: "npc", reward_id: "00000000-0000-4000-8000-0000000000aa", is_recurring: false, position: 0, consumed_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
};

describe("makeTurnTools", () => {
  // Bug caught: the tool offered with nothing behind it (a fight, or a campaign that switched the rule off).
  it("offers downtime only when the deck is wired in", () => {
    expect(build().turn.tools.map((t) => t.name)).not.toContain("downtime");
    expect(build(null, false, null, {}, null, false, null, []).turn.tools.map((t) => t.name)).toContain("downtime");
  });

  // Bug caught: a second event drawn for the same days, and a second back dealt (and later used up) for one story beat.
  it("refuses a second draw in one reply and deals only the first back", async () => {
    const { turn, dealt } = build(null, false, null, {}, null, false, null, [PREPPED, { ...PREPPED, back: { ...PREPPED.back, id: "b2", position: 1 } }]);
    const first = await turn.callTool("downtime", { activity: "carouse" });
    expect(first.isError).toBe(false);
    const second = await turn.callTool("downtime", { activity: "carouse" });
    expect(second.isError).toBe(true);
    expect(dealt.map((b) => b.id)).toEqual(["b1"]);
  });

  // Bug caught: two draws in one model step (its calls run together) both passing the one-draw check before either
  // was counted, so one reply drew two events and dealt two backs.
  it("draws once when two draws of one step run together", async () => {
    const { turn, dealt } = build(null, false, null, {}, null, false, null, [PREPPED, { ...PREPPED, back: { ...PREPPED.back, id: "b2", position: 1 } }]);
    const answers = await Promise.all([turn.callTool("downtime", { activity: "carouse" }), turn.callTool("downtime", { activity: "carouse" })]);
    expect(answers.map((a) => a.isError).sort()).toEqual([false, true]);
    expect(dealt.map((b) => b.id)).toEqual(["b1"]);
  });

  // Bug caught: an empty deck or a bad key using up the one draw of the reply, so a retry with a real activity is refused.
  it("lets the narrator ask again after an activity that is not one", async () => {
    const { turn } = build(null, false, null, {}, null, false, null, []);
    expect((await turn.callTool("downtime", { activity: "knitting" })).isError).toBe(true);
    expect((await turn.callTool("downtime", { activity: "carouse" })).isError).toBe(false);
  });

  // Bug caught: a seed draw reporting a back as dealt, which the kept turn would then try to use up.
  it("reports no back as dealt when the deck gave a seed", async () => {
    const { turn, dealt } = build(null, false, null, {}, null, false, null, []);
    await turn.callTool("downtime", { activity: "carouse" });
    expect(dealt).toEqual([]);
  });

  it("offers the campaign's tools, speech, go_to and record together, or the narrator loses one of them", () => {
    const names = build().turn.tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["search", "speak", "act", "go_to", "record"]));
  });

  // Bug caught: a journey measured from where the turn began, after the story had already moved the party on.
  it("measures a journey from where the party stands now, after a move in the same turn", async () => {
    const { turn } = build();
    expect((await turn.callTool("travel", { to_place_id: FAR })).isError).toBe(true);
    await turn.callTool("go_to", { location_id: PLACE });
    const answer = await turn.callTool("travel", { to_place_id: FAR });
    expect(answer.isError).toBe(false);
    // PHB 2014 "Travel Pace": 24 miles a day at a normal pace, so 48 miles is two days.
    expect(answer.content).toContain("By road from Cellar to Farholt: 48 mi, 2 days");
  });

  // Bug caught: the campaign's places and roads read again for every destination the narrator asks about.
  it("reads the campaign's roads once a turn, however many journeys are asked about", async () => {
    const { turn, mapReads } = build();
    await turn.callTool("go_to", { location_id: PLACE });
    await turn.callTool("travel", { to_place_id: FAR });
    await turn.callTool("travel", { to_place_id: FAR, pace: "fast" });
    expect(mapReads.count).toBe(1);
  });

  // Bug caught: the narrator rolling on a table from another campaign, or one it made up, and being answered.
  it("rolls on a table the campaign placed, with the die it is handed, and on no other", async () => {
    const { turn } = build();
    expect((await turn.callTool("roll_table", { table_id: "t1" })).content).toContain("Rolled 3 on \"Farholt road\" (1d4): Wolves");
    // Bug caught: a table named inside an entry left as its token, because the turn rolled without the loaded tables.
    expect((await turn.callTool("roll_table", { table_id: "t2" })).content).toContain("Pilgrims, salt");
    expect((await turn.callTool("roll_table", { table_id: "t9" })).isError).toBe(true);
  });

  // Bug caught: days in a town eating rations, because every pass of days was taken for travel; or a travel flag
  // that never reached the turn's effects, so the road's rations were never eaten.
  it("passes days on the road only when the narrator says so, and refuses a flag that is not a boolean", async () => {
    const town = build();
    await town.turn.callTool("pass_days", { days: 2 });
    expect(town.onRoad).toEqual([false]);
    const road = build();
    await road.turn.callTool("pass_days", { days: 2, on_the_road: true });
    expect(road.onRoad).toEqual([true]);
    const odd = build();
    expect((await odd.turn.callTool("pass_days", { days: 2, on_the_road: "yes" })).isError).toBe(true);
    expect(odd.passed).toEqual([]);
  });

  // Bug caught: the date moved twice for days the story told once, because the narrator called the tool again.
  it("passes days once a turn and refuses a second call", async () => {
    const { turn, passed } = build();
    expect((await turn.callTool("pass_days", { days: 3 })).isError).toBe(false);
    expect((await turn.callTool("pass_days", { days: 3 })).isError).toBe(true);
    expect(passed).toEqual([3]);
  });

  // Bug caught: a player's ordinary turn (or the Narrator on its own) putting the date back; only a correction may.
  it("offers take_days_back in a correction turn only, and refuses it anywhere else", async () => {
    const plain = build();
    expect(plain.turn.tools.map((t) => t.name)).not.toContain("take_days_back");
    expect((await plain.turn.callTool("take_days_back", { days: 2 })).isError).toBe(true);
    expect(plain.takenBack).toEqual([]);
    const fixing = build(null, false, null, {}, null, true);
    expect(fixing.turn.tools.map((t) => t.name)).toContain("take_days_back");
  });

  // Bug caught: the date put back twice for days the correction took back once.
  it("takes days back once a reply and refuses a second call", async () => {
    const { turn, takenBack } = build(null, false, null, {}, null, true);
    expect((await turn.callTool("take_days_back", { days: 3 })).isError).toBe(false);
    expect((await turn.callTool("take_days_back", { days: 2 })).isError).toBe(true);
    expect(takenBack).toEqual([3]);
  });

  // Bug caught: the date shoved both ways in one reply, so the net move is nobody's reading of the story.
  it("refuses taking days back after pass_days in the same reply, and pass_days after taking them back", async () => {
    const a = build(null, false, null, {}, null, true);
    expect((await a.turn.callTool("pass_days", { days: 3 })).isError).toBe(false);
    expect((await a.turn.callTool("take_days_back", { days: 2 })).isError).toBe(true);
    expect(a.takenBack).toEqual([]);
    const b = build(null, false, null, {}, null, true);
    expect((await b.turn.callTool("take_days_back", { days: 2 })).isError).toBe(false);
    expect((await b.turn.callTool("pass_days", { days: 3 })).isError).toBe(true);
    expect(b.passed).toEqual([]);
  });

  // Bug caught: a count outside 1 to 60 reaching the database, which then refuses the whole move.
  it("refuses a count out of range", async () => {
    const { turn, takenBack } = build(null, false, null, {}, null, true);
    expect((await turn.callTool("take_days_back", { days: 61 })).isError).toBe(true);
    expect((await turn.callTool("take_days_back", { days: 0 })).isError).toBe(true);
    expect(takenBack).toEqual([]);
  });

  // Bug caught: a held payoff fired where the tool is not offered (a fight on the board), answered as a quest tool.
  it("refuses fire_consequence when it is not offered, queuing nothing", async () => {
    const queued: QuestMove[] = [];
    const { turn } = build({ state: NO_QUESTS, queued });
    const answer = await turn.callTool("fire_consequence", { event_id: "00000000-0000-4000-8000-000000000e01" });
    expect(answer).toMatchObject({ isError: true, content: expect.stringContaining("fight") });
    expect(queued).toEqual([]);
    expect(turn.tools.map((t) => t.name)).not.toContain("fire_consequence");
  });

  it("runs record itself and never hands it to the campaign's tools, which would answer 'unknown tool'", async () => {
    const { turn, calls, filed } = build();
    const answer = await turn.callTool("record", { fact: "Wren holds the key." });
    expect(answer.isError).toBe(false);
    expect(filed).toEqual([{ id: "00000000-0000-4000-8000-00000000f001", body: "Wren holds the key.", hidden: false }]);
    expect(calls).toEqual([]);
  });

  it("writes the campaign's place at once, then reveals the room and seats the party, so the move stands whatever the turn does", async () => {
    // Bug caught: the move waiting for the kept turn, so a failed turn left the campaign (and the next turn) at the old place.
    const { turn, arrivals } = build();
    const answer = await turn.callTool("go_to", { location_id: PLACE });
    expect(answer.isError).toBe(false);
    expect(arrivals).toEqual([`place:${PLACE}`, `reveal:${PLACE}`, `seat:${PLACE}:`]);
  });

  it("refuses a city, a region and a district with places inside as too wide to stand in, names them, and moves nobody", async () => {
    // Bug caught: the party "standing in" a city, which no map, no room and no scene can show.
    for (const kind of ["city", "region", "district", "village", "world"]) {
      const { turn, arrivals, moves, sceneKinds, scenePlaces } = build();
      sceneKinds[PLACE] = kind;
      scenePlaces[PLACE] = [{ id: "00000000-0000-4000-8000-0000000000b1", name: "The Gate Inn" }];
      const answer = await turn.callTool("go_to", { location_id: PLACE });
      expect(answer.isError).toBe(true);
      expect(answer.content).toContain(`is a ${kind}, too wide to stand in`);
      // Bug caught: a refusal that leaves the narrator to look the places up, a step per journey's end.
      expect(answer.content).toContain("The Gate Inn (00000000-0000-4000-8000-0000000000b1)");
      expect(arrivals).toEqual([]);
      expect(moves).toEqual([]);
    }
  });

  it("lets the party into a town with no place of its own on record, or a journey to it could never end", async () => {
    const { turn, arrivals, sceneKinds } = build();
    sceneKinds[PLACE] = "town";
    expect((await turn.callTool("go_to", { location_id: PLACE })).isError).toBe(false);
    expect(arrivals[0]).toBe(`place:${PLACE}`);
  });

  it("lets the party stand in a wilderness, a tavern, a room and a place of no type", async () => {
    // Bug caught: the refusal reaching past the cities, so the party could not enter the woods or a taproom.
    for (const kind of ["wilderness", "tavern", "room", "other"]) {
      const { turn, sceneKinds } = build();
      sceneKinds[PLACE] = kind;
      expect((await turn.callTool("go_to", { location_id: PLACE })).isError).toBe(false);
    }
  });

  it("does not move when the campaign's place cannot be written", async () => {
    // Bug caught: telling the narrator the party arrived when the campaign still has them at the old place.
    const { turn, arrivals, moves, failPlace } = build();
    failPlace();
    const answer = await turn.callTool("go_to", { location_id: PLACE });
    expect(answer.isError).toBe(true);
    expect(arrivals).toEqual([]);
    expect(moves).toEqual([]);
  });

  it("runs go_to itself and reports the arrival", async () => {
    const { turn, moves, calls } = build();
    await turn.callTool("go_to", { location_id: PLACE });
    expect(moves).toEqual([{ id: PLACE, name: "Cellar" }]);
    expect(calls).toEqual([]);
  });

  it("sends any other tool to the campaign's own", async () => {
    const { turn, calls } = build();
    await turn.callTool("search", {});
    expect(calls).toEqual(["campaign:search"]);
  });

  it("runs a quest tool itself and never hands it to the campaign's tools, which would answer 'unknown tool'", async () => {
    const queued: QuestMove[] = [];
    const { turn, calls } = build({ state: NO_QUESTS, queued });
    expect(turn.tools.map((t) => t.name)).toContain("quest_route");
    const answer = await turn.callTool("pressure", { stop: true });
    expect(answer.isError).toBe(false);
    expect(queued).toEqual([{ kind: "pressure", mode: "stop" }]);
    expect(calls).toEqual([]);
  });

  it("offers no quest tool when the quests could not be read", () => {
    expect(build(null).turn.tools.map((t) => t.name)).not.toContain("quest_route");
  });

  it("offers ask_roll only when someone is played, so a table with no sheet is never asked to roll from one", () => {
    expect(build(null, true).turn.tools.map((t) => t.name)).toContain("ask_roll");
    expect(build().turn.tools.map((t) => t.name)).not.toContain("ask_roll");
  });

  it("hands a call to ask_roll at a table with nobody played to the campaign's tools, which refuse it", async () => {
    const { turn, calls, asked } = build();
    await turn.callTool("ask_roll", { kind: "check", skill: "stealth", dc: 12 });
    expect(asked).toEqual([]);
    expect(calls).toEqual(["campaign:ask_roll"]);
  });

  it("takes one roll a turn and refuses a second, which would silently replace the first", async () => {
    const { turn, asked } = build(null, true);
    const first = await turn.callTool("ask_roll", { kind: "check", skill: "stealth", dc: 12 });
    const second = await turn.callTool("ask_roll", { kind: "save", ability: "con", dc: 14 });
    expect(first.isError).toBe(false);
    expect(second.isError).toBe(true);
    expect(asked.map((a) => a.label)).toEqual(["Dexterity (Stealth)"]);
  });

  it("asks nothing for a call it cannot read, and a later good call still counts as the turn's one", async () => {
    const { turn, asked } = build(null, true);
    expect((await turn.callTool("ask_roll", { kind: "check", dc: 12 })).isError).toBe(true);
    expect((await turn.callTool("ask_roll", { kind: "check", skill: "arcana", dc: 12 })).isError).toBe(false);
    expect(asked).toHaveLength(1);
  });

  it("never tells the narrator's tool result the DC back in a form the page could show", async () => {
    const { turn } = build(null, true);
    const result = await turn.callTool("ask_roll", { kind: "check", skill: "stealth", dc: 23 });
    expect(result.content).not.toContain("23");
  });

  it("starts one fight a turn and refuses a second, which would silently replace the first", async () => {
    const { turn, fights } = build(null, true);
    expect((await turn.callTool("start_fight", { encounter_id: FIGHT })).isError).toBe(false);
    expect((await turn.callTool("start_fight", { encounter_id: FIGHT })).isError).toBe(true);
    expect(fights).toHaveLength(1);
  });

  it("starts nothing for a fight it cannot read, and the turn's one fight is still free", async () => {
    const { turn, fights } = build(null, true);
    expect((await turn.callTool("start_fight", { encounter_id: PLACE })).isError).toBe(true);
    expect((await turn.callTool("start_fight", { encounter_id: FIGHT })).isError).toBe(false);
    expect(fights).toHaveLength(1);
  });

  // Bug caught live (17 Nov 2026): the party walked to another room and the narrator started the fight of the room
  // it had left, the only one it had been shown.
  it("after the party moves, lists and starts the new place's fights and no longer the old place's", async () => {
    const { turn, fights } = build(null, true);
    const went = await turn.callTool("go_to", { location_id: PLACE });
    expect(went.content).toContain("The attic bats");
    expect((await turn.callTool("start_fight", { encounter_id: FIGHT })).isError).toBe(true);
    expect((await turn.callTool("start_fight", { encounter_id: ATTIC_FIGHT })).isError).toBe(false);
    expect(fights).toEqual([{ kind: "prepared", encounterId: ATTIC_FIGHT, name: "The attic bats" }]);
  });

  describe("the characters keeping the floor", () => {
    // Bug caught (seen live): after saying "they go on", the narrator kept asking characters to speak in the same
    // reply until the turn's token budget ran out, so one beat cost what many turns cost.
    it("lets nobody speak again in a reply once the narrator said they go on", async () => {
      const { turn } = build(null, true);
      expect((await turn.callTool("keep_talking", { why: "who lost the key" })).isError).toBe(false);
      const again = await turn.callTool("speak", { speaker_id: HONEYCOMB_ID, happening: "h" });
      expect(again.isError).toBe(true);
      expect(again.content).toContain("next reply");
    });
  });

  describe("putting something in front of the player", () => {
    // Bug caught: the same letter handed over twice in one reply; or a handout the narrator was never shown (a
    // guessed id) handed over.
    it("hands over a prepared handout once, and nothing that was not prepared", async () => {
      const { turn, handedOut } = build(null, true);
      const given = await turn.callTool("show", { handout_id: HANDOUT });
      expect(given).toMatchObject({ isError: false, shown: { kind: "handout", id: HANDOUT, title: "The Guild's letter" } });
      expect((await turn.callTool("show", { handout_id: HANDOUT })).isError).toBe(true);
      expect((await turn.callTool("show", { handout_id: PICTURED })).isError).toBe(true);
      expect(handedOut).toEqual([HANDOUT]);
    });

    // Bug caught: a picture "shown" for a record that has none (an empty frame on the page), or one the narrator
    // described rather than the campaign's own.
    it("shows the campaign's own picture of a record, and says so when there is none", async () => {
      const { turn } = build(null, true);
      expect(await turn.callTool("show", { person_id: PICTURED })).toMatchObject({ isError: false, shown: { kind: "picture", of: "person", title: "Honeycomb", url: "https://assets.example/h.webp" } });
      const none = await turn.callTool("show", { creature_id: HANDOUT });
      expect(none.isError).toBe(true);
      expect(none.content).toContain("Describe it in words");
    });

    // Bug caught: the map handed over by every mention of a place (the DM's own sharing of the map overridden); a
    // place that is not this campaign's shared; the same place shared twice in a reply.
    it("shares a place once, with its map only when asked, and nothing that is not the campaign's", async () => {
      const { turn, placesShared } = build(null, true);
      const given = await turn.callTool("show", { place_id: SHOWN_PLACE, with_map: true });
      expect(given).toMatchObject({ isError: false, shown: { kind: "place", id: SHOWN_PLACE, title: "The Salt Hall", hasMap: true, hasNook: false } });
      expect((await turn.callTool("show", { place_id: SHOWN_PLACE })).isError).toBe(true);
      expect((await turn.callTool("show", { place_id: HANDOUT })).isError).toBe(true);
      expect(placesShared).toEqual([{ id: SHOWN_PLACE, withMap: true }]);
      const plain = build(null, true);
      expect(await plain.turn.callTool("show", { place_id: SHOWN_PLACE })).toMatchObject({ shown: { hasMap: false } });
      expect(plain.placesShared).toEqual([{ id: SHOWN_PLACE, withMap: false }]);
    });

    // Bug caught: with_map on a person or a handout quietly ignored, so the Narrator believes it handed a map over.
    it("refuses with_map with anything but a place", async () => {
      const { turn, handedOut } = build(null, true);
      expect((await turn.callTool("show", { person_id: PICTURED, with_map: true })).isError).toBe(true);
      expect((await turn.callTool("show", { handout_id: HANDOUT, with_map: true })).isError).toBe(true);
      expect(handedOut).toEqual([]);
    });

    // Bug caught: a reply that is a page of pictures.
    it("stops at a few things in one reply", async () => {
      const { turn } = build(null, true);
      for (let i = 0; i < 3; i += 1) expect((await turn.callTool("show", { person_id: PICTURED })).isError).toBe(false);
      expect((await turn.callTool("show", { person_id: PICTURED })).isError).toBe(true);
    });

    // Bug caught: the tool offered with nobody played, when there are no hands to take a handout.
    it("is offered only when someone is played", () => {
      expect(build(null, true).turn.tools.map((t) => t.name)).toContain("show");
      expect(build(null, false).turn.tools.map((t) => t.name)).not.toContain("show");
    });
  });

  describe("things changing hands", () => {
    const COIN_VALUES = new Map([["gp", 100], ["sp", 10], ["cp", 1]]);
    const coinsText = (coins: Coins) => Object.entries(coins).map(([k, n]) => `${n} ${k}`).join(" ");
    const hands = (over: Partial<HandsFixture> = {}): HandsFixture => ({
      possessions: { carried: [{ name: "Rope", quantity: 1 }], more: 0, purse: { gp: 5 }, wares: [{ name: "Lantern", ref: { itemId: "00000000-0000-4000-8000-0000000000a9", libraryItemId: null, baseLibraryItemId: null }, price: { gp: 3 }, priceText: "3 gp" }], loot: [{ id: PLACED, name: "Tower-Door Key", quantity: 1, ref: { itemId: "00000000-0000-4000-8000-0000000000aa", libraryItemId: null, baseLibraryItemId: null }, coins: null, beat: "The Landing" }] },
      coinValues: COIN_VALUES,
      coinsText,
      store: {
        belonging: async (_c, id, thing) => (id === HONEYCOMB_ID && thing === "Workshop Keys" ? { rowId: "r1", name: "Workshop Keys", quantity: 1, ref: { itemId: null, libraryItemId: null, baseLibraryItemId: null }, owner: "Honeycomb" } : null),
        characterName: async (_c, id) => (id === HONEYCOMB_ID ? "Honeycomb" : null),
        carried: async (_c, _m, thing) => (thing === "Rope" ? { rowId: "r2", name: "Rope", quantity: 1, ref: { itemId: null, libraryItemId: null, baseLibraryItemId: null } } : null),
        item: async () => null,
      },
      ...over,
    });

    // Bug caught: a gift told and nothing moved; or a thing "given" that the giver never had.
    it("takes a gift the giver really has, and refuses one they have not", async () => {
      const { turn, handed } = build(null, true, hands());
      expect((await turn.callTool("hand_over", { giver: HONEYCOMB_ID, receiver: "player", thing: "Workshop Keys" })).isError).toBe(false);
      expect((await turn.callTool("hand_over", { giver: HONEYCOMB_ID, receiver: "player", thing: "Crown Jewels" })).isError).toBe(true);
      expect(handed).toEqual([{ kind: "to_player", from: { id: HONEYCOMB_ID, name: "Honeycomb" }, thing: "Workshop Keys", quantity: 1 }]);
    });

    // Bug caught: the player giving away what they do not carry.
    it("lets the player give only what they carry", async () => {
      const { turn, handed } = build(null, true, hands());
      expect((await turn.callTool("hand_over", { giver: "player", receiver: HONEYCOMB_ID, thing: "Sword" })).isError).toBe(true);
      expect((await turn.callTool("hand_over", { giver: "player", receiver: HONEYCOMB_ID, thing: "Rope" })).isError).toBe(false);
      expect(handed.map((h) => h.kind)).toEqual(["from_player"]);
    });

    // Bug caught: the same 5 gp spent twice in one reply (a lantern at 3 gp, then a 3 gp bribe).
    it("counts the purse down within the turn, so two payments cannot share the same coins", async () => {
      const { turn, handed } = build(null, true, hands());
      expect((await turn.callTool("buy", { thing: "Lantern" })).isError).toBe(false);
      expect((await turn.callTool("coins", { change: "pay", coin: "gp", amount: 3, why: "A bribe" })).isError).toBe(true);
      expect((await turn.callTool("coins", { change: "pay", coin: "gp", amount: 2, why: "A bribe" })).isError).toBe(false);
      expect(handed.map((h) => h.kind)).toEqual(["buy", "pay"]);
    });

    // A claimed thing settled by moving it (the pebble picked up) needs no words first. Bug caught: only narrator
    // text counted as settling, so a narrator that took the pebble was told to settle it again.
    it("lets a character answer once the claimed thing was taken", async () => {
      const { turn } = build(null, true, hands());
      turn.settleThingFirst();
      expect((await turn.callTool("take", { placement_id: PLACED })).isError).toBe(false);
      const answered = await turn.callTool("speak", { speaker_id: HONEYCOMB_ID, happening: "h" });
      expect(answered.content).not.toBe(THING_FIRST_TEXT);
    });

    // Bug caught: the narrator naming how many coins were found.
    it("gains only what the narrator rolled", async () => {
      const { turn, handed } = build(null, true, hands());
      expect((await turn.callTool("coins", { change: "gain", coin: "gp", amount: 500, why: "The hound's hoard" })).isError).toBe(true);
      expect(handed).toEqual([]);
    });

    // Bug caught: the same prepared key found twice in one reply (two rows in the pack, one placement); a
    // placement the campaign never put within reach taken by a guessed id.
    it("finds something the campaign placed once, and nothing it did not place here", async () => {
      const { turn, handed } = build(null, true, hands());
      expect((await turn.callTool("take", { placement_id: PLACED })).isError).toBe(false);
      expect((await turn.callTool("take", { placement_id: PLACED })).isError).toBe(true);
      expect((await turn.callTool("take", { placement_id: "00000000-0000-4000-8000-0000000000ff" })).isError).toBe(true);
      expect(handed).toEqual([{ kind: "loot", placementId: PLACED, thing: "Tower-Door Key", quantity: 1, ref: { itemId: "00000000-0000-4000-8000-0000000000aa", libraryItemId: null, baseLibraryItemId: null }, coins: null }]);
    });

    // Bug caught: a chest holding more than it gives up emptied whole by its placement_id alone; chest_things sent
    // for an ordinary find taken as one; a refused opening counted as the chest's one opening.
    it("opens a chest once, for the things named, and takes chest_things for nothing but a chest", async () => {
      const CHEST = "00000000-0000-4000-8000-0000000000c1";
      const none = { itemId: null, libraryItemId: null, baseLibraryItemId: null };
      const dagger = { atomId: "a1", name: "Silvered Dagger", ref: none, coins: null };
      const coin = { atomId: "a2", name: "", ref: none, coins: { gp: 30 } };
      const base = hands();
      const withChest = hands({ possessions: { ...base.possessions, loot: [...base.possessions.loot, { id: CHEST, name: "Smuggler's cache", quantity: 1, ref: none, coins: null, beat: null, chest: { picks: 1, things: [dagger, coin] } }] } });
      const { turn, handed } = build(null, true, withChest);
      expect((await turn.callTool("take", { placement_id: CHEST })).isError).toBe(true);
      expect((await turn.callTool("take", { placement_id: PLACED, chest_things: ["a1"] })).isError).toBe(true);
      expect((await turn.callTool("take", { placement_id: CHEST, chest_things: ["a2"] })).isError).toBe(false);
      expect((await turn.callTool("take", { placement_id: CHEST, chest_things: ["a1"] })).isError).toBe(true);
      expect(handed).toEqual([{ kind: "chest", placementId: CHEST, chest: "Smuggler's cache", things: [coin] }]);
    });

    // Bug caught: the tools offered where nothing may change hands (nobody played, a fight on the board).
    it("is not offered without what the character carries", () => {
      const { turn } = build(null, true, null);
      expect(turn.tools.map((t) => t.name)).not.toContain("hand_over");
    });
  });
});


describe("makeTurnTools and the canon (#1226)", () => {
  const CLUE = "00000000-0000-4000-8000-0000000000c9";
  const SECRET = "00000000-0000-4000-8000-0000000000ca";
  const STATEMENT = "The Baron poisoned the well.";
  const here = { clues: [{ id: CLUE, secretId: SECRET, line: "A stained ledger page." }], passages: [], knows: [], questions: [], forces: [] };
  const material = { truths: [{ text: "Magic leaves a taste on the tongue.", secret: false }], questions: [], secrets: [{ id: SECRET, statement: STATEMENT }] };
  const record = (turn: ReturnType<typeof build>["turn"], fact: string) => turn.callTool("record", { fact });
  const judgeSaying = (high: string[]) => async () => ({
    model: "jev-1",
    inputTokens: 1,
    answers: Object.fromEntries(["contradicts_0", "states_0", "hints_0"].map((k) => [k, { type: "noul" as const, noul: high.includes(k) ? 0.95 : 0.02 }])),
  });

  it("offers bring_out and canon_lookup, and keeps both out of the campaign's generic tool list", () => {
    const names = build().turn.tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["bring_out", "canon_lookup"]));
  });

  it("refuses an invention that contradicts a truth, with the reason, and files nothing", async () => {
    const { turn, filed } = build(null, false, null, { here, material: async () => material, judge: judgeSaying(["contradicts_0"]) });
    const answer = await record(turn, "Magic leaves no trace at all.");
    expect(answer.isError).toBe(true);
    expect(answer.content).toContain("It contradicts a truth: Magic leaves a taste on the tongue.");
    expect(filed).toEqual([]);
  });

  it("never lets the Narrator read a secret's statement in any answer it can get", async () => {
    const { turn } = build(null, false, null, { here, material: async () => material, judge: judgeSaying(["states_0"]) });
    const answer = await record(turn, "The Baron poisoned the well.");
    expect(answer.content).toContain("It states a secret. Only the DM reveals a secret.");
    expect(JSON.stringify(answer)).not.toContain("Baron");
  });

  it("files an invention the judge lets stand", async () => {
    const { turn, filed } = build(null, false, null, { here, material: async () => material, judge: judgeSaying([]) });
    expect((await record(turn, "The well tastes of iron.")).isError).toBe(false);
    expect(filed).toHaveLength(1);
  });

  it("files and carries on when no judge is available, so a missing key never stops the story", async () => {
    const { turn, filed } = build(null, false, null, { here, material: async () => material, judge: null });
    expect((await record(turn, "The well tastes of iron.")).isError).toBe(false);
    expect(filed).toHaveLength(1);
  });

  it("files and carries on when what an invention is held against cannot be read", async () => {
    const { turn, filed } = build(null, false, null, { material: async () => { throw new Error("db down"); }, judge: judgeSaying(["contradicts_0"]) });
    expect((await record(turn, "The well tastes of iron.")).isError).toBe(false);
    expect(filed).toHaveLength(1);
  });

  it("allows a hint where a clue lies and refuses it once the party has moved to a place with none", async () => {
    const lying = build(null, false, null, { here, material: async () => material, judge: judgeSaying(["hints_0"]) }, PLACE);
    expect((await record(lying.turn, "The ledger page is water-stained.")).isError).toBe(false);
    const moved = build(null, false, null, { here, material: async () => material, judge: judgeSaying(["hints_0"]) }, PLACE);
    await moved.turn.callTool("go_to", { location_id: FAR });
    expect((await record(moved.turn, "The ledger page is water-stained.")).isError).toBe(true);
  });

  it("marks only a clue that is on offer here, and queues it for the kept turn", async () => {
    const { turn, brought } = build(null, false, null, { here });
    expect((await turn.callTool("bring_out", { clue_id: CLUE })).isError).toBe(false);
    expect((await turn.callTool("bring_out", { clue_id: "00000000-0000-4000-8000-0000000000cb" })).isError).toBe(true);
    expect(brought).toEqual([{ kind: "clue", id: CLUE }]);
  });

  it("offers nothing to bring out once the party has moved on", async () => {
    const { turn, brought } = build(null, false, null, { here }, PLACE);
    await turn.callTool("go_to", { location_id: FAR });
    expect((await turn.callTool("bring_out", { clue_id: CLUE })).isError).toBe(true);
    expect(brought).toEqual([]);
  });

  it("answers a lookup from the canon, and says so when the canon cannot be searched", async () => {
    const found = build(null, false, null, { lookup: async () => [{ part: "lore", title: "The Drowned Bell", text: "It rang once.", knownTo: [], step: null }] });
    expect((await found.turn.callTool("canon_lookup", { query: "the bell" })).content).toContain("The Drowned Bell");
    const down = build(null, false, null, { lookup: async () => null });
    expect((await down.turn.callTool("canon_lookup", { query: "the bell" })).isError).toBe(true);
    const throws = build(null, false, null, { lookup: async () => { throw new Error("rpc"); } });
    expect((await throws.turn.callTool("canon_lookup", { query: "the bell" })).isError).toBe(true);
  });

  it("limits the lookups of one reply, or each costs an embedding without end", async () => {
    let asked = 0;
    const { turn } = build(null, false, null, { lookup: async () => { asked++; return []; } });
    for (let i = 0; i < 8; i++) await turn.callTool("canon_lookup", { query: "the bell" });
    expect(asked).toBe(4);
  });
});

describe("call_off_fight", () => {
  const set = (phase: FightState["phase"] = "running", rolled: boolean | null = true) => ({
    fight: { encounterId: "e1", name: "The Watching Pack", phase, round: 1, fighters: [{ name: "Rat", side: "enemy" as const, hp: 5, maxHp: 7 }] } satisfies FightState,
    rolled,
  });
  const names = (t: ReturnType<typeof build>) => t.turn.tools.map((x) => x.name);

  // Bug caught: a way to end any fight with no roll, offered to a player who is not correcting; or withheld from a
  // fight that is only set up (the live case: the Sentry fight had not begun on the board).
  it("is offered only in a correction, with a fight on the sitting running or not", () => {
    expect(names(build(null, false, null, {}, null, true, set("running")))).toContain("call_off_fight");
    expect(names(build(null, false, null, {}, null, true, set("waiting")))).toContain("call_off_fight");
    expect(names(build(null, false, null, {}, null, false, set("running")))).not.toContain("call_off_fight");
    expect(names(build(null, false, null, {}, null, true, null))).not.toContain("call_off_fight");
  });

  // Bug caught: a call by name from a turn that is not a correction (a tool list is advice; the call is the guard).
  it("refuses a call outside a correction and one with a way that is not listed", async () => {
    const plain = build(null, false, null, {}, null, false, set());
    expect((await plain.turn.callTool("call_off_fight", { how: "never_happened" })).isError).toBe(true);
    const fixing = build(null, false, null, {}, null, true, set());
    expect((await fixing.turn.callTool("call_off_fight", { how: "they_die" })).isError).toBe(true);
    expect((await fixing.turn.callTool("call_off_fight", {})).isError).toBe(true);
    expect(plain.calledOff).toEqual([]);
    expect(fixing.calledOff).toEqual([]);
  });

  // Bug caught: two endings in one reply, the second silently replacing the first.
  it("takes one call-off a reply", async () => {
    const t = build(null, false, null, {}, null, true, set());
    expect((await t.turn.callTool("call_off_fight", { how: "they_flee" })).isError).toBe(false);
    expect((await t.turn.callTool("call_off_fight", { how: "never_happened" })).isError).toBe(true);
    expect(t.calledOff).toEqual(["they_flee"]);
  });

  // Bug caught: a ruling and a call-off both carried out for one fight, in either order.
  it("is never taken beside fight_change, in either order", async () => {
    const ruled = build(null, false, null, {}, null, true, set("running", true));
    expect((await ruled.turn.callTool("fight_change", { costs: "nothing", ends: "they_flee" })).isError).toBe(false);
    expect((await ruled.turn.callTool("call_off_fight", { how: "they_give_in" })).isError).toBe(true);
    expect(ruled.calledOff).toEqual([]);
    const called = build(null, false, null, {}, null, true, set("running", true));
    expect((await called.turn.callTool("call_off_fight", { how: "they_give_in" })).isError).toBe(false);
    expect((await called.turn.callTool("fight_change", { costs: "nothing", ends: "they_flee" })).isError).toBe(true);
    expect(called.changed).toEqual([]);
  });
});
