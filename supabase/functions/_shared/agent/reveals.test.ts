import { describe, expect, it } from "vitest";
import type { AudienceValue } from "../audience";
import { planPlaceShare, planReveals } from "./reveals";

const ROSIE = "rosie";
const OTHER = "fresco";

const members = (...ids: string[]): AudienceValue => ({ audience: "members", audience_members: ids });
const nobody: AudienceValue = { audience: "nobody", audience_members: [] };
const party: AudienceValue = { audience: "party", audience_members: [] };

describe("planReveals", () => {
  it("shows the place the party stands in to the played character, with its description", () => {
    const plan = planReveals({ memberId: ROSIE, place: { id: "cellar", audience: nobody, descriptionShared: false }, characters: [] });
    expect(plan.place).toEqual({ id: "cellar", audience: members(ROSIE), shareDescription: true });
  });

  it("keeps everyone the place was already shown to, so arriving never takes it away from another player", () => {
    const plan = planReveals({ memberId: ROSIE, place: { id: "cellar", audience: members(OTHER), descriptionShared: true }, characters: [] });
    expect(plan.place?.audience).toEqual(members(OTHER, ROSIE));
  });

  // Bug caught: a place shown to the whole party rewritten as a list, which a character joining later would not be in.
  it("leaves a place shown to the whole party as the party", () => {
    const plan = planReveals({ memberId: ROSIE, place: { id: "cellar", audience: party, descriptionShared: false }, characters: [] });
    expect(plan.place).toEqual({ id: "cellar", audience: party, shareDescription: true });
    expect(planReveals({ memberId: ROSIE, place: null, characters: [{ id: "honeycomb", audience: party }] }).characters).toEqual([]);
  });

  it("shares the description of a place the character could already see but not read about", () => {
    const plan = planReveals({ memberId: ROSIE, place: { id: "cellar", audience: members(ROSIE), descriptionShared: false }, characters: [] });
    expect(plan.place).toEqual({ id: "cellar", audience: members(ROSIE), shareDescription: true });
  });

  it("writes nothing for a room and people the character already knows, so an ordinary turn costs no write", () => {
    const plan = planReveals({
      memberId: ROSIE,
      place: { id: "cellar", audience: members(ROSIE), descriptionShared: true },
      characters: [{ id: "honeycomb", audience: members(OTHER, ROSIE) }],
    });
    expect(plan).toEqual({ place: null, characters: [] });
  });

  it("shows a person who spoke to the played character and to nobody else in the party", () => {
    const plan = planReveals({
      memberId: ROSIE,
      place: null,
      characters: [{ id: "honeycomb", audience: nobody }, { id: "cantor", audience: members(OTHER) }, { id: "ribbon", audience: members(ROSIE) }],
    });
    expect(plan.characters).toEqual([{ id: "honeycomb", audience: members(ROSIE) }, { id: "cantor", audience: members(OTHER, ROSIE) }]);
  });

  it("reveals no place when the party has none", () => {
    expect(planReveals({ memberId: ROSIE, place: null, characters: [] })).toEqual({ place: null, characters: [] });
  });
});

describe("planPlaceShare", () => {
  const place = (over: Partial<{ audience: AudienceValue; descriptionShared: boolean; mapShared: boolean }> = {}) => ({ id: "hall", audience: nobody, descriptionShared: false, mapShared: false, ...over });

  // Bug caught: handing a place over also handing the map over, whatever the story said.
  it("shares the place without its map unless the story gave the map", () => {
    expect(planPlaceShare({ memberId: ROSIE, place: place(), withMap: false })).toEqual({ id: "hall", patch: { audience: "members", audience_members: [ROSIE], is_description_shared: true } });
    expect(planPlaceShare({ memberId: ROSIE, place: place(), withMap: true })?.patch.is_map_shared).toBe(true);
  });

  // Bug caught: a map the DM already shares written again, or a place already known costing a write.
  it("writes only what is new", () => {
    const known = place({ audience: members(ROSIE, OTHER), descriptionShared: true, mapShared: true });
    expect(planPlaceShare({ memberId: ROSIE, place: known, withMap: true })).toBeNull();
    expect(planPlaceShare({ memberId: ROSIE, place: place({ audience: members(ROSIE), descriptionShared: true }), withMap: true })).toEqual({ id: "hall", patch: { is_map_shared: true } });
  });

  // Bug caught: another player's hold on the place dropped by handing it to this character.
  it("keeps whoever already holds the place", () => {
    expect(planPlaceShare({ memberId: ROSIE, place: place({ audience: members(OTHER) }), withMap: false })?.patch.audience_members).toEqual([OTHER, ROSIE]);
  });
});
