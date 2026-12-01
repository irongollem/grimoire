import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { isCdnBucket } from "../supabase/functions/_shared/cdn-buckets.ts";
import type { AiProvenance } from "../supabase/functions/_shared/provenance/types.ts";
import { imageProvenanceStem } from "../supabase/functions/_shared/provenance/key.ts";
import {
  ITEM_RARITY_LABELS,
  ITEM_TYPE_LABELS,
  assertMayWrite,
  assertMaySpend,
  backgroundContext,
  buildVariants,
  checkDressingSize,
  kindHasFocalPoint,
  emptyManifest,
  encodeFinal,
  entrySlug,
  escapeLikePattern,
  itemContext,
  monsterContext,
  selectMonsterRowsToUpdate,
  newOriginalPath,
  parseCli,
  readManifest,
  readWebpProvenance,
  retryAfterMs,
  selectEntries,
  selectForPublish,
  focalTarget,
  itemNames,
  parseFocalAnswer,
  itemScene,
  itemSetting,
  itemStaging,
  ITEM_SCENES,
  selectItemRowsToUpdate,
  selectSpellRowsToUpdate,
  sniffIsWebp,
  spellContext,
  updateEntry,
  upsertEntry,
  variantPath,
  variantSize,
  writeManifest,
  BUCKET_FOR_KIND,
  type ManifestEntry,
} from "./generate-library-art.ts";

const prov: AiProvenance = {
  generatorType: "spell",
  provider: "openai",
  model: "gpt-image-2.6-flare",
  generatedAt: "2026-10-02T10:00:00.000Z",
  edited: false,
};

function entry(slug: string, status: ManifestEntry["status"] = "candidate"): ManifestEntry {
  return {
    slug, kind: "spell", id: "srd_fireball", name: "Fireball", alsoNames: [], alsoIds: [], context: "c", subject: "s", subjectSource: "model", imagePrompt: "p",
    provider: "openai", model: "m", textModel: "t", quality: "high", size: "1024x1536",
    generatedAt: prov.generatedAt, providerFile: `${slug}.provider.webp`, finalFile: `${slug}.webp`,
    providerBytes: 10, finalBytes: 5, imageUsage: null, status, publish: null,
  };
}

describe("context builders", () => {
  it("builds a spell context like SpellDetail's aiContext", () => {
    expect(spellContext({ name: "Fireball", level: 3, school: "evocation", description: "A bright streak flashes." })).toBe(
      "Fireball. level 3 evocation spell. A bright streak flashes.",
    );
    expect(spellContext({ name: "Light", level: 0, school: "evocation", description: "" })).toBe("Light. cantrip evocation spell");
  });

  it("flattens a Tiptap description", () => {
    const doc = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }, { type: "text", text: "two" }] }] });
    expect(spellContext({ name: "X", level: 1, school: "illusion", description: doc })).toBe("X. level 1 illusion spell. One two");
  });

  it("builds an item context like ItemDetail's aiContext, with labels", () => {
    expect(itemContext({ name: "Bag of Holding", item_type: "wondrous_item", rarity: "uncommon", description: "Roomy." })).toBe(
      "Bag of Holding. Wondrous Item. Uncommon. Roomy.",
    );
    expect(ITEM_TYPE_LABELS.gear).toBe("Adventuring Gear");
    expect(ITEM_RARITY_LABELS.very_rare).toBe("Very Rare");
  });

  it("builds a monster context like MonsterDetail's aiContext", () => {
    expect(monsterContext({ name: "Sprite", size: "tiny", monster_type: "fey", alignment: "neutral good", habitat: null, description: null })).toBe(
      "Sprite. tiny fey. neutral good",
    );
    expect(monsterContext({ name: "Owlbear", size: "large", monster_type: "monstrosity", alignment: "unaligned", habitat: "forest", description: null })).toBe(
      "Owlbear. large monstrosity. unaligned. forest",
    );
  });

  it("gives the subject writer the monster's description as plain text", () => {
    const description = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "A squat, tentacle-tongued demon." }] }] });
    expect(monsterContext({ name: "Unska", size: "medium", monster_type: "fiend", alignment: null, habitat: null, description })).toBe(
      "Unska. medium fiend. A squat, tentacle-tongued demon.",
    );
  });

  it("clamps to 2000 characters", () => {
    expect(spellContext({ name: "X", level: 1, school: "illusion", description: "a".repeat(5000) })).toHaveLength(2000);
  });
});

