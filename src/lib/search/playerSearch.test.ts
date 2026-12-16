import { describe, expect, it } from "vitest";
import { playerGroups, playerRoute, type PlayerRow } from "./playerSearch";

const row = (kind: PlayerRow["kind"], name: string, extra: Partial<PlayerRow> = {}): PlayerRow => ({ kind, id: name, name, note: kind, ...extra });
const names = (rows: PlayerRow[], q: string) => playerGroups(rows, q).map((g) => [g.label, g.items.map((i) => i.name)]);

describe("playerGroups", () => {
  // Bug caught: the sections out of the frame's order, or a row filed under the wrong one.
  it("lists Yours, then Journal, then Rules", () => {
    const rows = [row("compendium", "Healing"), row("quest", "Heal the well"), row("item", "Healing potion")];
    expect(names(rows, "heal")).toEqual([
      ["Yours", ["Healing potion"]],
      ["Journal", ["Heal the well"]],
      ["Rules", ["Healing"]],
    ]);
  });

  // Bug caught: one letter listing everything the player has.
  it("finds nothing under two characters", () => {
    expect(playerGroups([row("item", "Rope")], " r ")).toEqual([]);
  });

  // Bug caught: a journal entry that only mentions the word ranked over the thing named for it, or not found at all.
  it("finds a journal entry by its text, after the names, and shows the words around it", () => {
    const rows = [
      row("journal", "Session 12", { text: "We climbed for a long while before Mira was healed at the shrine" }),
      row("quest", "The healer"),
      row("note", "Heal thyself"),
    ];
    const [journal] = playerGroups(rows, "heal");
    expect(journal.items.map((i) => i.name)).toEqual(["Heal thyself", "The healer", "Session 12"]);
    expect(journal.items[2].detail).toBe("…g while before Mira was healed at the shrine");
  });
});

describe("playerRoute", () => {
  // Bug caught: a session recap sent to DM Notes, which leaves recaps out, or a creature sent to the DM's monster page.
  it.each([
    [row("note", "n", { tab: "sessions" }), "/play/journal?tab=sessions"],
    [row("note", "n", { tab: "dm-notes" }), "/play/journal?tab=dm-notes"],
    [row("creature", "srd_owlbear"), "/play/bestiary"],
    [row("condition", "Prone"), null],
  ])("opens %o on %s", (entry, to) => {
    expect(playerRoute(entry)).toBe(to);
  });
});
