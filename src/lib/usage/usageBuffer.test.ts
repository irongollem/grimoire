import { beforeEach, describe, expect, it } from "vitest";
import { configureUsage, count, drain, MAX_USAGE_CELLS, resetUsageBuffer, restore } from "./usageBuffer";

const sorted = (items: ReturnType<typeof drain>) =>
  [...items].sort((a, b) => `${a.kind}${a.name}${a.lens}`.localeCompare(`${b.kind}${b.name}${b.lens}`));

describe("usage buffer", () => {
  beforeEach(() => {
    resetUsageBuffer();
  });

  it("records nothing before it is configured", () => {
    count("route", "dashboard");
    expect(drain()).toEqual([]);
  });

  it("records nothing while the context says not to send (child, admin, signed out)", () => {
    configureUsage(() => ({ send: false, lens: "dm" }));
    count("route", "dashboard");
    expect(drain()).toEqual([]);
  });

  it("drops an invalid name instead of throwing", () => {
    configureUsage(() => ({ send: true, lens: "dm" }));
    expect(() => count("action", "Not An Action")).not.toThrow();
    count("route", "Bad Name");
    expect(drain()).toEqual([]);
  });

  it("never throws when the context itself throws", () => {
    configureUsage(() => {
      throw new Error("store not ready");
    });
    expect(() => count("route", "dashboard")).not.toThrow();
    expect(drain()).toEqual([]);
  });

  it("aggregates per cell and keeps the two lenses apart", () => {
    let lens: "dm" | "player" = "dm";
    configureUsage(() => ({ send: true, lens }));
    count("route", "dashboard");
    count("route", "dashboard");
    lens = "player";
    count("route", "dashboard");
    count("action", "damage");
    expect(sorted(drain())).toEqual([
      { kind: "action", name: "damage", lens: "player", n: 1 },
      { kind: "route", name: "dashboard", lens: "dm", n: 2 },
      { kind: "route", name: "dashboard", lens: "player", n: 1 },
    ]);
  });

  it("drain empties the buffer", () => {
    configureUsage(() => ({ send: true, lens: "dm" }));
    count("route", "dashboard");
    drain();
    expect(drain()).toEqual([]);
  });

  it("caps distinct cells but keeps counting the ones it holds", () => {
    configureUsage(() => ({ send: true, lens: "dm" }));
    for (let i = 0; i < MAX_USAGE_CELLS + 10; i++) count("route", `r${i}`);
    count("route", "r0");
    const items = drain();
    expect(items).toHaveLength(MAX_USAGE_CELLS);
    expect(items.find((i) => i.name === "r0")?.n).toBe(2);
  });

  it("restore merges back into counts taken since, and respects the cap", () => {
    configureUsage(() => ({ send: true, lens: "dm" }));
    count("route", "dashboard");
    const taken = drain();
    count("route", "dashboard");
    restore(taken);
    expect(drain()).toEqual([{ kind: "route", name: "dashboard", lens: "dm", n: 2 }]);

    const many = Array.from({ length: MAX_USAGE_CELLS + 5 }, (_, i) => ({
      kind: "route" as const,
      name: `r${i}`,
      lens: "dm" as const,
      n: 1,
    }));
    restore(many);
    expect(drain()).toHaveLength(MAX_USAGE_CELLS);
  });
});
