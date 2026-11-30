import { describe, it, expect } from "vitest";
import { ref } from "vue";
import type { AudienceValue } from "@/types/audience.types";
import { audienceRevealAdapter, audienceFromBackupRow, audienceFromMembers, audienceFromVisibleTo, audienceIncludes, audienceLabel, audienceMemberIds, audienceWidened, revealLabel, revealState } from "./reveal";

const PARTY = ["a", "b", "c"];

describe("revealState", () => {
  it("reports private when nobody can see it", () => {
    expect(revealState(PARTY, () => false)).toBe("private");
  });

  it("reports everyone only when every member is covered", () => {
    expect(revealState(PARTY, () => true)).toBe("everyone");
    expect(revealState(PARTY, (id) => id !== "c")).toBe("partial");
  });

  it("treats an empty party as private, not as everyone", () => {
    // `every` on an empty list is vacuously true, which would otherwise claim a
    // campaign with no players had revealed the entity to all of them.
    expect(revealState([], () => true)).toBe("private");
  });
});

describe("revealLabel", () => {
  it("names the audience rather than the mechanism", () => {
    expect(revealLabel("everyone", 3)).toBe("Whole party");
    expect(revealLabel("private", 0)).toBe("Hidden");
  });

  it("says a page already printed in the book is in the book, whoever else can see it", () => {
    expect(revealLabel("everyone", 3, true)).toBe("In the book");
    expect(revealLabel("private", 0, true)).toBe("In the book");
  });

  it("counts players, singular and plural", () => {
    expect(revealLabel("partial", 1)).toBe("1 player");
    expect(revealLabel("partial", 2)).toBe("2 players");
  });
});

const none = (): AudienceValue => ({ audience: "nobody", audience_members: [] });

describe("audienceRevealAdapter", () => {
  // Bug caught: a toggle that rewrites the whole list, or leaves `party` as a list of ids that goes stale.
  it("adds and removes a member, and a member list that names everyone is the party", () => {
    const value = ref<AudienceValue>(none());
    const adapter = audienceRevealAdapter(value, () => PARTY);

    adapter.toggleMember("b");
    expect(value.value).toEqual({ audience: "members", audience_members: ["b"] });
    expect(adapter.isMemberVisible("b")).toBe(true);

    adapter.toggleMember("a");
    adapter.toggleMember("c");
    expect(value.value).toEqual({ audience: "party", audience_members: [] });

    adapter.toggleMember("b");
    expect(value.value).toEqual({ audience: "members", audience_members: ["a", "c"] });
    adapter.toggleMember("a");
    adapter.toggleMember("c");
    expect(value.value).toEqual(none());
    expect(adapter.isMemberVisible("b")).toBe(false);
  });

  it("reveals to the whole party as the party itself and hides from everyone", () => {
    const value = ref<AudienceValue>({ audience: "members", audience_members: ["a"] });
    const adapter = audienceRevealAdapter(value, () => PARTY);

    adapter.setWholeParty();
    expect(value.value).toEqual({ audience: "party", audience_members: [] });

    adapter.unshare();
    expect(value.value).toEqual(none());
  });

  // Bug caught: capturing the roster at construction, so a party that loads later reads as empty and ticking the last
  // character stores a members list instead of the party.
  it("reads the party at click time, not at construction", () => {
    let party: string[] = [];
    const value = ref<AudienceValue>({ audience: "members", audience_members: ["a", "b"] });
    const adapter = audienceRevealAdapter(value, () => party);

    party = PARTY;
    adapter.toggleMember("c");
    expect(value.value).toEqual({ audience: "party", audience_members: [] });
  });

  // Bug caught: persisting in a watcher on the ref. The save refetched, the refetch pushed a fresh object back in, and
  // the changed identity read as another edit: an endless write loop with an embedding call behind each one. Saving
  // is a callback, and it must fire per action, not per assignment.
  it("reports each change exactly once, so a saver cannot loop", () => {
    const seen: AudienceValue[] = [];
    const value = ref<AudienceValue>(none());
    const adapter = audienceRevealAdapter(value, () => PARTY, (next) => seen.push(next));

    adapter.toggleMember("a");
    adapter.setWholeParty();
    adapter.unshare();
    expect(seen).toEqual([{ audience: "members", audience_members: ["a"] }, { audience: "party", audience_members: [] }, none()]);

    value.value = { audience: "members", audience_members: ["b"] };
    expect(seen).toHaveLength(3);
  });

  it("works without a saver, for editors that own their own Save", () => {
    const value = ref<AudienceValue>(none());
    audienceRevealAdapter(value, () => PARTY).toggleMember("a");
    expect(value.value).toEqual({ audience: "members", audience_members: ["a"] });
  });
});

