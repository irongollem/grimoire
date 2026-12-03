import { aiMaySpeak } from "../../../src/aiTable/public/seats";
import { describe, expect, it } from "vitest";
import { COMPANIONS_MAX } from "../_shared/agent/companions.ts";
import type { AiProvenance } from "../_shared/provenance/types.ts";
import {
  afterUse, characterInsert, consentOf, characterRewrite, companionMemoriesText, foundCharacters, seatedCompanionRows, seatRows,
  isUntouchedTableCharacter, memoryRowsFor,
} from "./characterRows.ts";

const provenance: AiProvenance = { generatorType: "agent_turn_memory", provider: "p", model: "m", generatedAt: "t", edited: false };

describe("companions", () => {
  const row = (body: string, created_at: string, over: Partial<{ keystone: boolean; kind: string; covers_until: string | null }> = {}) =>
    ({ kind: "event", body, created_at, keystone: false, covers_until: null, ...over });
  // Bug caught: a companion's call carried its 12 newest only, so an old promise and its own summary were lost.
  it("reads the summary first, then keystones and recent memories oldest first, and says nothing for none", () => {
    const layers = {
      summary: row("I trust the miller less.", "2026-01-01T00:00:00Z", { kind: "summary" }),
      keystones: [row("I swore to return.", "2026-01-02T00:00:00Z", { keystone: true })],
      recent: [row("We crossed the ford.", "2026-01-03T00:00:00Z")],
      keystonesUnsent: 0,
    };
    const text = companionMemoriesText(layers);
    expect(text.indexOf("I trust the miller less.")).toBeGreaterThan(-1);
    expect(text.indexOf("I trust the miller less.")).toBeLessThan(text.indexOf("- I swore to return."));
    expect(text.indexOf("- I swore to return.")).toBeLessThan(text.indexOf("- We crossed the ford."));
    expect(companionMemoriesText({ summary: null, keystones: [], recent: [], keystonesUnsent: 0 })).toBe("");
  });
});

describe("memoryRowsFor keystones", () => {
  const input = {
    memories: [
      { characterId: "n1", kind: "promise", body: "p" }, { characterId: "n1", kind: "deceived", body: "d" }, { characterId: "n1", kind: "event", body: "e" },
      { characterId: "m1", kind: "promise", body: "mp" }, { characterId: "m1", kind: "attitude", body: "ma" },
    ],
    npcIds: new Set(["n1"]), memberIds: new Set(["m1"]), campaignId: "c", userId: "u", campaignSessionId: null, provenance,
  };
  // Bug caught: a promise or a believed lie written by the table aged out of the call like any event.
  it("pins a promise and a believed lie, on both ledgers, and nothing else", () => {
    const { npcRows, memberRows } = memoryRowsFor(input);
    expect(npcRows.map((r) => [r.body, r.keystone])).toEqual([["p", true], ["d", true], ["e", false]]);
    expect(memberRows.map((r) => [r.body, r.keystone])).toEqual([["mp", true], ["ma", false]]);
  });
});

describe("memoryRowsFor", () => {
  const input = {
    memories: [{ characterId: "n1", kind: "k", body: "b1" }, { characterId: "m1", kind: "k", body: "b2" }, { characterId: "x", kind: "k", body: "b3" }],
    npcIds: new Set(["n1"]), memberIds: new Set(["m1"]), campaignId: "c", userId: "u", campaignSessionId: "cs", provenance,
  };
  it("files each memory in its own ledger and drops an id that is neither of this campaign", () => {
    const { npcRows, memberRows } = memoryRowsFor(input);
    expect(npcRows).toEqual([expect.objectContaining({ npc_id: "n1", body: "b1", campaign_id: "c", user_id: "u", session_id: "cs" })]);
    expect(memberRows).toEqual([expect.objectContaining({ party_member_id: "m1", body: "b2" })]);
  });
});

describe("foundCharacters", () => {
  it("a character found by name and by disguise is listed once, under the name the party knows", () => {
    const n = { id: "n", name: "Vane", disguise_name: "Tom", is_revealed: false };
    expect(foundCharacters([n], [n])).toEqual([{ id: "n", shownName: "Tom" }]);
    expect(foundCharacters([{ ...n, is_revealed: true }], [])).toEqual([{ id: "n", shownName: "Vane" }]);
  });
});

describe("afterUse", () => {
  it("one of two leaves one; the last one deletes the row", () => {
    expect(afterUse(2)).toEqual({ kind: "update", quantity: 1 });
    expect(afterUse(1)).toEqual({ kind: "delete" });
  });
});

describe("isUntouchedTableCharacter", () => {
  it("only a record the table made and nobody edited may be rewritten", () => {
    expect(isUntouchedTableCharacter({ generatorType: "agent_turn_character", edited: false })).toBe(true);
    expect(isUntouchedTableCharacter({ generatorType: "agent_turn_character", edited: true })).toBe(false);
    expect(isUntouchedTableCharacter({ generatorType: "generate_npc", edited: false })).toBe(false);
    expect(isUntouchedTableCharacter(null)).toBe(false);
  });
});