describe("backgroundContext", () => {
  it("carries the name, feature, skills and description as plain text", () => {
    const context = backgroundContext({
      name: "Archaeologist",
      description: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "You dig for lost ages." }] }] }),
      feature_name: "Historical Knowledge",
      feature_description: "You can read old stone.",
      skill_proficiencies: ["History", "Survival"],
    });
    expect(context).toContain("Archaeologist");
    expect(context).toContain("Feature: Historical Knowledge");
    expect(context).toContain("You can read old stone.");
    expect(context).toContain("Skills: History, Survival");
    expect(context).toContain("You dig for lost ages.");
    expect(context).not.toContain('"type"');
  });

  it("leaves out what the row lacks and clamps to 2000 characters", () => {
    expect(backgroundContext({ name: "Hermit", description: null, feature_name: null, feature_description: null, skill_proficiencies: null })).toBe("Hermit");
    expect(backgroundContext({ name: "X", description: "a".repeat(5000), feature_name: null, feature_description: null, skill_proficiencies: [] })).toHaveLength(2000);
  });
});

describe("item staging", () => {
  it("stands long things upright, armor on a stand, and lays the rest down", () => {
    expect(itemStaging({ name: "Staff of Frost", item_type: "staff" })).toBe("upright");
    expect(itemStaging({ name: "Rod of Lordly Might", item_type: "rod" })).toBe("upright");
    expect(itemStaging({ name: "Pike", item_type: "weapon" })).toBe("upright");
    expect(itemStaging({ name: "Holy Avenger", item_type: "weapon" })).toBe("upright");
    expect(itemStaging({ name: "Longsword (+1)", item_type: "weapon" })).toBe("upright");
    expect(itemStaging({ name: "Dagger of Venom", item_type: "weapon" })).toBe("flat");
    expect(itemStaging({ name: "Ammunition of Fiend Slaying", item_type: "weapon" })).toBe("flat");
    expect(itemStaging({ name: "Plate Armor", item_type: "armor" })).toBe("stand");
    expect(itemStaging({ name: "Animated Shield", item_type: "armor" })).toBe("flat");
    expect(itemStaging({ name: "Wand of Fear", item_type: "wand" })).toBe("short");
    expect(itemStaging({ name: "Sack", item_type: "gear" })).toBe("flat");
    expect(itemStaging({ name: "Pole (10-foot)", item_type: "gear" })).toBe("upright");
  });

  it("picks a scene that fits the staging, the same one every run", () => {
    const upright = itemScene({ name: "Staff of Frost", item_type: "staff" });
    expect(["rack", "lodgeWall", "pillar", "pine"]).toContain(upright);
    expect(itemScene({ name: "Staff of Frost", item_type: "staff" })).toBe(upright);
    expect(["armorStand", "lodgeStand"]).toContain(itemScene({ name: "Plate Armor", item_type: "armor" }));
    expect(["alchemist", "hall", "trader"]).toContain(itemScene({ name: "Potion of Heroism", item_type: "potion" }));
  });

  it("varies the scene across a type rather than using one backdrop", () => {
    const potions = ["Healing", "Heroism", "Flying", "Speed", "Growth", "Climbing", "Resistance", "Diminution"];
    const scenes = new Set(potions.map((p) => itemScene({ name: `Potion of ${p}`, item_type: "potion" })));
    expect(scenes.size).toBeGreaterThan(1);
  });

  it("builds a setting from the scene, a wand's size, and the shared thread", () => {
    const wand = itemSetting({ name: "Wand of Fear", item_type: "wand" });
    expect(wand).toContain(ITEM_SCENES[itemScene({ name: "Wand of Fear", item_type: "wand" })]);
    expect(wand).toContain("about the length of a forearm");
    expect(wand).toContain("no plain or studio background");
    expect(itemSetting({ name: "Sack", item_type: "gear" })).not.toContain("forearm");
  });
});

