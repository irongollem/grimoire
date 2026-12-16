import { describe, expect, it } from "vitest";
import { mentionAt } from "./tableField";

describe("mentionAt: when an @ is a table being looked up", () => {
  it("reads a name with spaces, so 'Street na' still finds Street names", () => {
    expect(mentionAt("A @Street na")).toEqual({ query: "Street na", start: 2 });
  });

  it.each([
    ["an @ inside a word", "rope@10gp"],
    ["an @ followed by a space", "meet @ dawn"],
    ["an @ long left behind", `@${"a".repeat(41)}`],
    ["no @ at all", "fog rolls in"],
  ])("ignores %s", (_case, text) => {
    expect(mentionAt(text)).toBeNull();
  });
});
