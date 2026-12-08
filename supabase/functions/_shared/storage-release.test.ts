import { describe, it, expect } from "vitest";
import { drain, filesOfStem, releaseNow, IN_USE_CHUNK, type ReleaseDeps, type DueRelease } from "./storage-release.ts";
import { R2_BUCKET_IDS } from "./r2/config.ts";

const BUCKET = R2_BUCKET_IDS[0];

interface Fake {
  deps: ReleaseDeps;
  calls: string[];
  settled: { bucket: string; stems: string[]; before: string }[];
  deletedR2: string[];
}

/** An in-memory store: `due` is handed out once (the real settle removes it), `objects` are R2 paths. */
function fake(opts: {
  due: DueRelease[];
  inUse?: string[];
  objects?: string[];
  failDeleteOf?: string;
}): Fake {
  const state: Fake = { deps: undefined as unknown as ReleaseDeps, calls: [], settled: [], deletedR2: [] };
  let queue = [...opts.due];
  state.deps = {
    async dueReleases() {
      state.calls.push("due");
      const batch = queue;
      return batch;
    },
    async stemsInUse(stems) {
      state.calls.push("inUse");
      return stems.filter((s) => (opts.inUse ?? []).includes(s));
    },
    async settle(bucket, stems, before) {
      state.calls.push("settle");
      state.settled.push({ bucket, stems, before });
      queue = queue.filter((d) => !(d.bucket === bucket && stems.includes(d.stem)));
    },
    async listR2Paths(_bucket, stem) {
      return (opts.objects ?? []).filter((p) => p.startsWith(stem));
    },
    async deleteR2Paths(_bucket, paths) {
      if (opts.failDeleteOf && paths.some((p) => p.startsWith(opts.failDeleteOf!))) throw new Error("boom");
      state.deletedR2.push(...paths);
    },
    async listSupabasePaths() {
      return [];
    },
    async removeSupabasePaths() {},
    async releaseStored() {},
    async clearProvenance() {},
  };
  return state;
}

const options = (now: () => number = () => 1_000, deadlineMs = 100_000) => ({
  graceText: "24 hours",
  batchSize: 200,
  deadlineMs,
  now,
});

describe("filesOfStem", () => {
  it("drops a neighbour that only shares the prefix, keeps the original and its size variants", () => {
    // Bug: deleting by raw prefix would take u/abcdef.webp along with u/abc.
    expect(
      filesOfStem(["u/abc.webp", "u/abc_w200.webp", "u/abc_w600.webp", "u/abcdef.webp", "u/abcdef_w200.webp"], "u/abc"),
    ).toEqual(["u/abc.webp", "u/abc_w200.webp", "u/abc_w600.webp"]);
  });
});