describe("audienceWidened", () => {
  // Bug caught: "Reveal to more" naming someone already told, which rewrote the row and relit nothing.
  it("is null when nobody new is named", () => {
    expect(audienceWidened({ audience: "members", audience_members: ["a"] }, ["a"], PARTY)).toBeNull();
    expect(audienceWidened({ audience: "members", audience_members: ["a"] }, [], PARTY)).toBeNull();
  });
  // Bug caught: widening the party into a members list, which takes a later joiner back out of it.
  it("never narrows the party", () => {
    expect(audienceWidened({ audience: "party", audience_members: [] }, ["a"], PARTY)).toBeNull();
    // Bug caught: with the roster not loaded yet, the party "has no one in it" and widening it wrote a list of one.
    expect(audienceWidened({ audience: "party", audience_members: [] }, ["a"], [])).toBeNull();
  });
  it("adds to those already told, and to no one", () => {
    expect(audienceWidened({ audience: "members", audience_members: ["a"] }, ["b"], PARTY)).toEqual({ audience: "members", audience_members: ["a", "b"] });
    expect(audienceWidened(none(), ["b"], PARTY)).toEqual({ audience: "members", audience_members: ["b"] });
  });
  // Bug caught: naming the last character storing a list that happens to be everyone, so a later joiner never reads it.
  it("is the party once everyone is named", () => {
    expect(audienceWidened({ audience: "members", audience_members: ["a", "b"] }, ["c"], PARTY)).toEqual({ audience: "party", audience_members: [] });
  });
});

describe("the stored audience (#1292 6a)", () => {
  // Fails if a pick of no one is stored as an empty `members` (the database check refuses it) or as the party.
  it("is nobody for no one", () => {
    expect(audienceFromMembers([], PARTY)).toEqual({ audience: "nobody", audience_members: [] });
  });
  // Fails if ticking every character stores their ids, which leaves a character who joins later out of it.
  it("is the party when every character is picked, in any order and with repeats", () => {
    expect(audienceFromMembers(["c", "a", "b", "a"], PARTY)).toEqual({ audience: "party", audience_members: [] });
  });
  it("is the members picked while someone is left out", () => {
    expect(audienceFromMembers(["a", "b", "a"], PARTY)).toEqual({ audience: "members", audience_members: ["a", "b"] });
  });
  // Fails if a party that has not loaded makes any pick "the party" (`every` on an empty list is true).
  it("never turns a list into the party while the party is unknown", () => {
    expect(audienceFromMembers(["a"], [])).toEqual({ audience: "members", audience_members: ["a"] });
  });

  it("includes a character as the database does", () => {
    expect(audienceIncludes({ audience: "party", audience_members: [] }, "z")).toBe(true);
    expect(audienceIncludes({ audience: "members", audience_members: ["a"] }, "a")).toBe(true);
    expect(audienceIncludes({ audience: "members", audience_members: ["a"] }, "b")).toBe(false);
    expect(audienceIncludes({ audience: "nobody", audience_members: [] }, "a")).toBe(false);
  });

  it("lists who is in it against the party", () => {
    expect(audienceMemberIds({ audience: "party", audience_members: [] }, PARTY)).toEqual(PARTY);
    expect(audienceMemberIds({ audience: "members", audience_members: ["b"] }, PARTY)).toEqual(["b"]);
    expect(audienceMemberIds({ audience: "nobody", audience_members: [] }, PARTY)).toEqual([]);
  });

  describe("audienceLabel", () => {
    const names = [{ id: "a", name: "Brannigan" }, { id: "b", name: "Edda" }, { id: "c", name: "Corin" }];
    // Fails if the party stops reading as the whole party, nobody as no one, or names are not joined.
    it("names the party, no one, one, two, or counts", () => {
      expect(audienceLabel("party", [], names)).toBe("Whole party");
      expect(audienceLabel("nobody", [], names)).toBe("No one");
      expect(audienceLabel("members", ["a"], names)).toBe("Brannigan");
      expect(audienceLabel("members", ["a", "b"], names)).toBe("Brannigan and Edda");
      expect(audienceLabel("members", ["a", "b", "c"], names)).toBe("3 of 3");
      expect(audienceLabel("members", ["gone"], names)).toBe("1 of 3");
    });
    // Fails if the label reads the member list instead of the audience, so a party row with a stale list shows names.
    it("reads the audience, not the list", () => {
      expect(audienceLabel("party", ["a"], names)).toBe("Whole party");
    });
  });
});

