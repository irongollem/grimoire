import { describe, expect, it } from "vitest";
import { d20GearOf } from "./d20Gear";

describe("d20GearOf", () => {
  // Bug caught: the burden dropped with the gear while a Wild Shape form is worn, so a character in beast form, still carrying the pack, walks and rolls as if it were not.
  it("hands the burden on in any shape, and the worn gear only in the character's own", () => {
    expect(d20GearOf([], { ready: true, shaped: false, burden: "heavily_encumbered" })).toMatchObject({ burden: "heavily_encumbered", items: [] });
    expect(d20GearOf([], { ready: true, shaped: true, burden: "heavily_encumbered" })).toEqual({ burden: "heavily_encumbered" });
  });

  it("states no burden when the table plays without the rule or the pack could not be weighed", () => {
    expect(d20GearOf([], { ready: true, shaped: false })).not.toHaveProperty("burden");
    expect(d20GearOf([], { ready: true, shaped: true, burden: undefined })).toEqual({});
  });
});
