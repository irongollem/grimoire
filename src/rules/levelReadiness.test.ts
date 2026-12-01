import { describe, expect, it } from "vitest";
import { dmLevelsUp, grantNote, levelEarned, levelGrantAction, levelsBehindParty, levelUpAction, readyToLevelUp } from "./levelReadiness";

describe("readyToLevelUp", () => {
  // Bug: XP or a party level above the character made it ready; only a level it holds does (#1298).
  it.each([
    [0, false],
    [1, true],
    [3, true],
  ])("a character holding %i levels is ready: %s", (unspent, ready) => {
    expect(readyToLevelUp(unspent)).toBe(ready);
  });
});

describe("levelEarned", () => {
  // PHB 2014 "Beyond 1st Level": 900 XP is 3rd level, so a 2nd-level character at 900 has earned one and at 899 has not.
  it.each([
    [899, null],
    [900, "experience"],
  ])("by experience, a 2nd-level character at %i XP has earned: %s", (xp, earned) => {
    expect(levelEarned({ mode: "experience", level: 2, experiencePoints: xp, partyLevel: 9 })).toBe(earned);
  });

  it("by experience, the party level is ignored", () => {
    expect(levelEarned({ mode: "experience", level: 2, experiencePoints: 0, partyLevel: 9 })).toBeNull();
  });

  it.each([
    [3, 4, "milestone"],
    [4, 4, null],
    [5, 4, null],
  ])("by milestone, a level-%i character with the party at %i has earned: %s", (level, partyLevel, earned) => {
    expect(levelEarned({ mode: "milestone", level, experiencePoints: 999_999, partyLevel })).toBe(earned);
  });

  it("by milestone, no party level yet means nothing is earned, whatever the XP", () => {
    expect(levelEarned({ mode: "milestone", level: 1, experiencePoints: 999_999, partyLevel: null })).toBeNull();
  });
});

describe("levelsBehindParty", () => {
  it.each([
    [3, 5, 2],
    [5, 5, 0],
    [6, 5, 0],
    [3, null, 0],
  ])("level %i with the party at %s is %i behind", (level, partyLevel, behind) => {
    expect(levelsBehindParty({ level, partyLevel })).toBe(behind);
  });
});

describe("grantNote", () => {
  // Bug: a character holding a level read as merely "below the party", hiding that there was one to spend.
  it("a held level wins over everything else", () => {
    expect(grantNote({ unspent: 1, earned: "experience", behind: 2, partyLevel: 5 })).toBe("1 level to spend");
    expect(grantNote({ unspent: 2, earned: null, behind: 0, partyLevel: 5 })).toBe("2 levels to spend");
  });

  it("names an experience-earned level, then the gap to the party level, then nothing", () => {
    expect(grantNote({ unspent: 0, earned: "experience", behind: 1, partyLevel: 5 })).toBe("Earned a level (experience)");
    expect(grantNote({ unspent: 0, earned: "milestone", behind: 2, partyLevel: 5 })).toBe("Below the party's level 5");
    expect(grantNote({ unspent: 0, earned: null, behind: 0, partyLevel: 5 })).toBeNull();
  });
});

describe("dmLevelsUp", () => {
  it.each([
    [null, true],
    ["dm", true],
    ["player", false],
  ])("owned by %s: the DM presses it: %s", (owner, dm) => {
    expect(dmLevelsUp({ owner_user_id: owner }, "dm")).toBe(dm);
  });

  it("a character the DM offered and a player claimed is the player's (is_dm_managed stays set on it)", () => {
    expect(dmLevelsUp({ owner_user_id: "player", is_dm_managed: true } as { owner_user_id: string }, "dm")).toBe(false);
  });
});

describe("levelUpAction", () => {
  const played = { owner_user_id: "player" };
  const unplayed = { owner_user_id: null };

  it("offers nothing to anyone before the character is ready", () => {
    expect(levelUpAction({ ready: false, viewerIsDm: true, viewerId: "dm", member: unplayed, hidePlayerActions: false })).toBeNull();
    expect(levelUpAction({ ready: false, viewerIsDm: false, viewerId: "player", member: played, hidePlayerActions: false })).toBeNull();
  });

  it("the DM does not level a character a player plays (the player presses it)", () => {
    expect(levelUpAction({ ready: true, viewerIsDm: true, viewerId: "dm", member: played, hidePlayerActions: false })).toBeNull();
  });

  it("the DM levels a character nobody plays", () => {
    expect(levelUpAction({ ready: true, viewerIsDm: true, viewerId: "dm", member: unplayed, hidePlayerActions: false })).toBe("dm");
  });

  it("the player levels their own, unless the sheet hides player actions", () => {
    expect(levelUpAction({ ready: true, viewerIsDm: false, viewerId: "player", member: played, hidePlayerActions: false })).toBe("player");
    expect(levelUpAction({ ready: true, viewerIsDm: false, viewerId: "player", member: played, hidePlayerActions: true })).toBeNull();
  });
});

describe("levelGrantAction", () => {
  const base = { ready: false, earned: "milestone" as const, viewerIsDm: false, viewerId: "player", member: { owner_user_id: "player" }, hidePlayerActions: false };

  // Bug: a player was offered a way to give themselves the level their DM had not handed out.
  it("tells the player to wait for the DM and offers them nothing to press", () => {
    expect(levelGrantAction(base)).toBe("wait");
    expect(levelGrantAction({ ...base, hidePlayerActions: true })).toBeNull();
  });

  it("lets the DM give a level only to a character nobody else plays", () => {
    expect(levelGrantAction({ ...base, viewerIsDm: true, viewerId: "dm", member: { owner_user_id: null } })).toBe("give");
    expect(levelGrantAction({ ...base, viewerIsDm: true, viewerId: "dm" })).toBeNull();
  });

  it("offers nothing when the level is already held or nothing has been earned", () => {
    expect(levelGrantAction({ ...base, ready: true })).toBeNull();
    expect(levelGrantAction({ ...base, earned: null })).toBeNull();
  });
});