describe("audienceFromVisibleTo", () => {
  // Bug caught: an old export's NULL ("everyone") read as nobody, hiding every party-wide discovery on restore.
  it("reads NULL as the party, an empty list as nobody, and a list as those members", () => {
    expect(audienceFromVisibleTo(null)).toEqual({ audience: "party", audience_members: [] });
    expect(audienceFromVisibleTo([])).toEqual({ audience: "nobody", audience_members: [] });
    expect(audienceFromVisibleTo(["pm-1"])).toEqual({ audience: "members", audience_members: ["pm-1"] });
  });
});

describe("audienceRevealAdapter.storedState", () => {
  // Bug caught (#1292 6b): a whole-party row read as "Hidden" on its reveal button while the party was still loading
  // (or in a campaign with no characters yet), because the state was derived from the loaded party's ids.
  it("says the stored party and nobody outright, and leaves a member list to the party count", () => {
    const party = ref({ audience: "party" as const, audience_members: [] as string[] });
    expect(audienceRevealAdapter(party, () => []).storedState?.()).toBe("everyone");
    const nobody = ref({ audience: "nobody" as const, audience_members: [] as string[] });
    expect(audienceRevealAdapter(nobody, () => []).storedState?.()).toBe("private");
    const some = ref({ audience: "members" as const, audience_members: ["a"] });
    expect(audienceRevealAdapter(some, () => PARTY).storedState?.()).toBeNull();
  });
});

describe("audienceRevealAdapter on a party that has not loaded", () => {
  // Bug caught (#1292 6b review): unticking one character of a whole-party row before the party list loaded stored
  // members:[that one id] (audienceMemberIds([]) then audienceFromMembers), silently narrowing the share.
  it("refuses to narrow a whole-party row while the party list is empty", () => {
    const party = ref({ audience: "party" as const, audience_members: [] as string[] });
    const seen: unknown[] = [];
    audienceRevealAdapter(party, () => [], (next) => seen.push(next)).toggleMember("a");
    expect(party.value.audience).toBe("party");
    expect(seen).toEqual([]);
  });
});

describe("audienceFromBackupRow", () => {
  // Bug caught: a backup row with audience 'members' and no members violated the audience check and aborted the restore.
  it("reads 'members' with no members as nobody, and keeps real members", () => {
    expect(audienceFromBackupRow("members", [])).toEqual({ audience: "nobody", audience_members: [] });
    expect(audienceFromBackupRow("members", undefined)).toEqual({ audience: "nobody", audience_members: [] });
    expect(audienceFromBackupRow("members", ["a"])).toEqual({ audience: "members", audience_members: ["a"] });
  });
  // Bug caught: 'party' carrying stray members, or an unknown value, reaching the insert as is.
  it("drops members from party and reads an unknown value as nobody", () => {
    expect(audienceFromBackupRow("party", ["a"])).toEqual({ audience: "party", audience_members: [] });
    expect(audienceFromBackupRow("everyone", ["a"])).toEqual({ audience: "nobody", audience_members: [] });
  });
});
