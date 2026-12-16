import { describe, expect, it } from "vitest";
import { plainLabel, referencesTables, tableRefsOf, tableToken } from "./refs";

describe("table tokens in a label", () => {
  const label = `${tableToken("grimoire_forest_road-2")} near {{table:9f1c-ab}} {{table:}} {{table:a b}}`;

  // Own ids are uuids and library ids use underscores; a half-typed token stays text.
  it("finds library and own ids and leaves malformed tokens alone", () => {
    expect(tableRefsOf(label)).toEqual(["grimoire_forest_road-2", "9f1c-ab"]);
  });

  it("shows each token by name, or as missing, keeping the text around it", () => {
    const nameOf = (id: string) => (id === "9f1c-ab" ? "Weather" : null);
    expect(plainLabel(label, nameOf)).toBe("@missing table near @Weather {{table:}} {{table:a b}}");
  });

  it("asks for tables only when an entry names one", () => {
    expect(referencesTables([{ label: "wolves" }, { label: "{{table:x}}" }])).toBe(true);
    expect(referencesTables([{ label: "wolves" }])).toBe(false);
  });
});
