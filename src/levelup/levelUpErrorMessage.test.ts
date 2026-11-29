import { describe, expect, it } from "vitest";
import { isPickCountMismatch, levelUpErrorMessage, SPELL_PICKS_CHANGED_MESSAGE } from "./levelUpErrorMessage";

describe("levelUpErrorMessage", () => {
  const raw = "apply_level_up: Cleric level 4 requires 0 spell and 1 cantrip choices (received 0 and 0)";

  it("replaces the server's pick-count refusal with the instruction to recheck the step", () => {
    expect(levelUpErrorMessage(raw)).toBe(SPELL_PICKS_CHANGED_MESSAGE);
    expect(isPickCountMismatch(raw)).toBe(true);
  });

  it("leaves any other server message as it is", () => {
    const other = "Dueling is not a feat this character can take";
    expect(levelUpErrorMessage(other)).toBe(other);
    expect(isPickCountMismatch(other)).toBe(false);
  });
});
