import { describe, expect, it, vi } from "vitest";
import { drawWindow, type WindowDrawing } from "@/mapwright/public/windowPicture";

const mocks = vi.hoisted(() => ({ render: vi.fn(), kept: vi.fn() }));
vi.mock("@/mapwright/public/inkClient", () => ({ createInkClient: () => ({ render: mocks.render, dispose: () => {} }) }));
vi.mock("@/mapwright/lib/place/pictureStore", () => ({ keptPicture: mocks.kept, keepPicture: vi.fn() }));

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