describe("character writes", () => {
  it("a rewrite keeps the occupation unless one was given", () => {
    expect(characterRewrite({ about: "a", occupation: null }, provenance)).not.toHaveProperty("occupation");
    expect(characterRewrite({ about: "a", occupation: "smith" }, provenance)).toMatchObject({ occupation: "smith", backstory: "a" });
  });
  const intro = { name: "N", occupation: null, about: "a", here: true, known: true };
  const ctx = { userId: "u", campaignId: "c", locationId: "L", memberId: "m" };
  it("a new character is placed here only when here, and shown to the player's character only when known", () => {
    expect(characterInsert(ctx, intro, provenance)).toMatchObject({ location_id: "L", audience: "members", audience_members: ["m"] });
    expect(characterInsert(ctx, { ...intro, here: false, known: false }, provenance)).toMatchObject({ location_id: null, audience: "nobody", audience_members: [] });
    expect(characterInsert({ ...ctx, memberId: null }, intro, provenance)).toMatchObject({ audience: "nobody", audience_members: [] });
  });
});


describe("consentOf", () => {
  // Bug caught (2 Dec 2026): a party nobody plays (the DM's own, as a demo's is) kept mute because no player had ticked
  // the switch; or another player's character, claimed but not owned, voiced without their consent.
  it("reads the row the way the shared rule decides it", () => {
    expect(aiMaySpeak(consentOf({ is_dm_managed: true, owner_user_id: null, ai_speaks: false }, false))).toBe(true);
    expect(aiMaySpeak(consentOf({ is_dm_managed: false, owner_user_id: null, ai_speaks: false }, false))).toBe(true);
    expect(aiMaySpeak(consentOf({ is_dm_managed: false, owner_user_id: "u2", ai_speaks: false }, false))).toBe(false);
    expect(aiMaySpeak(consentOf({ is_dm_managed: false, owner_user_id: null, ai_speaks: false }, true))).toBe(false);
    expect(aiMaySpeak(consentOf({ is_dm_managed: false, owner_user_id: "u2", ai_speaks: true }, false))).toBe(true);
  });
});

// A party member nobody plays: the AI may speak for them without anyone's word.
const free = { ai_speaks: false, is_dm_managed: false, owner_user_id: null };
// A character a player owns who has not allowed the AI to speak for them.
const owned = { ai_speaks: false, is_dm_managed: false, owner_user_id: "u9" };

describe("seatedCompanionRows (who is at this sitting)", () => {
  // Bug caught: an away member still sat at the table and spoke, which is what the Away choice exists to stop.
  it("drops an away member and the played one", () => {
    const rows = [{ id: "p", ...free }, { id: "a", ...free }, { id: "b", ...free }];
    const out = seatedCompanionRows(rows, "p", new Set(), new Map([["a", "absent" as const]]));
    expect(out.map((o) => o.row.id)).toEqual(["b"]);
  });
  // Bug caught: the cap counting away members, so a present member lost a place to someone who was not there.
  it("caps only who is present", () => {
    const rows = Array.from({ length: COMPANIONS_MAX + 2 }, (_, i) => ({ id: `m${i}`, ...free }));
    const out = seatedCompanionRows(rows, null, new Set(), new Map([["m0", "absent" as const]]));
    expect(out).toHaveLength(COMPANIONS_MAX);
    expect(out[0]?.row.id).toBe("m1");
  });
  // Bug caught: present read as speaking, so the Narrator-told members spoke anyway.
  it("lets a present member act without speaking and a speaking one speak", () => {
    const out = seatedCompanionRows([{ id: "a", ...free }, { id: "b", ...free }], null, new Set(), new Map([["a", "present" as const], ["b", "speaking" as const]]));
    expect(out.map((o) => o.aiSpeaks)).toEqual([false, true]);
  });
  // Bug caught: a sitting from before seats losing its companions, or an unconsented character speaking by default.
  it("gives a member with no seat the default one", () => {
    const out = seatedCompanionRows([{ id: "a", ...free }, { id: "b", ...owned }], null, new Set(), new Map());
    expect(out.map((o) => o.aiSpeaks)).toEqual([true, false]);
  });
  // Bug caught: a stored speaking seat overriding a player's withdrawn consent.
  it("does not let a speaking seat override a missing consent", () => {
    const out = seatedCompanionRows([{ id: "b", ...owned }], null, new Set(), new Map([["b", "speaking" as const]]));
    expect(out[0]?.aiSpeaks).toBe(false);
  });
});

describe("seatRows (the rows a new sitting writes)", () => {
  const base = { sessionId: "s", userId: "u", claimedIds: new Set<string>() };
  // Bug caught: the played character getting a seat of their own.
  it("writes no seat for the played member", () => {
    const rows = seatRows({ ...base, members: [{ id: "p", ...free }, { id: "a", ...free }], playedId: "p", chosen: undefined });
    expect(rows).toEqual([{ session_id: "s", party_member_id: "a", user_id: "u", presence: "speaking" }]);
  });
  // Bug caught: speaking stored for a player-owned character without consent (a claimed one counts as owned too).
  it("clips speaking to present where the AI may not speak for them", () => {
    const rows = seatRows({ ...base, claimedIds: new Set(["c"]), members: [{ id: "b", ...owned }, { id: "c", ...free }], playedId: null, chosen: { b: "speaking", c: "speaking" } });
    expect(rows.map((r) => r.presence)).toEqual(["present", "present"]);
  });
  // Bug caught: the player's Away choice ignored.
  it("keeps the chosen seat where it is allowed", () => {
    const rows = seatRows({ ...base, members: [{ id: "a", ...free }], playedId: null, chosen: { a: "absent" } });
    expect(rows[0]?.presence).toBe("absent");
  });
});
