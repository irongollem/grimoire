import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { abandonFight, startFight } from "./fightIo";

// A fight that followed the party is the encounter's fight row opened again (#1021). Its XP is given once per fight,
// keyed on `encounter_state.xp_awarded_at` (#1021 row 27); a carried fight that kept the first fight's mark would give
// nothing for the foes the party brings down the second time.
describe("startFight: a fight that followed the party", () => {
  it("opens the row as a new fight, with the award mark and an old owed sheet cost cleared", async () => {
    const fake = createSupabaseFake();
    fake.seed("encounters", [{ id: "e1", campaign_id: "c1", party_member_ids: ["pm1"], combatants: [], location_id: "here" }]);
    fake.seed("encounter_state", [{
      id: "row1", encounter_id: "e1", campaign_id: "c1", version: 4,
      combatants_live: [{ instance_id: "w1", type: "monster", name: "Wolf", hp: 5, faction_id: "enemy" }],
      ended_at: "2026-11-19T10:00:00Z", xp_awarded_at: "2026-11-19T10:00:01Z",
      // A cost the last fight still owed: settled on the new fight it would undo whatever rest came between.
      owed_writes: { batchId: "b-old", slots: [{ memberId: "pm1", slots: [] }], innate: [], resources: [] },
    }]);
    fake.seed("agent_sessions", [{ id: "s1", campaign_id: "c1" }]);
    const client = fake.client as unknown as SupabaseClient;
    await startFight(
      client,
      client,
      { campaignId: "c1", sessionId: "s1", userId: "u1", memberId: "pm1", allies: [], locationId: "there", playSessionId: null },
      { kind: "prepared", encounterId: "e1", name: "The wolves", carried: ["Wolf"] },
    );
    const { data } = await client.from("encounter_state").select("*").eq("id", "row1").single();
    expect(data).toMatchObject({ ended_at: null, xp_awarded_at: null, owed_writes: null, version: 5 });
  });
});

// The sitting's AI-played companions fight beside the played character. Bug caught: allies left out of the
// encounter's party, or the played character pushed out of first place or listed twice.
describe("startFight: the companions who join", () => {
  const ctx = { campaignId: "c1", sessionId: "s1", userId: "u1", memberId: "pm1", allies: ["pm2", "pm1", "pm3"], locationId: "here", playSessionId: null };

  it("lists the played member first and each ally once in an improvised fight", async () => {
    const fake = createSupabaseFake();
    fake.seed("monsters", [{ id: "m1", campaign_id: "c1", name: "Wolf" }]);
    fake.seed("agent_sessions", [{ id: "s1", campaign_id: "c1" }]);
    const client = fake.client as unknown as SupabaseClient;
    await startFight(client, client, ctx, { kind: "improvised", name: "Wolves", creatures: [{ monsterId: "m1", npcId: null, count: 2 }] });
    const { data } = await client.from("encounters").select("party_member_ids").eq("campaign_id", "c1").single();
    expect(data?.party_member_ids).toEqual(["pm1", "pm2", "pm3"]);
  });

  it("adds the missing allies to a prepared fight without losing its own party", async () => {
    const fake = createSupabaseFake();
    fake.seed("encounters", [{ id: "e1", campaign_id: "c1", party_member_ids: ["pm9", "pm2"], combatants: [], location_id: "here" }]);
    fake.seed("agent_sessions", [{ id: "s1", campaign_id: "c1" }]);
    const client = fake.client as unknown as SupabaseClient;
    await startFight(client, client, ctx, { kind: "prepared", encounterId: "e1", name: "The wolves" });
    const { data } = await client.from("encounters").select("party_member_ids").eq("id", "e1").single();
    expect(data?.party_member_ids).toEqual(["pm9", "pm2", "pm1", "pm3"]);
  });
});

// A person with no stat block borrows the SRD person their role names (maintainer, 3 Dec 2026). Bugs caught: the
// other edition's block lent, a stat block the DM wrote meanwhile overwritten, an NPC of another campaign written.
describe("startFight: borrowed profiles", () => {
  const ctx = { campaignId: "c1", sessionId: "s1", userId: "u1", memberId: "pm1", allies: [], locationId: "here", playSessionId: null };
  const lend = async (gameSystem: string, npcs: Array<Record<string, unknown>>) => {
    const fake = createSupabaseFake();
    fake.seed("campaigns", [{ id: "c1", game_system: gameSystem }]);
    fake.seed("library_monsters", [
      { id: "t14", source: "srd-2014", name: "Thug", stat_block: { name: "Thug", edition: "2014" } },
      { id: "t24", source: "srd-2024", name: "Tough", stat_block: { name: "Tough", edition: "2024" } },
    ]);
    fake.seed("npcs", npcs);
    fake.seed("monsters", [{ id: "m1", campaign_id: "c1", name: "Rat" }]);
    fake.seed("agent_sessions", [{ id: "s1", campaign_id: "c1" }]);
    const client = fake.client as unknown as SupabaseClient;
    await startFight(client, client, ctx, {
      kind: "improvised", name: "Brawl", creatures: [{ monsterId: "m1", npcId: null, count: 1 }],
      profiles: npcs.map((n) => ({ npcId: n.id as string, role: "thug" })),
    });
    const { data } = await client.from("npcs").select("*");
    return Object.fromEntries((data ?? []).map((n) => [n.id, n.stat_block]));
  };

  it.each([
    ["dnd5e-2014", "Thug"],
    ["dnd5e-2024", "Tough"],
  ])("in a %s campaign the bouncer fights as the library's %s", async (system, name) => {
    expect(await lend(system, [{ id: "n1", campaign_id: "c1", stat_block: null }])).toEqual({ n1: expect.objectContaining({ name }) });
  });

  it("keeps a stat block the DM wrote, and writes nothing to another campaign's person", async () => {
    const written = { name: "Brakka, as her DM wrote her" };
    const after = await lend("dnd5e-2024", [
      { id: "n1", campaign_id: "c1", stat_block: written },
      { id: "n2", campaign_id: "c2", stat_block: null },
    ]);
    expect(after).toEqual({ n1: written, n2: null });
  });
});

// A correction that says a fight never happened closes its board row (#1021 row 23). Bug caught (#1271 review): the
// board saved a round between the read and the close, the version-guarded close matched nothing, and the party's
// initiative was cleared anyway under a fight still running.
describe("abandonFight", () => {
  it("closes the row even when the board wrote in between, and only then clears the initiative", async () => {
    const fake = createSupabaseFake();
    fake.seed("encounter_state", [{
      id: "row1", encounter_id: "e1", campaign_id: "c1", version: 4, ended_at: null, is_running: true,
      combatants_live: [{ instance_id: "p1", type: "player", party_member_id: "pm1" }],
    }]);
    fake.seed("party_members", [{ id: "pm1", campaign_id: "c1", current_initiative: 14 }]);
    let stateCalls = 0;
    const client = {
      ...fake.client,
      from(table: string) {
        // The second call on the row is the close: the board's own save lands just before it.
        if (table === "encounter_state" && ++stateCalls === 2) void fake.client.from("encounter_state").update({ version: 5 }).eq("id", "row1").then(() => undefined);
        return fake.client.from(table);
      },
    } as unknown as SupabaseClient;
    await abandonFight(client, "c1", "e1");
    expect(fake.rows("encounter_state")[0]).toMatchObject({ is_running: false, version: 6 });
    expect(fake.rows("encounter_state")[0].ended_at).not.toBeNull();
    expect(fake.rows("party_members")[0].current_initiative).toBeNull();
  });
});
