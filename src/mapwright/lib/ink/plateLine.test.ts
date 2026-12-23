import { describe, expect, it } from "vitest";
import { plateSentence } from "@/mapwright/lib/ink/plateLine";

const souls = "480 souls";

describe("the plate under fire and flood", () => {
  it.each([
    ["fire", "waning", "town", "Town scarred by fire  ·  about 480 souls", "Town scarred by fire, about 480 souls"],
    ["fire", "ruined", "city", "Burned ruins of a city", "Burned ruins of a city"],
    ["fire", "abandoned", "village", "Village lost to fire", "Village lost to fire"],
    ["flood", "waning", "hamlet", "Hamlet in flood  ·  about 480 souls", "Hamlet in flood, about 480 souls"],
    ["flood", "ruined", "town", "Drowned ruins of a town", "Drowned ruins of a town"],
    ["flood", "abandoned", "town", "Town lost to the water", "Town lost to the water"],
  ] as const)("says a %s town %s (bug: the plate names no cause, or another step's)", (cause, decline, band, caps, written) => {
    expect(plateSentence({ band, souls, decline, cause }, true)).toBe(caps);
    expect(plateSentence({ band, souls, decline, cause }, false)).toBe(written);
  });

  it.each([
    ["frost", "Land  ·  in the grip of frost", "A land in the grip of frost"],
    ["fire", "Land  ·  scarred by fire", "A land scarred by fire"],
    ["flood", "Land  ·  its valleys in flood", "A land with its valleys in flood"],
  ] as const)("says a land under %s at every step, and not before it falls (bug: a land's plate silent, or burned while whole)", (cause, caps, written) => {
    for (const decline of ["waning", "ruined", "abandoned"] as const) {
      expect(plateSentence({ band: "land", souls, decline, cause }, true)).toBe(caps);
      expect(plateSentence({ band: "land", souls, decline, cause }, false)).toBe(written);
    }
    expect(plateSentence({ band: "land", souls, decline: "none", cause }, false)).toBe("A land of realms, roads and rivers");
    expect(plateSentence({ band: "town", souls, decline: "none", cause }, true)).toBe("Town  ·  480 souls");
  });
});
