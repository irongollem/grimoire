import { describe, expect, it } from "vitest";
import { CAPTION_MAX_CHARS, CAPTION_MAX_HASHTAGS, captionProblems, reelContainerParams, uploadOutcome } from "./instagram";

const OK = "Combat in Dungeon Grimoire.\n\nRoll your own initiative.\n\n#dnd #dnd5e #ttrpg";

describe("captionProblems", () => {
  it("passes a caption Instagram would take as written", () => {
    expect(captionProblems(OK)).toEqual([]);
  });

  it("refuses an empty caption, so a missing caption file's blank never posts", () => {
    expect(captionProblems("  \n")).toContain("the caption is empty");
  });

  it("refuses a caption over the character limit, counting characters rather than UTF-16 units", () => {
    expect(captionProblems("a".repeat(CAPTION_MAX_CHARS))).toEqual([]);
    expect(captionProblems("a".repeat(CAPTION_MAX_CHARS + 1))[0]).toMatch(/characters/);
    // An emoji is one character to Instagram and two UTF-16 units to JavaScript's .length.
    expect(captionProblems("🎲".repeat(CAPTION_MAX_CHARS))).toEqual([]);
  });

  it("refuses more hashtags than Instagram allows", () => {
    const tags = (n: number) => Array.from({ length: n }, (_, i) => `#t${i}`).join(" ");
    expect(captionProblems(`Hi\n\n${tags(CAPTION_MAX_HASHTAGS)}`)).toEqual([]);
    expect(captionProblems(`Hi\n\n${tags(CAPTION_MAX_HASHTAGS + 1)}`)[0]).toMatch(/hashtags/);
  });

  it("catches a tag-line word that lost its #, the slip on the first Workshop Reel", () => {
    expect(captionProblems("Hi\n\n#dnd #dungeonmaster dmtips dndcrafting")).toEqual([
      "the hashtag line has words without a #: dmtips dndcrafting",
    ]);
  });
});

describe("the AI label", () => {
  it("is set on a Reel whose caption says it speaks with an AI voice, and on no other", () => {
    const params = (caption: string) => reelContainerParams({ caption, cover: { atMs: 0 } });
    expect(params("Told by the Narrator, an AI voice.").is_ai_generated).toBe("true");
    expect(params("The Narrator and the prisoner are both AI voices.").is_ai_generated).toBe("true");
    expect(params("Roll for perception.").is_ai_generated).toBeUndefined();
    expect(params("A main voice in the choir.").is_ai_generated).toBeUndefined();
  });
});

describe("reelContainerParams", () => {
  it("sends a title cover as cover_url and no frame offset, so the grid shows the designed cover", () => {
    const p = reelContainerParams({ caption: OK, cover: { url: "https://cdn.example/promo/ep/abc-title-cover.jpg" } });
    expect(p.cover_url).toBe("https://cdn.example/promo/ep/abc-title-cover.jpg");
    expect(p).not.toHaveProperty("thumb_offset");
  });

  // Reach: a Reel posted to followers first reached a handful of 25 followers and few strangers (9 Dec 2026).
  it("posts as a trial Reel that Instagram shares to followers when it does well, and not straight to the feed", () => {
    const p = reelContainerParams({ caption: OK, cover: { atMs: 0 } });
    expect(JSON.parse(p.trial_params)).toEqual({ graduation_strategy: "SS_PERFORMANCE" });
    expect(p).not.toHaveProperty("share_to_feed");
  });

  it("falls back to the frame at the cover time, in whole milliseconds", () => {
    const p = reelContainerParams({ caption: OK, cover: { atMs: 5500.4 } });
    expect(p.thumb_offset).toBe("5500");
    expect(p).not.toHaveProperty("cover_url");
  });
});

describe("uploadOutcome", () => {
  it("takes rupload's success as uploaded", () => {
    expect(uploadOutcome(true, '{"success":true}')).toBe("uploaded");
  });

  // Fails on: retrying a container whose video is already in, which can never succeed (13 Nov 2026, an hour late).
  it("reads 'not in the status to upload' as the video already being in", () => {
    const answer = '{"debug_info":{"retriable":false,"type":"ProcessingFailedError","message":"{\\"success\\":false,\\"error\\":{\\"message\\":\\"The ig container is not in the status to upload a video\\"}}"}}';
    expect(uploadOutcome(false, answer)).toBe("already-in");
  });

  // Fails on: treating the first, often false "Request processing failed" as final, without the retries.
  it("keeps 'Request processing failed' a refusal to retry", () => {
    expect(uploadOutcome(false, '{"debug_info":{"retriable":false,"type":"ProcessingFailedError","message":"Request processing failed"}}')).toBe("refused");
  });
});
