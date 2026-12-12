import { describe, expect, it } from "vitest";
import { canIlluminate } from "./canIlluminate";

describe("canIlluminate", () => {
  // Bug: an outside picture was opened in the workbench, tainted its canvas and failed on the first bake.
  it("refuses a picture from outside our storage, and no picture", () => {
    expect(canIlluminate("https://elsewhere.test/pic.png")).toBe(false);
    expect(canIlluminate(null)).toBe(false);
  });

  it("accepts a picture served from our storage", () => {
    expect(canIlluminate("https://ref.supabase.co/storage/v1/object/public/npc-portraits/u1/a.webp")).toBe(true);
  });
});