describe("slugs and paths", () => {
  it("derives slugs", () => {
    expect(entrySlug({ kind: "spell", id: "srd_2024_fireball" })).toBe("spell-srd_2024_fireball");
    expect(entrySlug({ kind: "monster", id: "srd_srd_sprite" })).toBe("monster-srd_srd_sprite");
    expect(entrySlug({ kind: "background", id: "srd_2024_scoundrel" })).toBe("background-srd_2024_scoundrel");
    expect(entrySlug({ kind: "item", name: "Ale, mug" })).toBe("item-ale-mug");
    expect(entrySlug({ kind: "item", name: "Bag of Holding" })).toBe("item-bag-of-holding");
    expect(() => entrySlug({ kind: "item", name: "!!!" })).toThrow();
  });

  it("puts originals under the srd/ prefix and variants beside them", () => {
    const path = newOriginalPath("11111111-1111-1111-1111-111111111111");
    expect(path).toBe("srd/11111111-1111-1111-1111-111111111111.webp");
    expect(newOriginalPath("11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222")).toBe("22222222-2222-2222-2222-222222222222/11111111-1111-1111-1111-111111111111.webp");
    expect(variantPath(path, 400)).toBe("srd/11111111-1111-1111-1111-111111111111_w400.webp");
    expect(imageProvenanceStem(variantPath(path, 400))).toBe(imageProvenanceStem(path));
  });

  it("serves both buckets through the CDN", () => {
    expect(isCdnBucket(BUCKET_FOR_KIND.spell)).toBe(true);
    expect(isCdnBucket(BUCKET_FOR_KIND.item)).toBe(true);
    expect(BUCKET_FOR_KIND.monster).toBe("monster-images");
    expect(isCdnBucket(BUCKET_FOR_KIND.monster)).toBe(true);
    expect(BUCKET_FOR_KIND.class).toBe("class-images");
    expect(isCdnBucket(BUCKET_FOR_KIND.class)).toBe(true);
    expect(BUCKET_FOR_KIND.subclass).toBe("class-images");
    expect(BUCKET_FOR_KIND.hero).toBe("npc-portraits");
    expect([BUCKET_FOR_KIND.trap, BUCKET_FOR_KIND.dungeon_feature, BUCKET_FOR_KIND.puzzle]).toEqual(["trap-images", "dungeon-feature-images", "puzzle-images"]);
    for (const k of ["trap", "dungeon_feature", "puzzle"] as const) expect(isCdnBucket(BUCKET_FOR_KIND[k])).toBe(true);
    expect(BUCKET_FOR_KIND.dressing).toBe("dressing-images");
    // Becomes true once dressing-images joins the CDN bucket registry (src/lib/storage/buckets.ts, parallel change).
    expect(isCdnBucket(BUCKET_FOR_KIND.dressing)).toBe(true);
  });

  it("makes no focal guess for dressing, and does for every other kind", () => {
    expect(kindHasFocalPoint("dressing")).toBe(false);
    for (const k of ["spell", "item", "monster", "trap", "dungeon_feature", "puzzle", "hero"] as const) expect(kindHasFocalPoint(k)).toBe(true);
  });

  it("checks a dressing picture against its footprint", () => {
    const table = { id: "dressing_long_table", name: "Long table", footprint_w: 2, footprint_h: 1 };
    expect(() => checkDressingSize(table, { width: 512, height: 256, hasAlpha: true })).not.toThrow();
    expect(() => checkDressingSize(table, { width: 256, height: 512, hasAlpha: true })).toThrow(/Long table.*expected 512x256.*got 256x512/);
    expect(() => checkDressingSize(table, { width: undefined, height: undefined, hasAlpha: true })).toThrow(/unreadable/);
    expect(() => checkDressingSize(table, { width: 512, height: 256, hasAlpha: false })).toThrow(/no transparency/);
  });

  it("scales dressing variants without upscaling or collapsing a wide or tall prop", () => {
    expect(variantSize({ width: 1024, height: 256 }, 400)).toEqual({ width: 400, height: 100 });
    expect(variantSize({ width: 512, height: 256 }, 600)).toEqual({ width: 512, height: 256 });
    expect(variantSize({ width: 256, height: 1024 }, 200)).toEqual({ width: 200, height: 800 });
    expect(variantSize({ width: 256, height: 256 }, 300)).toEqual({ width: 256, height: 256 });
  });

  it("never upscales a variant", () => {
    expect(variantSize({ width: 1024, height: 1536 }, 400)).toEqual({ width: 400, height: 600 });
    expect(variantSize({ width: 300, height: 450 }, 600)).toEqual({ width: 300, height: 450 });
  });
});

