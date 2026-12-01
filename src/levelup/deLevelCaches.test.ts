import { describe, expect, it } from "vitest";
import type { PartyMember } from "@/types/party.types";
import { buildDeLevelCaches } from "./deLevelCaches";

const member = { class_resources: {} } as unknown as PartyMember;

const run = (classResources: Parameters<typeof buildDeLevelCaches>[0]["classResources"]) =>
  buildDeLevelCaches({ member, classResources });

describe("buildDeLevelCaches", () => {
  // Bug caught (#1306): sending class_resources unchanged would overwrite the pools the database leaves alone.
  it("leaves class_resources out when the pools do not change", () => {
    expect(run({})).not.toHaveProperty("class_resources");
  });

  // Bug caught: the lower level's pools were never sent, so a maximum from the level taken back stayed.
  it("sends class_resources when the lower level's pools differ", () => {
    const pools = { rage: { max: 2, used: 0 } } as unknown as Parameters<typeof buildDeLevelCaches>[0]["classResources"];
    expect(run(pools).class_resources).toEqual(pools);
  });

  // Bug caught: the browser sent a spell slot table of its own, which the database now derives.
  it("never carries spell slots", () => {
    expect(run({})).not.toHaveProperty("spell_slots");
  });
});
