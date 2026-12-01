import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { embedXmpInPng, embedXmpInWebp } from "../supabase/functions/_shared/provenance/embed.ts";
import { sniffImageFormat } from "../supabase/functions/_shared/provenance/sniff.ts";
import type { AiProvenance } from "../supabase/functions/_shared/provenance/types.ts";
import { buildXmpPacket } from "../supabase/functions/_shared/provenance/xmp.ts";
import { readProvenanceFromBytes } from "./backfill-image-provenance";
import {
  assertMayWrite,
  buildMoveVariants,
  buildNewOriginal,
  collectJobs,
  decideEncode,
  fileStem,
  parseCli,
  putDecision,
  qualify,
  selectJobs,
  selectRowsByExactUrl,
  SOURCE_COLUMNS,
  updateOrder,
  variantPaths,
  type Qualified,
} from "./move-library-art-to-srd";

const ADMIN = "fc8ae595-641f-4127-87ad-03588f3710d1";
const ORIGIN = "https://abc.supabase.co/storage/v1/object/public";
const PROV: AiProvenance = {
  generatorType: "item",
  provider: "openai",
  model: "gpt-image-1",
  generatedAt: "2026-08-04T12:00:00.000Z",
  edited: false,
};

async function png(width: number, height: number): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } } }).png().toBuffer());
}
async function webp(width: number, height: number): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r: 20, g: 90, b: 200 } } }).webp().toBuffer());
}
async function jpeg(width: number, height: number): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r: 20, g: 200, b: 90 } } }).jpeg().toBuffer());
}
function marked(bytes: Uint8Array): Uint8Array {
  return embedXmpInWebp(bytes, buildXmpPacket(PROV));
}

describe("qualify", () => {
  it("sends an item in a user folder to item-images/srd as WebP", () => {
    const q = qualify(`${ORIGIN}/asset-images/${ADMIN}/abc.png`, "item") as Qualified;
    expect(q.bucket).toBe("asset-images");
    expect(q.stem).toBe("abc");
    expect(q.extension).toBe("png");
    expect(q.targetBucket).toBe("item-images");
    expect(q.targetPath).toBe("srd/abc.webp");
  });

  it("sends a background from asset-images to background-images/srd", () => {
    const q = qualify(`https://cdn.example.com/asset-images/${ADMIN}/bg.webp`, "background") as Qualified;
    expect(q.bucket).toBe("asset-images");
    expect(q.targetBucket).toBe("background-images");
    expect(q.targetPath).toBe("srd/bg.webp");
  });

  it("sends species art from asset-images to species-images/srd", () => {
    const q = qualify(`https://cdn.example.com/asset-images/${ADMIN}/catfolk.webp`, "species") as Qualified;
    expect(q.targetBucket).toBe("species-images");
    expect(q.targetPath).toBe("srd/catfolk.webp");
  });

  it("sends Dungeon Craft library art to the srd/ of its own bucket (#1060)", () => {
    const cases = [["trap", "trap-images"], ["dungeon_feature", "dungeon-feature-images"], ["puzzle", "puzzle-images"], ["dressing", "dressing-images"]] as const;
    for (const [kind, bucket] of cases) {
      const q = qualify(`https://cdn.example.com/${bucket}/${ADMIN}/x.webp`, kind) as Qualified;
      expect(q.targetBucket).toBe(bucket);
      expect(q.targetPath).toBe("srd/x.webp");
      expect(qualify(`https://cdn.example.com/${bucket}/srd/x.webp`, kind)).toEqual({ skip: "already-srd" });
      // Bundled art published by art:publish is already canonical: not a user folder, so not ours to move.
      expect(qualify(`https://cdn.example.com/app-art/${bucket}/x.webp`, kind)).toEqual({ skip: expect.any(String) });
    }
  });

  it("sends a monster to monster-images/srd", () => {
    const q = qualify(`https://cdn.example.com/monster-images/${ADMIN}/m.webp`, "monster") as Qualified;
    expect(q.targetBucket).toBe("monster-images");
    expect(q.targetPath).toBe("srd/m.webp");
  });

  it("skips what is already under srd/", () => {
    expect(qualify(`${ORIGIN}/item-images/srd/abc.webp`, "item")).toEqual({ skip: "already-srd" });
  });

  it("skips a first segment that is not a uuid, an unregistered bucket and a variant", () => {
    expect(qualify(`${ORIGIN}/item-images/shared/abc.webp`, "item")).toEqual({ skip: "not-user-folder" });
    expect(qualify(`${ORIGIN}/not-a-bucket/${ADMIN}/abc.webp`, "item")).toEqual({ skip: "unregistered-bucket" });
    expect(qualify(`${ORIGIN}/item-images/${ADMIN}/abc_w400.webp`, "item")).toEqual({ skip: "variant" });
  });
});

describe("fileStem", () => {
  it("splits the last segment", () => {
    expect(fileStem(`${ADMIN}/a.b.png`)).toEqual({ stem: "a.b", extension: "png" });
    expect(fileStem("noext")).toEqual({ stem: "noext", extension: "" });
  });
});

