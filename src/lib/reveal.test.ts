import { describe, it, expect } from "vitest";
import { ref } from "vue";
import { arrayRevealAdapter, audienceRevealAdapter, audienceFromBackupRow, audienceFromMembers, audienceFromVisibleTo, audienceIncludes, audienceLabel, audienceMemberIds, revealLabel, revealState } from "./reveal";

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

describe("arrayRevealAdapter", () => {
  it("adds and removes a member", () => {
    const visibleTo = ref<string[]>([]);
    const adapter = arrayRevealAdapter(visibleTo, () => PARTY);

    adapter.toggleMember("b");
    expect(visibleTo.value).toEqual(["b"]);
    expect(adapter.isMemberVisible("b")).toBe(true);

    adapter.toggleMember("b");
    expect(visibleTo.value).toEqual([]);
    expect(adapter.isMemberVisible("b")).toBe(false);
  });

  it("reveals to the whole party and hides from everyone", () => {
    const visibleTo = ref<string[]>(["a"]);
    const adapter = arrayRevealAdapter(visibleTo, () => PARTY);

    adapter.setWholeParty();
    expect(visibleTo.value).toEqual(PARTY);

    adapter.unshare();
    expect(visibleTo.value).toEqual([]);
  });

  it("reads the party at click time, not at construction", () => {
    // The party query resolves after the control mounts; capturing the list up
    // front would reveal to whoever had loaded so far.
    let party: string[] = [];
    const visibleTo = ref<string[]>([]);
    const adapter = arrayRevealAdapter(visibleTo, () => party);

    party = PARTY;
    adapter.setWholeParty();
    expect(visibleTo.value).toEqual(PARTY);
  });

  it("reports each change exactly once, so a saver cannot loop", () => {
    // Persisting used to live in a watcher on the ref. The save refetched, the
    // refetch pushed a fresh array back in, and the changed identity read as
    // another edit — an endless write loop with an embedding call behind each
    // one. Saving is a callback now, and it must fire per action, not per
    // assignment.
    const seen: string[][] = [];
    const visibleTo = ref<string[]>([]);
    const adapter = arrayRevealAdapter(visibleTo, () => PARTY, (next) => seen.push(next));

    adapter.toggleMember("a");
    adapter.setWholeParty();
    adapter.unshare();
    expect(seen).toEqual([["a"], PARTY, []]);

    // An outside write (a refetch syncing the row back in) is not an edit.
    visibleTo.value = ["b"];
    expect(seen).toHaveLength(3);
  });

  it("works without a saver, for editors that own their own Save", () => {
    const visibleTo = ref<string[]>([]);
    const adapter = arrayRevealAdapter(visibleTo, () => PARTY);
    adapter.toggleMember("a");
    expect(visibleTo.value).toEqual(["a"]);
  });

  it("replaces the array rather than mutating it, so watchers fire", () => {
    const original: string[] = [];
    const visibleTo = ref<string[]>(original);
    const adapter = arrayRevealAdapter(visibleTo, () => PARTY);

    adapter.toggleMember("a");
    expect(visibleTo.value).not.toBe(original);
    expect(original).toEqual([]);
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