describe("drain", () => {
  it("deletes a free file with its variants and settles it", async () => {
    const f = fake({ due: [{ bucket: BUCKET, stem: "u/abc" }], objects: ["u/abc.webp", "u/abc_w200.webp", "u/abcdef.webp"] });
    const result = await drain(f.deps, options());
    expect(f.deletedR2).toEqual(["u/abc.webp", "u/abc_w200.webp"]);
    expect(f.settled[0].stems).toEqual(["u/abc"]);
    expect(result).toEqual({ examined: 1, deleted: 1, kept: 0, files: 2, failed: 0 });
  });

  it("keeps a file a row still names, and still settles it so it is not re-checked nightly", async () => {
    // Bug: deleting without the in-use check destroys a picture that is on screen.
    const f = fake({ due: [{ bucket: BUCKET, stem: "u/abc" }], inUse: ["u/abc"], objects: ["u/abc.webp"] });
    const result = await drain(f.deps, options());
    expect(f.deletedR2).toEqual([]);
    expect(f.settled.map((s) => s.stems)).toEqual([["u/abc"]]);
    expect(result.kept).toBe(1);
  });

  it("settles an unknown bucket without deleting anything", async () => {
    // Bug: the trigger parses URLs loosely; an unregistered "bucket" must never reach R2.
    const f = fake({ due: [{ bucket: "not-a-bucket", stem: "u/abc" }], objects: ["u/abc.webp"] });
    await drain(f.deps, options());
    expect(f.deletedR2).toEqual([]);
    expect(f.settled).toEqual([{ bucket: "not-a-bucket", stems: ["u/abc"], before: expect.any(String) }]);
  });

  it("does not settle a stem whose delete failed, but still handles the others", async () => {
    // Bug: settling a failed delete drops it from the queue and the file leaks forever.
    const f = fake({
      due: [{ bucket: BUCKET, stem: "u/bad" }, { bucket: BUCKET, stem: "u/good" }],
      objects: ["u/bad.webp", "u/good.webp"],
      failDeleteOf: "u/bad",
    });
    const result = await drain(f.deps, options());
    expect(f.settled.flatMap((s) => s.stems)).toEqual(["u/good"]);
    expect(f.deletedR2).toEqual(["u/good.webp"]);
    expect(result.deleted).toBe(1);
    // Bug: a swallowed failure with no count makes a night of failed deletes look like a quiet night.
    expect(result.failed).toBe(1);
  });

  it("settles with the time taken before the batch was read", async () => {
    // Bug: a `before` taken after the read would erase a release that arrived while the batch was processed.
    let clock = 1_000;
    const f = fake({ due: [{ bucket: BUCKET, stem: "u/abc" }], objects: ["u/abc.webp"] });
    const original = f.deps.dueReleases;
    f.deps.dueReleases = async (g, l) => {
      const rows = await original(g, l);
      clock = 9_000;
      return rows;
    };
    await drain(f.deps, options(() => clock));
    expect(f.settled[0].before).toBe(new Date(1_000).toISOString());
  });

  it("stops at the deadline instead of draining forever", async () => {
    // Bug: without the deadline a long queue outlives the edge runtime's limit.
    let clock = 0;
    const f = fake({ due: [] });
    let reads = 0;
    f.deps.dueReleases = async () => {
      reads += 1;
      clock += 60_000;
      return [{ bucket: "not-a-bucket", stem: `u/${reads}` }];
    };
    f.deps.settle = async () => {};
    await drain(f.deps, options(() => clock, 100_000));
    expect(reads).toBe(2);
  });

  it("does not spin on a failed stem that the next read returns again", async () => {
    // Bug: an unsettled failure comes back every read, so the loop would run to the deadline.
    const f = fake({ due: [{ bucket: BUCKET, stem: "u/bad" }], objects: ["u/bad.webp"], failDeleteOf: "u/bad" });
    await drain(f.deps, options());
    expect(f.calls.filter((c) => c === "due")).toHaveLength(2);
  });
});

describe("releaseNow", () => {
  it("keeps a file a row still names and deletes the rest", async () => {
    // Bug: the picker's delete would remove a picture another row shows.
    const f = fake({ due: [], inUse: ["u/abc"], objects: ["u/abc.webp", "u/def.webp", "u/def_w300.webp"] });
    expect(await releaseNow(f.deps, BUCKET, ["u/abc", "u/def"])).toEqual({ deleted: 2, inUse: ["u/abc"] });
    expect(f.deletedR2).toEqual(["u/def.webp", "u/def_w300.webp"]);
  });

  it("asks which files are in use once for the whole set", async () => {
    // Bug: one lookup per file scans the whole database again for every chunk of a painting.
    const f = fake({ due: [], objects: ["u/a.webp", "u/b.webp", "u/c.webp"] });
    await releaseNow(f.deps, BUCKET, ["u/a", "u/b", "u/c", "u/a"]);
    expect(f.calls.filter((c) => c === "inUse")).toHaveLength(1);
  });

  it("refuses a set larger than one lookup can take", async () => {
    // Bug: an unbounded set turns one request into a lookup the database cannot finish.
    const f = fake({ due: [] });
    const many = Array.from({ length: IN_USE_CHUNK + 1 }, (_, i) => `u/${i}`);
    await expect(releaseNow(f.deps, BUCKET, many)).rejects.toThrow(/at most/);
  });
});
