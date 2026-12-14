import { describe, expect, it } from "vitest";
import { restSheetUpdate } from "./restSheetUpdate";
import { wildShapeRulesFor } from "@/rules/wildshape";
import type { PartyMember } from "@/types/party.types";

const member = (over: Partial<PartyMember> = {}) => ({ conditions: [], wildshapes_used: 2, ...over }) as unknown as PartyMember;
const regain = (edition: "2014" | "2024") => wildShapeRulesFor(null, [], edition);

describe("restSheetUpdate", () => {
  // Bug caught: a long rest leaving the hero in beast form, or at the Exhaustion level it slept at.
  it("lowers Exhaustion by one and leaves the Wild Shape form on a long rest", () => {
    const update = restSheetUpdate(member({ conditions: [{ name: "Exhaustion", level: 3 }] as never }), "long", regain("2014"));
    expect(update).toMatchObject({ wildshape_state: null, wildshapes_used: 0 });
    expect(update.conditions).toEqual([expect.objectContaining({ name: "Exhaustion", level: 2 })]);
  });

  // Bug caught: a 2024 short rest giving every Wild Shape use back, or a 2014 one giving only one.
  it("gives back one Wild Shape use under 2024 and every use under 2014 on a short rest", () => {
    expect(restSheetUpdate(member(), "short", regain("2024"))).toEqual({ wildshapes_used: 1 });
    expect(restSheetUpdate(member(), "short", regain("2014"))).toEqual({ wildshapes_used: 0 });
  });
});