describe("row selection", () => {
  const spells = [
    { id: "srd_fireball", name: "Fireball", image_url: "old.webp" },
    { id: "srd_2024_fireball", name: "Fireball", image_url: null },
    { id: "srd_2014_fireball", name: "FIREBALL", image_url: "own.webp" },
    { id: "srd_vom_fireball", name: "Fireball", image_url: "old.webp" },
    { id: "srd_shield", name: "Shield", image_url: null },
  ];

  // Bug: a namesake that shows the spell's picture (111 of them do) left on the old one when it is made again, or one with a picture of its own losing it.
  it("gives the image to the spell, and to namesakes without a picture or showing the one replaced", () => {
    expect(selectSpellRowsToUpdate({ id: "srd_fireball", name: "Fireball" }, spells)).toEqual(["srd_2024_fireball", "srd_fireball", "srd_vom_fireball"]);
  });

  it("always includes the target, even when it already has a picture", () => {
    expect(selectSpellRowsToUpdate({ id: "srd_shield", name: "Shield" }, [{ id: "srd_shield", name: "Shield", image_url: "x.webp" }])).toEqual(["srd_shield"]);
  });

  it("lands a monster image on that id only, whatever shares its name", () => {
    expect(selectMonsterRowsToUpdate({ id: "srd_srd_sprite", alsoIds: [] })).toEqual(["srd_srd_sprite"]);
  });

  it("lands a shared monster image on each id named with --also", () => {
    expect(selectMonsterRowsToUpdate({ id: "srd_srd_2024_aboleth", alsoIds: ["srd_srd_aboleth", "srd_srd_2024_aboleth"] })).toEqual([
      "srd_srd_2024_aboleth",
      "srd_srd_aboleth",
    ]);
  });

  it("selects every item of that name", () => {
    expect(selectItemRowsToUpdate(["ale, mug"], [{ id: "a", name: "Ale, Mug" }, { id: "b", name: "Ale, mug" }, { id: "c", name: "Ale" }])).toEqual(["a", "b"]);
  });

  it("lands a shared item image on every row of each name it is shared with", () => {
    const items = [{ id: "c", name: "Holy Avenger (Dagger)" }, { id: "a", name: "Holy Avenger" }, { id: "b", name: "holy avenger" }, { id: "d", name: "Defender" }];
    const names = itemNames({ name: "Holy Avenger", alsoNames: ["Holy Avenger (Dagger)"] });
    expect(names).toEqual(["Holy Avenger", "Holy Avenger (Dagger)"]);
    expect(selectItemRowsToUpdate(names, items)).toEqual(["a", "b", "c"]);
  });

  it("escapes like patterns", () => {
    expect(escapeLikePattern("50%_off\\")).toBe("50\\%\\_off\\\\");
  });
});

