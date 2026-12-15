import { describe, expect, it } from "vitest";
import { heroDamage } from "./heroHp";
import type { PartyMember } from "@/types/party.types";

const hero = (over: Partial<PartyMember> = {}) =>
  ({ id: "m1", current_hp: 20, temp_hp: 0, conditions: [], death_save_successes: 0, death_save_failures: 0, ...over }) as unknown as PartyMember;

describe("heroDamage", () => {
  // Bug: the form ends but what went past the beast's pool is lost, so the druid walks out unhurt.
  it("ends a beast form at 0 and carries the rest to the druid", () => {
    const form = { monster_id: "wolf", beast_name: "Wolf", beast_hp: 5, beast_max_hp: 11 } as PartyMember["wildshape_state"];
    // PHB 2014 "Wild Shape": excess damage carries over to your normal form. 8 - 5 = 3 off 20.
    const { update, hpLeft } = heroDamage(hero({ wildshape_state: form }), 20, { amount: 8 });
    expect(update).toMatchObject({ wildshape_state: null, current_hp: 17 });
    expect(hpLeft).toBe(17);
  });

  // Bug: a hit on a dying hero only floors their HP at 0 and never costs a death save.
  it("costs a dying hero a death save", () => {
    const { update, outcome } = heroDamage(hero({ current_hp: 0 }), 20, { amount: 3 });
    expect(update.death_save_failures).toBe(1);
    expect(outcome).toBe("dying-worse");
  });
});
