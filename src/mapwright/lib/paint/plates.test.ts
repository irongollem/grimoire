import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderDrawn, renderPlates, type PlateInputs } from "@/mapwright/lib/paint/plates";
import { startingLandRecipe } from "@/mapwright/lib/place/startingLandRecipe";

const ink = vi.hoisted(() => ({ renderLand: vi.fn(), render: vi.fn(), dispose: vi.fn() }));
vi.mock("@/mapwright/public/inkClient", () => ({ createInkClient: () => ink }));

const land = startingLandRecipe({ id: "p", locationType: "region", climate: null });
const inputs: PlateInputs = {
  recipe: { ...land, land: { ...land.land, growth: 0.3 } },
  view: { cx: 1, cy: 2, width: 3 },
  units: "metres",
  name: "Mere",
  unlettered: ["Ford"],
  pixelRatio: 2,
};

beforeEach(() => {
  ink.dispose.mockClear();
  ink.renderLand.mockReset().mockImplementation(async (job: { plate?: string }) => ({
    png: new Blob([job.plate ?? "whole"]),
    printed: [job.plate ?? "whole"],
    ...(job.plate === "lettering" && { left: ["Ford End"], light: { passes: 4 } }),
  }));
});

describe("the plates", () => {
  it("draws both halves of today's kept view and reports what the lettering prints", async () => {
    // Bugs: the year looked at painted; a hidden child named; the bare plate's empty list kept as `printed`.
    const plates = await renderPlates(inputs, false);
    expect(plates.printed).toEqual(["lettering"]);
    // Bug: the DM's "no village names" lost on the way to the plate, or what it left off not reported.
    expect(plates.left).toEqual(["Ford End"]);
    expect(ink.renderLand.mock.calls[1][0]).toMatchObject({ plate: "lettering", smallNames: false });
    expect(await plates.bare.text()).toBe("bare");
    const [job] = ink.renderLand.mock.calls[0];
    expect(job).toMatchObject({ output: "png", view: inputs.view, recipe: { growth: 1 }, options: { unlettered: ["Ford"], pins: [], labels: true } });
    expect(ink.dispose).toHaveBeenCalledTimes(1);
  });

  it("draws the drawn map whole, with no plate", async () => {
    await renderDrawn(inputs);
    expect(ink.renderLand.mock.calls[0][0]).not.toHaveProperty("plate");
  });

  it("stops its worker when a drawing fails", async () => {
    ink.renderLand.mockRejectedValue(new Error("no"));
    await expect(renderPlates(inputs, true)).rejects.toThrow("no");
    expect(ink.dispose).toHaveBeenCalledTimes(1);
  });
});
