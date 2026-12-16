import { describe, expect, it } from "vitest";
import { lineClear, routeOnGround } from "@/mapwright/lib/town/routes";
import { testGround } from "@/mapwright/lib/town/testGround";

describe("routeOnGround", () => {
  it("does not step over a river narrower than the lattice", () => {
    // 6 m of water between two nodes 16 m apart: testing only the nodes would cross it.
    const ground = testGround({ river: { y: 8, halfWidth: 3 } });
    expect(routeOnGround({ ground, from: [0, -96], to: [0, 96], lod: 4 })).toBeNull();
  });

  it("starts and ends exactly where asked and goes round what is blocked", () => {
    const ground = testGround();
    const blocked = (x: number, y: number) => Math.abs(x) < 40 && Math.abs(y) < 40;
    const line = routeOnGround({ ground, from: [-101, 3], to: [99, 5], lod: 4, blocked });
    expect(line?.[0]).toEqual([-101, 3]);
    expect(line?.[line.length - 1]).toEqual([99, 5]);
    expect(lineClear(line ?? [], (x, y) => !blocked(x, y))).toBe(true);
  });
});
