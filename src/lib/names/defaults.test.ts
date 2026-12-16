import { describe, expect, it } from "vitest";
import { BIOMES } from "./biome";
import { ERAS } from "./eras";
import { HUMAN_GRID, humanCulture } from "./defaults";

const LIBRARY = ["coastal", "draconic_born", "elvish", "gnomish", "halfling", "highcairn", "infernal_touched", "old_weald", "orcish", "rimeholt", "sandreach"].map((s) => `grimoire_names_${s}`);

describe("HUMAN_GRID", () => {
  it("answers every biome and era with a library culture", () => {
    for (const b of BIOMES) for (const e of ERAS) expect(LIBRARY).toContain(humanCulture(b, e));
    for (const b of BIOMES) expect(HUMAN_GRID[b]).toHaveLength(ERAS.length);
  });
  it("reads the design's table in its corners and its exceptions", () => {
    expect(humanCulture("coast", "ancient")).toBe("grimoire_names_coastal");
    expect(humanCulture("hills", "late medieval")).toBe("grimoire_names_highcairn");
    expect(humanCulture("hills", "early medieval")).toBe("grimoire_names_old_weald");
    expect(humanCulture("swamp", "late medieval")).toBe("grimoire_names_coastal");
    expect(humanCulture("city", "classical")).toBe("grimoire_names_sandreach");
    expect(humanCulture("grassland", "early medieval")).toBe("grimoire_names_rimeholt");
    expect(humanCulture("grassland", "late medieval")).toBe("grimoire_names_old_weald");
  });
});
