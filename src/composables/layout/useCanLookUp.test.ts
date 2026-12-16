import { describe, expect, it, vi } from "vitest";
import { useCanLookUp } from "./useCanLookUp";

const auth = { isPlayer: true };
const route = { meta: {} as { layout?: string } };
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("vue-router", () => ({ useRoute: () => route }));

describe("useCanLookUp", () => {
  // Bug caught: a player given the DM's Look up outside the portal, or left without any search inside it.
  it.each([
    [true, "player", true],
    [true, undefined, false],
    [false, undefined, true],
    [false, "player", true],
  ])("player %s in layout %s: %s", (isPlayer, layout, expected) => {
    auth.isPlayer = isPlayer;
    route.meta = { layout };
    expect(useCanLookUp().value).toBe(expected);
  });
});
