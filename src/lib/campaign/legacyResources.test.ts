import { describe, expect, it } from "vitest";
import { upgradePartyMemberResources } from "./legacyResources";

describe("upgradePartyMemberResources", () => {
  // Bug caught: the old column was passed on, and the insert was refused for a column the table no longer has.
  it("drops the stored pools and keeps only what is spent, as a count", () => {
    const out: Record<string, unknown> = upgradePartyMemberResources({
      id: "pm",
      class_resources: {
        ki_points: { current: 2, max: 5, rest: "short" },
        rage: { current: 3, max: 3, rest: "long" },
      },
    });
    expect(out).toEqual({ id: "pm", resources_used: { ki_points: { used: 3, rest: "short" } } });
    expect(out).not.toHaveProperty("class_resources");
  });

  // Bug caught: a pool that comes back on a long rest was written as a short-rest pool, so a short rest gave back what only a long one should.
  it("keeps a short rest, makes any other rest long, and keeps the short-rest regain", () => {
    const out: Record<string, unknown> = upgradePartyMemberResources({
      class_resources: {
        channel: { current: 1, max: 2, rest: "long", short_rest_regain: 1 },
        odd: { current: 0, max: 1, rest: "none" },
      },
    });
    expect(out.resources_used).toEqual({
      channel: { used: 1, rest: "long", short_rest_regain: 1 },
      odd: { used: 1, rest: "long" },
    });
  });

  // Bug caught: a stored count above its maximum, or a malformed entry, became a negative or NaN spend.
  it("ignores a pool with nothing spent, an overfull one, and one that is not a pool", () => {
    const out: Record<string, unknown> = upgradePartyMemberResources({
      class_resources: { full: { current: 4, max: 4, rest: "long" }, over: { current: 9, max: 4, rest: "long" }, bad: { current: "x", max: 4, rest: "long" }, nothing: null },
    });
    expect(out.resources_used).toEqual({});
  });

  // Bug caught: a file written since (with the new column) had its spent uses overwritten by an empty translation of a stale old column.
  it("leaves a current row's spent uses alone, and still drops the old column", () => {
    const out: Record<string, unknown> = upgradePartyMemberResources({ id: "pm", class_resources: {}, resources_used: { rage: { used: 1, rest: "long" } } });
    expect(out).toEqual({ id: "pm", resources_used: { rage: { used: 1, rest: "long" } } });
  });

  it("returns a row that never had the old column as it is", () => {
    const row = { id: "pm", resources_used: {} };
    expect(upgradePartyMemberResources(row)).toBe(row);
  });
});