describe("manifest", () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

  it("upserts, updates and round trips through disk", () => {
    const dir = mkdtempSync(join(tmpdir(), "library-art-"));
    dirs.push(dir);
    expect(readManifest(dir)).toEqual(emptyManifest());
    let m = upsertEntry(emptyManifest(), entry("spell-a"));
    m = upsertEntry(m, entry("spell-b"));
    m = upsertEntry(m, { ...entry("spell-a"), subject: "replaced" });
    expect(m.entries.map((e) => e.slug)).toEqual(["spell-a", "spell-b"]);
    expect(m.entries[0].subject).toBe("replaced");
    m = updateEntry(m, "spell-b", { status: "approved" });
    writeManifest(dir, m);
    expect(readManifest(dir)).toEqual(m);
    expect(() => updateEntry(m, "nope", {})).toThrow(/No manifest entry/);
  });

  it("selects approved entries, or all unpublished with approveAll, narrowed by only", () => {
    const m = { version: 1 as const, entries: [entry("a", "approved"), entry("b", "candidate"), entry("c", "published")] };
    expect(selectForPublish(m, { approveAll: false, only: null }).map((e) => e.slug)).toEqual(["a"]);
    expect(selectForPublish(m, { approveAll: true, only: null }).map((e) => e.slug)).toEqual(["a", "b"]);
    expect(selectForPublish(m, { approveAll: true, only: "b" }).map((e) => e.slug)).toEqual(["b"]);
    expect(() => selectForPublish(m, { approveAll: true, only: "zzz" })).toThrow(/no such manifest entry/);
  });
});

