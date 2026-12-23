import { describe, expect, it, vi } from "vitest";
import { drawWindow, renderWindow, type WindowDrawing } from "@/mapwright/public/windowPicture";

const mocks = vi.hoisted(() => ({ render: vi.fn(), renderLand: vi.fn(), kept: vi.fn() }));
vi.mock("@/mapwright/public/inkClient", () => ({ createInkClient: () => ({ render: mocks.render, renderLand: mocks.renderLand, dispose: () => {} }) }));
vi.mock("@/mapwright/lib/place/pictureStore", () => ({ keptPicture: mocks.kept, keepPicture: vi.fn(), pictureTicket: vi.fn() }));

describe("drawWindow", () => {
  it("shows a picture kept on this device without drawing the town again", async () => {
    // Bug: every reload generates the whole host town although its window was drawn here before.
    mocks.kept.mockResolvedValue(new Blob(["png"]));
    URL.createObjectURL = () => "blob:kept";
    const drawing = { recipe: { maker: "town", town: {} }, window: { cx: 0, cy: 0, width: 200 }, name: "Quay", sentence: "District of Ashby", units: "feet" };
    expect(await drawWindow(drawing as unknown as WindowDrawing)).toBe("blob:kept");
    expect(mocks.render).not.toHaveBeenCalled();
  });
});

const of = (maker: "town" | "land", name: string, unlettered?: string[]) =>
  ({ recipe: { maker, [maker]: {} }, window: { cx: 0, cy: 0, width: 200 }, name, sentence: "District", units: "feet", unlettered }) as unknown as WindowDrawing;

describe("the players' picture of a window", () => {
  it.each([
    ["town", mocks.render],
    ["land", mocks.renderLand],
  ] as const)("letters none of the hidden names on a %s and says what it did letter (bug: a hidden place named to players)", async (maker, job) => {
    const png = new Blob(["png"]);
    job.mockResolvedValue({ png, printed: ["Fish Street"] });
    expect(await renderWindow(of(maker, "Quay", ["Black Keep"]))).toEqual({ png, printed: ["Fish Street"] });
    expect(job.mock.lastCall![0].options.unlettered).toEqual(["Black Keep"]);
  });

  it("is held apart from the DM's own picture (bug: the DM's lettered picture is served as the players')", async () => {
    mocks.kept.mockResolvedValue(null);
    mocks.render.mockResolvedValue({ png: new Blob(["png"]), printed: [] });
    mocks.render.mockClear();
    let made = 0;
    URL.createObjectURL = () => `blob:${++made}`;
    const dm = await drawWindow(of("town", "Wharf"));
    const players = await drawWindow(of("town", "Wharf", ["Black Keep"]));
    expect(players).not.toBe(dm);
    expect(mocks.render).toHaveBeenCalledTimes(2);
  });
});

describe("a window of a painted map", () => {
  it("is not drawn again for the host's painting or lettering (bug: painting a land redraws every cached window)", async () => {
    mocks.kept.mockResolvedValue(null);
    mocks.render.mockResolvedValue({ png: new Blob(["png"]), printed: [] });
    mocks.render.mockClear();
    URL.createObjectURL = () => "blob:window";
    const drawing = of("town", "Mill");
    await drawWindow(drawing);
    await drawWindow({ ...drawing, recipe: { ...drawing.recipe, painted: { plan: "0", look: "chart" }, printed: ["Mill"] } });
    expect(mocks.render).toHaveBeenCalledTimes(1);
  });
});