describe("collectJobs and selectJobs", () => {
  const rows = [
    { url: `${ORIGIN}/asset-images/${ADMIN}/a.png`, kind: "item" as const, source: "library_items.image_url" },
    { url: `${ORIGIN}/item-images/${ADMIN}/a.webp`, kind: "item" as const, source: "library_items.image_url" },
    { url: `${ORIGIN}/monster-images/${ADMIN}/m.webp`, kind: "monster" as const, source: "library_monsters.image_url" },
    { url: `${ORIGIN}/item-images/srd/done.webp`, kind: "item" as const, source: "library_items.image_url" },
    { url: "https://example.com/x.png", kind: "item" as const, source: "library_items.image_url" },
  ];

  it("groups old URLs of one stem, counts moved and ignored rows", () => {
    const { jobs, alreadyMoved, ignored } = collectJobs(rows);
    expect(jobs).toHaveLength(2);
    expect(jobs[0].oldUrls).toHaveLength(2);
    expect(jobs[0].targetPath).toBe("srd/a.webp");
    expect(alreadyMoved).toBe(1);
    expect(ignored).toBe(1);
  });

  it("lists a repeated old URL and a repeated source once, and keeps the same stem in two buckets as two jobs", () => {
    const item = { url: `${ORIGIN}/asset-images/${ADMIN}/a.png`, kind: "item" as const, source: "library_items.image_url" };
    const { jobs } = collectJobs([item, item, { url: `${ORIGIN}/monster-images/${ADMIN}/a.png`, kind: "monster" as const, source: "library_monsters.image_url" }]);
    expect(jobs).toHaveLength(2);
    expect(jobs[0].oldUrls).toEqual([item.url]);
    expect(jobs[0].sources).toEqual(["library_items.image_url"]);
    expect(jobs.map((j) => j.targetBucket)).toEqual(["item-images", "monster-images"]);
  });

  it("narrows by --only and --limit, and refuses an --only that names nothing", () => {
    const { jobs } = collectJobs(rows);
    expect(selectJobs(jobs, { only: "m", limit: null })).toHaveLength(1);
    expect(selectJobs(jobs, { only: null, limit: 1 })).toHaveLength(1);
    expect(() => selectJobs(jobs, { only: "nope", limit: null })).toThrow(/--only nope/);
  });
});

describe("decideEncode", () => {
  it("copies real WebP and re-encodes everything else", async () => {
    expect(decideEncode(await webp(4, 4), "webp").action).toBe("copy");
    expect(decideEncode(await png(4, 4), "png").action).toBe("reencode");
    const jpegUnderWebp = decideEncode(await jpeg(4, 4), "webp");
    expect(jpegUnderWebp.action).toBe("reencode");
    expect(jpegUnderWebp.reason).toMatch(/\.webp name/);
    expect(decideEncode(new Uint8Array([1, 2, 3]), "gif").action).toBe("reencode");
  });
});

describe("variantPaths and selectRowsByExactUrl", () => {
  it("names the four variants", () => {
    expect(variantPaths("srd/a.webp")).toEqual(["srd/a_w200.webp", "srd/a_w300.webp", "srd/a_w400.webp", "srd/a_w600.webp"]);
  });

  it("matches the exact URL only", () => {
    const rows = [{ url: "https://x/a.webp" }, { url: "https://x/a.webp?v=2" }, { url: "https://x/a.webp.bak" }, { url: "https://x/b.webp" }];
    expect(selectRowsByExactUrl(rows, ["https://x/a.webp"])).toEqual([{ url: "https://x/a.webp" }]);
  });
});

describe("parseCli and assertMayWrite", () => {
  it("defaults to a dry run", () => {
    expect(parseCli([])).toEqual({ write: false, yesProduction: false, limit: null, only: null, out: null, libraryOwner: null, cdnBase: null });
  });

  it("reads every option", () => {
    const opts = parseCli(["--write", "--yes-production", "--limit", "3", "--only", "abc", "--out", "p.json", "--library-owner", ADMIN.toUpperCase(), "--cdn-base", "https://cdn.x/"]);
    expect(opts).toMatchObject({ write: true, yesProduction: true, limit: 3, only: "abc", out: "p.json", libraryOwner: ADMIN, cdnBase: "https://cdn.x/" });
  });

  it("reads a blank --cdn-base as none", () => {
    expect(parseCli(["--cdn-base", "   "]).cdnBase).toBeNull();
  });

  it("refuses a bad limit, a bad owner and an unknown flag", () => {
    expect(() => parseCli(["--limit", "0"])).toThrow(/positive integer/);
    expect(() => parseCli(["--limit", "x"])).toThrow(/positive integer/);
    expect(() => parseCli(["--library-owner", "nope"])).toThrow(/uuid/);
    expect(() => parseCli(["--delete"])).toThrow();
  });

  it("refuses a production write without --yes-production, allows a dry run and loopback", () => {
    expect(() => assertMayWrite({ write: true, yesProduction: false }, "https://abc.supabase.co")).toThrow(/--yes-production/);
    expect(() => assertMayWrite({ write: true, yesProduction: true }, "https://abc.supabase.co")).not.toThrow();
    expect(() => assertMayWrite({ write: false, yesProduction: false }, "https://abc.supabase.co")).not.toThrow();
    expect(() => assertMayWrite({ write: true, yesProduction: false }, "http://127.0.0.1:54321")).not.toThrow();
  });
});

