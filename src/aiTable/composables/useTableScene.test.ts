import { describe, expect, it } from "vitest";
import { SIGNAL_KEYS } from "@/lib/campaignLiveSync/registry";
import { HERE_KEY } from "./useTableScene";

describe("useTableScene: who is here", () => {
  // Bug caught: the here list living under its own root, so the narrator moving a character into the place (a write
  // to npcs.location_id) rang the npcs signal and the screen never redrew: Floss talked and had no token.
  it("is refetched by the npcs ring", () => {
    const roots = SIGNAL_KEYS.get("npcs") ?? [];
    expect(roots).toContain(HERE_KEY[0]);
  });
});
