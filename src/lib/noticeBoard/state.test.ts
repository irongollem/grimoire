import { describe, expect, it } from "vitest";
import { noticeBoardState } from "./state";

describe("noticeBoardState", () => {
  it("is presenting whenever the board is being presented", () => {
    expect(noticeBoardState({ is_revealed: true }, true)).toBe("presenting");
  });
  it("is shown when revealed but not presented, and nothing when hidden", () => {
    expect(noticeBoardState({ is_revealed: true }, false)).toBe("shown");
    expect(noticeBoardState({ is_revealed: false }, false)).toBeNull();
  });
});