describe("arguments and refusals", () => {
  it("parses generate", () => {
    expect(parseCli(["generate", "--spell", "a", "--spell", "b", "--item", "Ale, mug", "--out", "d"])).toEqual({
      command: "generate", spells: ["a", "b"], monsters: [], backgrounds: [], items: ["Ale, mug"], out: "d", only: null, yesSpend: false, subject: null, also: [], imageModel: null,
    });
  });

  it("accepts --background, alone or with --also ids", () => {
    expect(parseCli(["generate", "--background", "srd_2024_scoundrel", "--background", "x", "--out", "d"])).toMatchObject({ backgrounds: ["srd_2024_scoundrel", "x"] });
    expect(parseCli(["generate", "--background", "srd_2024_scoundrel", "--also", "srd_scoundrel", "--out", "d"])).toMatchObject({
      backgrounds: ["srd_2024_scoundrel"], also: ["srd_scoundrel"],
    });
    expect(() => parseCli(["generate", "--background", "a", "--background", "b", "--also", "c", "--out", "d"])).toThrow(/exactly one/);
    expect(() => parseCli(["generate", "--background", "a", "--spell", "b", "--out", "d", "--subject", "x"])).toThrow(/exactly one/);
    expect(() => parseCli(["publish", "--out", "d", "--background", "a"])).toThrow(/belong to generate/);
  });

  it("renders on another image model with --image-model", () => {
    expect(parseCli(["generate", "--item", "Sack", "--image-model", "gpt-image-2.6-sunburst", "--out", "d"])).toMatchObject({ imageModel: "gpt-image-2.6-sunburst" });
    expect(() => parseCli(["generate", "--item", "Sack", "--image-model", "dall-e-3", "--out", "d"])).toThrow(/gpt-image/);
    expect(() => parseCli(["publish", "--out", "d", "--image-model", "gpt-image-2"])).toThrow(/belongs to generate/);
  });

  it("shares one item's picture with --also names", () => {
    expect(parseCli(["generate", "--item", "Longsword (+1)", "--also", " Longsword (+2) ", "--also", "Longsword (+3)", "--out", "d"])).toMatchObject({
      items: ["Longsword (+1)"], also: ["Longsword (+2)", "Longsword (+3)"],
    });
    expect(() => parseCli(["generate", "--item", "a", "--item", "b", "--also", "c", "--out", "d"])).toThrow(/exactly one --item or --monster/);
    expect(() => parseCli(["generate", "--spell", "a", "--also", "c", "--out", "d"])).toThrow(/exactly one --item or --monster/);
    expect(parseCli(["generate", "--monster", "srd_srd_2024_aboleth", "--also", "srd_srd_aboleth", "--out", "d"])).toMatchObject({
      monsters: ["srd_srd_2024_aboleth"], also: ["srd_srd_aboleth"],
    });
    expect(() => parseCli(["generate", "--item", "a", "--also", " ", "--out", "d"])).toThrow(/must not be empty/);
    expect(() => parseCli(["generate", "--item", "Ale", "--also", "ale", "--out", "d"])).toThrow(/twice/);
    expect(() => parseCli(["publish", "--out", "d", "--also", "x"])).toThrow(/belongs to generate/);
  });

  it("takes a written subject for exactly one entry", () => {
    expect(parseCli(["generate", "--item", "Quarterstaff", "--out", "d", "--subject", "  A staff on a table.  "])).toMatchObject({
      items: ["Quarterstaff"], subject: "A staff on a table.",
    });
    expect(() => parseCli(["generate", "--spell", "a", "--spell", "b", "--out", "d", "--subject", "x"])).toThrow(/exactly one/);
    expect(() => parseCli(["generate", "--spell", "a", "--out", "d", "--subject", "   "])).toThrow(/must not be empty/);
    expect(() => parseCli(["publish", "--out", "d", "--subject", "x"])).toThrow(/belongs to generate/);
  });

  it("parses --monster", () => {
    expect(parseCli(["generate", "--monster", "srd_srd_sprite", "--monster", "x", "--out", "d"])).toMatchObject({
      command: "generate", monsters: ["srd_srd_sprite", "x"], spells: [], items: [],
    });
    expect(parseCli(["generate", "--monster", "a", "--out", "d", "--subject", "A tiny winged archer."])).toMatchObject({ subject: "A tiny winged archer." });
    expect(() => parseCli(["generate", "--monster", "a", "--spell", "b", "--out", "d", "--subject", "x"])).toThrow(/exactly one/);
    expect(() => parseCli(["publish", "--out", "d", "--monster", "a"])).toThrow(/belong to generate/);
  });

  it("parses publish", () => {
    expect(parseCli(["publish", "--out", "d", "--approve-all", "--write", "--library-owner", "11111111-1111-1111-1111-111111111111"])).toMatchObject({
      command: "publish", approveAll: true, write: true, yesProduction: false, libraryOwner: "11111111-1111-1111-1111-111111111111",
    });
  });

  it("rejects bad input", () => {
    expect(() => parseCli(["generate", "--out", "d"])).toThrow(/at least one entry/);
    expect(() => parseCli(["generate", "--spell", "a"])).toThrow(/--out/);
    expect(() => parseCli(["bogus", "--out", "d"])).toThrow(/Usage/);
    expect(() => parseCli(["publish", "--out", "d", "--spell", "a"])).toThrow(/belong to generate/);
    expect(() => parseCli(["generate", "--spell", "a", "--out", "d", "--write"])).toThrow(/belong to publish/);
    expect(() => parseCli(["publish", "--out", "d", "--library-owner", "nope"])).toThrow(/uuid/);
  });

  it("waits as long as a rate-limit message asks, plus a second", () => {
    expect(retryAfterMs("Limit 5, Used 5, Requested 1. Please try again in 12s. Visit https://platform.openai.com")).toBe(13000);
    expect(retryAfterMs("Please try again in 1.5s.")).toBe(2500);
    expect(retryAfterMs("Please try again in 500ms.")).toBe(1500);
    expect(retryAfterMs("Rate limit reached.")).toBe(20000);
  });

  it("refuses to spend without --yes-spend", () => {
    expect(() => assertMaySpend({ yesSpend: false })).toThrow(/--yes-spend/);
    expect(() => assertMaySpend({ yesSpend: true })).not.toThrow();
  });

  it("refuses a hosted write without --yes-production, and allows dry runs and loopback", () => {
    const hosted = "https://abc.supabase.co";
    expect(() => assertMayWrite({ write: true, yesProduction: false }, hosted)).toThrow(/--yes-production/);
    expect(() => assertMayWrite({ write: true, yesProduction: true }, hosted)).not.toThrow();
    expect(() => assertMayWrite({ write: false, yesProduction: false }, hosted)).not.toThrow();
    expect(() => assertMayWrite({ write: true, yesProduction: false }, "http://127.0.0.1:54321")).not.toThrow();
  });

  it("narrows entries with --only", () => {
    const refs = [{ kind: "spell" as const, id: "a" }, { kind: "item" as const, name: "Ale" }];
    expect(selectEntries(refs, "item-ale")).toEqual([refs[1]]);
    expect(selectEntries(refs, null)).toEqual(refs);
    expect(() => selectEntries(refs, "spell-zzz")).toThrow(/none of the requested/);
  });
});

