import { beforeEach, describe, expect, it, vi } from "vitest";
import { printedNames } from "@/mapwright/public/printedNames";

const ink = vi.hoisted(() => ({ render: vi.fn(async (_job: unknown) => ({ printed: ["Old Temple"] })), dispose: vi.fn() }));
vi.mock("@/mapwright/public/inkClient", () => ({ createInkClient: () => ink }));

const place = (map_recipe: unknown) => ({ name: "Ashby", map_scale: null, map_recipe: map_recipe as never });
const town = { maker: "town", town: { seed: 1 } };
const keptView = { cx: 0, cy: 0, width: 800 };

beforeEach(() => ink.render.mockClear());

describe("printedNames", () => {
  it("answers from the record without drawing anything", async () => {
    expect(await printedNames(place({ ...town, keptView, printed: ["Market Hall"] }))).toEqual(["Market Hall"]);
    expect(ink.render).not.toHaveBeenCalled();
  });

  it("lays out a town kept before the record, as it was framed (bug: the pictures already out are never checked)", async () => {
    expect(await printedNames(place({ ...town, keptView }))).toEqual(["Old Temple"]);
    expect(ink.render.mock.calls[0][0]).toMatchObject({ output: "names", view: keptView });
    expect(ink.dispose).toHaveBeenCalled();
  });

  it("cannot tell for a picture it cannot lay out again", async () => {
    expect(await printedNames(place(null))).toBeNull();
    expect(await printedNames(place(town))).toBeNull();
    expect(await printedNames(place({ maker: "land", land: { seed: 1 }, keptView }))).toBeNull();
    expect(ink.render).not.toHaveBeenCalled();
  });
});