describe("encode round trip", () => {
  it("copies a marked WebP byte for byte, and keeps the mark through the variants", async () => {
    const old = marked(await webp(900, 1200));
    const out = await buildNewOriginal(old, "webp");
    expect(out.decision.action).toBe("copy");
    expect(Buffer.from(out.bytes).equals(Buffer.from(old))).toBe(true);
    expect(out.provenance).toEqual(PROV);

    const variants = await buildMoveVariants(out.bytes, "srd/a.webp", out.provenance);
    expect(variants.map((v) => v.path)).toEqual(variantPaths("srd/a.webp"));
    for (const v of variants) {
      expect(sniffImageFormat(v.bytes)).toBe("image/webp");
      expect(readProvenanceFromBytes(v.bytes)).toEqual(PROV);
    }
  });

  it("re-encodes a PNG to WebP, unmarked stays unmarked and variants are never upscaled", async () => {
    const out = await buildNewOriginal(await png(300, 450), "png");
    expect(out.decision.action).toBe("reencode");
    expect(sniffImageFormat(out.bytes)).toBe("image/webp");
    expect(out.provenance).toBeNull();
    expect(readProvenanceFromBytes(out.bytes)).toBeNull();

    const variants = await buildMoveVariants(out.bytes, "srd/a.webp", out.provenance);
    for (const v of variants) {
      expect(readProvenanceFromBytes(v.bytes)).toBeNull();
      const meta = await sharp(v.bytes).metadata();
      expect(meta.width).toBeLessThanOrEqual(Math.min(300, v.width));
    }
    const w600 = variants.find((v) => v.width === 600);
    expect((await sharp((w600 as { bytes: Uint8Array }).bytes).metadata()).width).toBe(300);
  });

  it("re-encodes JPEG bytes under a .webp name to real WebP", async () => {
    const out = await buildNewOriginal(await jpeg(64, 64), "webp");
    expect(out.decision.action).toBe("reencode");
    expect(sniffImageFormat(out.bytes)).toBe("image/webp");
  });

  it("carries the mark through a re-encode of a marked PNG original", async () => {
    const markedPng = embedXmpInPng(await png(64, 64), buildXmpPacket(PROV));
    const out = await buildNewOriginal(markedPng, "png");
    expect(sniffImageFormat(out.bytes)).toBe("image/webp");
    expect(readProvenanceFromBytes(out.bytes)).toEqual(PROV);
  });
});

describe("updateOrder", () => {
  it("rewrites the source rows last, so an interrupted job is still a job on the next run", () => {
    for (const kind of ["item", "monster", "background", "species", "trap", "dungeon_feature", "puzzle", "dressing"] as const) {
      const order = updateOrder(kind);
      const sources = SOURCE_COLUMNS.filter((c) => c.kind === kind);
      expect(order.slice(-sources.length).map((c) => `${c.table}.${c.column}`)).toEqual(sources.map((c) => `${c.table}.${c.column}`));
      expect(order.length).toBeGreaterThanOrEqual(sources.length);
      expect(order.every((c) => c.kind === kind)).toBe(true);
    }
  });

  // Bug: the item or monster picture still read from a dropped art table, so a job never found the rows that hold it (and the move never ran).
  it("rewrites the picture on the library row itself (and an item's mundane copy), and only the library row for a background or species", () => {
    expect(updateOrder("item").map((c) => `${c.table}.${c.column}`)).toEqual(["library_items.mundane_image_url", "library_items.image_url"]);
    expect(updateOrder("monster").map((c) => `${c.table}.${c.column}`)).toEqual(["library_monsters.image_url", "library_monsters.cutout_url"]);
    expect(updateOrder("background").map((c) => `${c.table}.${c.column}`)).toEqual(["library_backgrounds.image_url"]);
    expect(updateOrder("species").map((c) => `${c.table}.${c.column}`)).toEqual(["library_species.image_url"]);
    expect(updateOrder("trap").map((c) => `${c.table}.${c.column}`)).toEqual(["library_traps.image_url"]);
    expect(updateOrder("dungeon_feature").map((c) => `${c.table}.${c.column}`)).toEqual(["library_dungeon_features.image_url"]);
    expect(updateOrder("puzzle").map((c) => `${c.table}.${c.column}`)).toEqual(["library_puzzles.image_url"]);
    expect(updateOrder("dressing").map((c) => `${c.table}.${c.column}`)).toEqual(["library_dressing.image_url"]);
  });
});

describe("putDecision", () => {
  it("uploads to an empty key and skips an object of the same size", () => {
    expect(putDecision(null, 1200)).toBe("upload");
    expect(putDecision(1200, 1200)).toBe("skip");
  });

  it("refuses to replace an object of another size", () => {
    expect(() => putDecision(900, 1200)).toThrow(/refusing to overwrite/);
  });
});
