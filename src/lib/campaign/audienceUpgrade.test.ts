import { describe, expect, it } from "vitest";
import { clearedDocumentAudience, upgradedAudience, upgradedDocumentAudience } from "@/lib/campaign/audienceUpgrade";

const remap = (ids: string[]) => ids.map((id) => `new-${id}`);

describe("upgradedAudience: the tables of PR 6c", () => {
  // Bug caught: a latched note of an old backup restored as private (or the latch left on the insert, which errors).
  it("turns an older note's latch into the party and drops both old keys", () => {
    const row = upgradedAudience({ id: "n1", player_visible_to: ["a"], shared_with_party: true }, remap);
    expect(row).toEqual({ id: "n1", audience: "party", audience_members: [] });
  });

  // Bug caught: the named members left pointing at the exporter's characters instead of the restored party.
  it("maps an older list onto the restored party", () => {
    expect(upgradedAudience({ player_visible_to: ["a", "b"], shared_with_party: false }, remap)).toMatchObject({
      audience: "members",
      audience_members: ["new-a", "new-b"],
    });
  });
});

describe("upgradedDocumentAudience", () => {
  // Bug caught: an older document's 'players' text lost on restore (the book then draws for the DM), or read as the enum.
  it("moves an older file's text audience to drawn_for and takes the enum from the latch", () => {
    const row = upgradedDocumentAudience({ id: "d1", audience: "players", player_visible_to: ["a"], shared_with_party: false }, remap);
    expect(row).toEqual({ id: "d1", drawn_for: "players", audience: "members", audience_members: ["new-a"] });
  });

  it("an older dm book that was latched is drawn for the dm and shown to the party", () => {
    const row = upgradedDocumentAudience({ audience: "dm", player_visible_to: [], shared_with_party: true });
    expect(row).toMatchObject({ drawn_for: "dm", audience: "party", audience_members: [] });
  });

  // Bug caught: a row already on the pair read as an older file (its enum thrown away for the latch it no longer has).
  it("keeps a row that already carries the pair, with its drawn_for", () => {
    const row = upgradedDocumentAudience({ audience: "members", audience_members: ["a"], drawn_for: "players" }, remap);
    expect(row).toEqual({ audience: "members", audience_members: ["new-a"], drawn_for: "players" });
  });
});

describe("clearedDocumentAudience", () => {
  it("clears an older document to nobody and keeps what it was drawn for", () => {
    expect(clearedDocumentAudience({ id: "d1", audience: "players", player_visible_to: ["a"], shared_with_party: true })).toEqual({
      id: "d1",
      drawn_for: "players",
      audience: "nobody",
      audience_members: [],
    });
  });

  it("clears a document on the pair to nobody and keeps its drawn_for", () => {
    expect(clearedDocumentAudience({ audience: "party", audience_members: [], drawn_for: "dm" })).toEqual({
      drawn_for: "dm",
      audience: "nobody",
      audience_members: [],
    });
  });
});
