import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkReel, leaveFirstComment, lostPost, postReel, readFirstComment, readSchedule, setScheduled, TITLE_COVER } from "./publishing";

let root: string;
const CAPTION = "Combat in Dungeon Grimoire.\n\n#dnd #ttrpg";

/**
 * A recorded Reel `ep` with narrated shots a and b; `takes` names the shots that have a voice take, and
 * `scene` adds a shot with no narration (a painted scene, whose sound is its ambience).
 */
function reel(takes: string[], opts: { built?: boolean; cover?: boolean; scene?: boolean } = {}) {
  const dir = join(root, "ep");
  mkdirSync(join(dir, "vo"), { recursive: true });
  const shots = [{ id: "a", narration: "Line a." }, { id: "b", narration: "Line b." }, ...(opts.scene ? [{ id: "room", narration: "" }] : [])];
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ id: "ep", shots }));
  for (const t of takes) writeFileSync(join(dir, "vo", `${t}.wav`), "x");
  if (opts.built !== false) writeFileSync(join(dir, "ep.mp4"), "x");
  if (opts.cover !== false) writeFileSync(join(dir, "cover.json"), JSON.stringify({ at: 4.5 }));
  return dir;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "promo-publishing-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

describe("checkReel", () => {
  it("passes a voiced, built Reel with its cover and a good caption", () => {
    reel(["a", "b"]);
    expect(checkReel(root, "ep", CAPTION)).toMatchObject({ problems: [], coverAt: 4.5, posted: null });
  });

  it("finds the title cover beside the video, and has none when it is absent", () => {
    const dir = reel(["a", "b"]);
    expect(checkReel(root, "ep", CAPTION).titleCover).toBeNull();
    writeFileSync(join(dir, TITLE_COVER), "x");
    expect(checkReel(root, "ep", CAPTION).titleCover).toBe(join(dir, TITLE_COVER));
  });

  it("refuses a silent draft: a shot with no take", () => {
    reel(["a"]);
    expect(checkReel(root, "ep", CAPTION).problems).toEqual(["no voice take for b: the build is a silent draft"]);
  });

  it("needs no take for a shot with nothing to narrate (a painted scene)", () => {
    reel(["a", "b"], { scene: true });
    expect(checkReel(root, "ep", CAPTION).problems).toEqual([]);
  });

  it("still refuses a narrated shot with no take beside a scene", () => {
    reel(["a"], { scene: true });
    expect(checkReel(root, "ep", CAPTION).problems).toEqual(["no voice take for b: the build is a silent draft"]);
  });

  it("refuses a build older than a take, which would post the old narration", () => {
    const dir = reel(["a", "b"]);
    const past = new Date(Date.now() - 60_000);
    utimesSync(join(dir, "ep.mp4"), past, past);
    expect(checkReel(root, "ep", CAPTION).problems[0]).toMatch(/takes newer than the build \(a\.wav, b\.wav\)/);
  });

  it("refuses a build with no cover time, which would post with Instagram's first frame as the cover", () => {
    reel(["a", "b"], { cover: false });
    expect(checkReel(root, "ep", CAPTION).problems).toEqual(["no cover time (cover.json): assemble it again"]);
  });

  it("refuses a Reel with no caption", () => {
    reel(["a", "b"]);
    expect(checkReel(root, "ep", null).problems[0]).toMatch(/no caption yet/);
  });
});

