import { beforeEach, describe, expect, it } from "vitest";
import { abandonNewFeature, deliverNewFeature, expectNewFeature, takeNewFeature } from "./featureHandoff";

beforeEach(() => abandonNewFeature());

describe("featureHandoff", () => {
  // Bug caught: the handoff taking a feature that nobody asked for (an editor opened from a link, not from a sheet).
  it("delivers only to a sheet that is waiting, and only for the way back it asked for", () => {
    deliverNewFeature("/play/features", "f1");
    expect(takeNewFeature("m1")).toBeNull();
    expectNewFeature("m1", "/play/features");
    deliverNewFeature("/elsewhere", "f1");
    expect(takeNewFeature("m1")).toBeNull();
  });

  // Bug caught: a second visit (or a reload's remount) adding the same feature again.
  it("hands a made feature over once, to the character it was made for", () => {
    expectNewFeature("m1", "/play/features");
    deliverNewFeature("/play/features", "f1");
    expect(takeNewFeature("m2")).toBeNull();
    expect(takeNewFeature("m1")).toBe("f1");
    expect(takeNewFeature("m1")).toBeNull();
  });

  // Bug caught: Cancel leaving the sheet waiting, so a later unrelated creation is given to the character.
  it("forgets a waiting sheet when the editor is left without making anything", () => {
    expectNewFeature("m1", "/play/features");
    abandonNewFeature();
    deliverNewFeature("/play/features", "f1");
    expect(takeNewFeature("m1")).toBeNull();
  });
});
