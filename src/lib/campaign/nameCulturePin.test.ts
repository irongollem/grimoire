import { describe, expect, it } from "vitest";
import { restoredNameCulture } from "./nameCulturePin";

const OLD = "aaaaaaaa-0000-4000-8000-000000000001";
const NEW = "bbbbbbbb-0000-4000-8000-000000000002";
const OUTSIDE = "cccccccc-0000-4000-8000-000000000003";
const ids = new Map([[OLD, NEW]]);

describe("restoredNameCulture (#1449)", () => {
  // Bug caught: a restored place still pinned to the old campaign's table, which the new campaign cannot read.
  it("follows a table the file carries to its restored copy", () => {
    expect(restoredNameCulture(OLD, ids, true)).toBe(NEW);
    expect(restoredNameCulture(OLD, ids, false)).toBe(NEW);
  });

  // Bug caught: a library culture cleared (or sent through the id map) as if it were a row of the account's.
  it("keeps a library id either way", () => {
    expect(restoredNameCulture("grimoire_names_coastal", ids, true)).toBe("grimoire_names_coastal");
    expect(restoredNameCulture("grimoire_names_coastal", ids, false)).toBe("grimoire_names_coastal");
  });

  // Bug caught: a bundle import leaving a pin to a table that never travelled, so the names fall back silently.
  it("keeps an outside uuid for a backup and clears it for a bundle", () => {
    expect(restoredNameCulture(OUTSIDE, ids, true)).toBe(OUTSIDE);
    expect(restoredNameCulture(OUTSIDE, ids, false)).toBeNull();
  });

  // Bug caught: an absent pin written as an empty string or undefined, which the text column refuses or reads as a culture.
  it.each([null, undefined, ""])("reads %j as no pin", (pin) => {
    expect(restoredNameCulture(pin, ids, true)).toBeNull();
  });
});