describe("encoding round trip", () => {
  it("makes a marked WebP original and marked variants", async () => {
    const width = 300;
    const height = 450;
    const raw = Buffer.alloc(width * height * 3);
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 7) % 251;
    const providerPng = await sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();

    const final = await encodeFinal(new Uint8Array(providerPng), prov, { width, height, quality: 82 });
    expect(sniffIsWebp(final)).toBe(true);
    expect(readWebpProvenance(final)).toEqual(prov);
    expect(await sharp(final).metadata()).toMatchObject({ format: "webp", width, height });

    const variants = await buildVariants(final, "srd/x.webp", prov);
    expect(variants.map((v) => v.path)).toEqual(["srd/x_w200.webp", "srd/x_w300.webp", "srd/x_w400.webp", "srd/x_w600.webp"]);
    for (const v of variants) {
      expect(sniffIsWebp(v.bytes)).toBe(true);
      expect(readWebpProvenance(v.bytes)).toEqual(prov);
      const meta = await sharp(v.bytes).metadata();
      expect(meta.width).toBe(Math.min(v.width, width));
    }
  });
});

describe("focal point guess", () => {
  it("asks for the face of a creature, the centre of an item and the focus of a spell", () => {
    expect(focalTarget("monster")).toMatch(/head or face/);
    expect(focalTarget("item")).toMatch(/centre of the main object/);
    expect(focalTarget("spell")).toMatch(/caster's face|magical effect/);
    expect(focalTarget("species")).toMatch(/group's faces/);
    expect(focalTarget("class")).toMatch(/group's faces/);
    expect(focalTarget("campaign_item")).toMatch(/centre of the main object/);
    expect(focalTarget("subclass")).toMatch(/figure's face/);
    expect(focalTarget("hero")).toMatch(/figure's face/);
    expect(focalTarget("background")).toMatch(/figure's face/);
  });

  it("reads the model's answer as whole percents and clamps it", () => {
    expect(parseFocalAnswer('{"x": 52.4, "y": 23.6}')).toEqual({ x: 52, y: 24 });
    expect(parseFocalAnswer('{"x": -4, "y": 140}')).toEqual({ x: 0, y: 100 });
    expect(parseFocalAnswer('{"x": "61", "y": "30"}')).toEqual({ x: 61, y: 30 });
  });

  it("refuses an answer without a usable point", () => {
    expect(() => parseFocalAnswer('{"x": "left"}')).toThrow(/numeric/);
    expect(() => parseFocalAnswer("null")).toThrow(/not an object/);
    expect(() => parseFocalAnswer("not json")).toThrow();
  });
});


describe("refusals that keep paid and production steps apart", () => {
  it("refuses a dressing picture with the right width and the wrong height", () => {
    const table = { id: "dressing_long_table", name: "Long table", footprint_w: 2, footprint_h: 1 };
    expect(() => checkDressingSize(table, { width: 512, height: 300, hasAlpha: true })).toThrow(/expected 512x256.*got 512x300/);
  });

  it("keeps publish-only flags out of generate and generate-only flags out of publish", () => {
    expect(() => parseCli(["generate", "--spell", "a", "--out", "d", "--approve-all"])).toThrow(/belong to publish/);
    expect(() => parseCli(["publish", "--out", "d", "--yes-spend"])).toThrow(/--yes-spend belongs to generate/);
  });

  it("will not read or write a manifest that is not version 1", () => {
    const dir = mkdtempSync(join(tmpdir(), "library-art-bad-"));
    try {
      writeFileSync(join(dir, "manifest.json"), JSON.stringify({ version: 2, entries: [] }));
      expect(() => readManifest(dir)).toThrow(/not a version 1 manifest/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