describe("postReel", () => {
  it("refuses an already-posted Reel before touching the network", async () => {
    const dir = reel(["a", "b"]);
    writeFileSync(join(dir, "posted.json"), JSON.stringify({ id: "ep", permalink: "https://instagram.com/reel/x", postedAt: "2026-11-04T17:00:00Z" }));
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(postReel("token", root, "ep", () => undefined)).rejects.toThrow(/already posted/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("a post whose answer was lost", () => {
  const now = new Date("2026-11-30T00:18:00Z");
  const live = { id: "m1", permalink: "https://instagram.com/reel/a", timestamp: "2026-11-29T22:19:34+0000", caption: "Ferry.\n\n#dnd", thumbnail: null, likes: null, comments: null };

  it("finds the live post with this caption", () => {
    expect(lostPost([live], "Ferry.\n\n#dnd\n", new Set(), now)?.id).toBe("m1");
  });
  it("leaves a post another cut with the same caption recorded as its own", () => {
    expect(lostPost([live], "Ferry.\n\n#dnd", new Set([live.permalink]), now)).toBeNull();
  });
  it("leaves an old post with the same caption, and one with another caption", () => {
    expect(lostPost([{ ...live, timestamp: "2026-11-20T22:00:00+0000" }], "Ferry.\n\n#dnd", new Set(), now)).toBeNull();
    expect(lostPost([live], "Watch.", new Set(), now)).toBeNull();
  });
  it("records it and posts nothing when the Reel is tried again", async () => {
    // Under a real Reel's id, because postReel reads the caption file committed for it.
    renameSync(reel(["a", "b"]), join(root, "mimic"));
    const dir = join(root, "mimic");
    renameSync(join(dir, "ep.mp4"), join(dir, "mimic.mp4"));
    const { caption } = checkReel(root, "mimic");
    const calls: string[] = [];
    vi.stubGlobal("fetch", (url: URL | string, init?: RequestInit) => {
      calls.push(`${init?.method} ${new URL(url).pathname}`);
      const path = new URL(url).pathname;
      const body = path.endsWith("/media")
        ? { data: [{ ...live, caption, timestamp: new Date().toISOString() }] }
        : { data: [{ instagram_business_account: { id: "ig", username: "dg" } }] };
      return Promise.resolve(new Response(JSON.stringify(body)));
    });
    const r = await postReel("token", root, "mimic", () => undefined);
    expect(r.permalink).toBe(live.permalink);
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([]);
    expect(JSON.parse(readFileSync(join(dir, "posted.json"), "utf8"))).toMatchObject({ id: "mimic", mediaId: "m1" });
  });
});

describe("setScheduled", () => {
  it("adds, moves and removes a Reel, keeping the file in time order", () => {
    const file = join(root, "schedule.json");
    setScheduled("late", "2026-11-06T18:00:00+01:00", file);
    setScheduled("early", "2026-11-04T18:00:00+01:00", file);
    expect(readSchedule(file).map((e) => e.id)).toEqual(["early", "late"]);
    setScheduled("early", "2026-11-08T18:00:00+01:00", file);
    expect(readSchedule(file).map((e) => e.id)).toEqual(["late", "early"]);
    setScheduled("late", null, file);
    expect(readSchedule(file)).toEqual([{ id: "early", at: "2026-11-08T18:00:00+01:00" }]);
  });
});

describe("the first comment", () => {
  const record = { id: "ep", account: "dg", mediaId: "m1", permalink: "p", postedAt: "2026-12-09T22:00:00Z" };
  const stub = (answer: Response) => {
    const calls: { path: string; body: string }[] = [];
    vi.stubGlobal("fetch", (url: URL | string, init?: RequestInit) => {
      calls.push({ path: new URL(url).pathname, body: String(init?.body) });
      return Promise.resolve(answer);
    });
    return calls;
  };

  // Fails on: the comment going to another post, or the record not saying it was left (so a rerun leaves it twice).
  it("leaves the comment on the post and records its id", async () => {
    mkdirSync(join(root, "ep"));
    const calls = stub(new Response(JSON.stringify({ id: "c1" })));
    const r = await leaveFirstComment("t", root, record, () => undefined, "Long, crooked or broad?");
    expect(calls[0].path).toMatch(/\/m1\/comments$/);
    expect(new URLSearchParams(calls[0].body).get("message")).toBe("Long, crooked or broad?");
    expect(r.commentId).toBe("c1");
    expect(JSON.parse(readFileSync(join(root, "ep", "posted.json"), "utf8")).commentId).toBe("c1");
  });

  // Fails on: a second comment on a post that has one, or a request for a post with no comment written.
  it("sends nothing when there is no comment or it was already left", async () => {
    const calls = stub(new Response("{}"));
    await leaveFirstComment("t", root, record, () => undefined, null);
    await leaveFirstComment("t", root, { ...record, commentId: "c0" }, () => undefined, "Again?");
    expect(calls).toEqual([]);
  });

  // Fails on: a token without instagram_manage_comments failing a post that is already up.
  it("keeps the post when Instagram refuses the comment", async () => {
    stub(new Response(JSON.stringify({ error: { message: "missing permission", code: 10 } }), { status: 403 }));
    const lines: string[] = [];
    const r = await leaveFirstComment("t", root, record, (l) => lines.push(l), "Long?");
    expect(r).toEqual(record);
    expect(lines[0]).toMatch(/not left: .*missing permission/);
  });

  it("reads a comment file, and none from an empty one", () => {
    writeFileSync(join(root, "a.txt"), "  Pick 1, 2 or 3?\n");
    writeFileSync(join(root, "b.txt"), "\n");
    expect(readFirstComment("a", root)).toBe("Pick 1, 2 or 3?");
    expect(readFirstComment("b", root)).toBeNull();
  });
});
