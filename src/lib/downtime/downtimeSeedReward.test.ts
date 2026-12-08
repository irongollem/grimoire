import { describe, it, expect } from "vitest";
import { noteInsertFromSeed, npcInsertFromSeed } from "@/lib/downtime/downtimeSeedReward";
import { itemInsertFromSeed } from "@/lib/downtime/seedItemInsert";
import { DOWNTIME_ACTIVITIES } from "@/data/downtimeActivities";
import { art } from "@/data/downtimeArt";
import { DOWNTIME_SEEDS, seedsForActivity } from "@/data/downtimeSeeds";
import type {
  DowntimeSeedItem,
  DowntimeSeedNote,
  DowntimeSeedNpc,
} from "@/types/downtime.types";

const npc: DowntimeSeedNpc = {
  name: "Sela",
  race: "Half-elf",
  alignment: "Neutral",
  occupation: "Fence",
  appearance: "Wiry",
  personality: "Speaks in prices",
  backstory: "Moves stolen goods",
  relationship: "indifferent",
  tags: ["underworld"],
  portrait: null,
};

const item: DowntimeSeedItem = {
  name: "Well-Forged Blade",
  item_type: "weapon",
  subtype: "longsword",
  rarity: "common",
  requires_attunement: false,
  weight: 3,
  cost: "15 gp",
  description: "Honest steel.",
  tags: ["crafted"],
  image: null,
};

const note: DowntimeSeedNote = {
  title: "A thread worth pulling",
  body: "Some **lore** you turned up.",
  tags: ["research"],
};

describe("npcInsertFromSeed", () => {
  it("carries each of the seed's character fields to its own column", () => {
    const withArt = { ...npc, portrait: "sela", relationship: "hostile" as const };
    expect(npcInsertFromSeed(withArt)).toMatchObject({
      name: "Sela",
      race: "Half-elf",
      alignment: "Neutral",
      occupation: "Fence",
      appearance: "Wiry",
      personality: "Speaks in prices",
      backstory: "Moves stolen goods",
      relationship: "hostile",
      portrait_url: art("sela"),
      tags: ["underworld"],
    });
  });

  // Bug caught: a seed with no portrait yet minted with a URL ending in "null.webp", a broken picture on the card.
  it("gives a contact whose portrait has not shipped no portrait at all", () => {
    expect(npcInsertFromSeed(npc).portrait_url).toBeNull();
  });

  it("mints a living contact hidden from players until the DM shares it", () => {
    expect(npcInsertFromSeed(npc)).toMatchObject({ status: "alive", is_revealed: true, audience: "nobody", audience_members: [], player_visible_fields: [], stat_block: null });
  });

  it("reads where a seed item is worn once, from its words (a seed Cloak minted with no slot never reached the doll)", () => {
    expect(itemInsertFromSeed({ ...item, name: "Traveller's Cloak", item_type: "gear", subtype: null, tags: [] }, art).worn_slot).toBe("shoulders");
    expect(itemInsertFromSeed(item, art).worn_slot).toBeNull();
  });

  it("copies tags rather than aliasing the seed array", () => {
    const out = npcInsertFromSeed(npc);
    expect(out.tags).not.toBe(npc.tags);
  });

  it("gives a seed with no tags an empty list, not undefined", () => {
    // Bug: `npc.tags?.slice()` handed a tagless seed `undefined`, so the insert left the column to its default
    // instead of stating the empty list the builder always sent.
    const { tags: _omitted, ...tagless } = npc;
    expect(npcInsertFromSeed(tagless).tags).toEqual([]);
  });
});

describe("itemInsertFromSeed", () => {
  it("carries each of the seed's item fields to its own column", () => {
    expect(itemInsertFromSeed({ ...item, requires_attunement: true, image: "blade" }, art)).toMatchObject({
      name: "Well-Forged Blade",
      item_type: "weapon",
      subtype: "longsword",
      rarity: "common",
      requires_attunement: true,
      weight: 3,
      cost: "15 gp",
      description: "Honest steel.",
      image_url: art("blade"),
      tags: ["crafted"],
    });
  });

  // Bug caught: a seed item with no picture yet minted with a URL ending in "null.webp".
  it("gives an item whose picture has not shipped no picture at all", () => {
    expect(itemInsertFromSeed(item, art).image_url).toBeNull();
  });

  it("defaults everything the seed does not supply to mundane", () => {
    expect(itemInsertFromSeed(item, art)).toMatchObject({
      damage_rolls: null,
      armor: null,
      mechanics: {},
      properties: [],
      charges: null,
      source: null,
      is_arcane_focus: false,
      curse_description: null,
    });
  });

  it("copies tags rather than aliasing the seed array", () => {
    expect(itemInsertFromSeed(item, art).tags).not.toBe(item.tags);
  });
});

describe("noteInsertFromSeed", () => {
  it("carries title and tags, and no category (notes have none)", () => {
    const out = noteInsertFromSeed(note);
    expect(out.title).toBe("A thread worth pulling");
    expect(out).not.toHaveProperty("category");
    expect(out.tags).toEqual(["research"]);
  });

  it("converts the Markdown body, not the title, to a Tiptap JSON document string", () => {
    const content = noteInsertFromSeed(note).content;
    expect(typeof content).toBe("string");
    const doc = JSON.parse(content!);
    expect(doc.type).toBe("doc");
    expect(content).toContain("lore");
    expect(content).not.toContain("A thread worth pulling");
  });

  it("mints an unpinned note hidden from players by default", () => {
    expect(noteInsertFromSeed(note)).toMatchObject({ audience: "nobody", audience_members: [], is_pinned: false });
  });
});

// ── Data invariants: the deck's catalog + seeds must stay internally consistent ──

describe("downtime deck data", () => {
  it("every seed has a positive weight", () => {
    for (const seed of DOWNTIME_SEEDS) {
      expect(seed.weight, seed.id).toBeGreaterThan(0);
    }
  });

  it("every seed's activityKey names a real archetype", () => {
    const keys = new Set(DOWNTIME_ACTIVITIES.map((a) => a.key));
    for (const seed of DOWNTIME_SEEDS) {
      expect(keys.has(seed.activityKey), seed.id).toBe(true);
    }
  });

  it("every archetype has at least one seed to fall back on", () => {
    for (const activity of DOWNTIME_ACTIVITIES) {
      expect(seedsForActivity(activity.key).length, activity.key).toBeGreaterThan(0);
    }
  });

  it("each seed's reward kind matches its archetype's advertised rewardType", () => {
    const rewardTypeByKey = new Map(DOWNTIME_ACTIVITIES.map((a) => [a.key, a.rewardType]));
    for (const seed of DOWNTIME_SEEDS) {
      expect(seed.reward.kind, seed.id).toBe(rewardTypeByKey.get(seed.activityKey));
    }
  });

  it("only ever builds reward kinds that have a builder (npc/item/note)", () => {
    const buildable = new Set(["npc", "item", "note"]);
    for (const seed of DOWNTIME_SEEDS) {
      expect(buildable.has(seed.reward.kind), seed.id).toBe(true);
    }
  });

  it("has no duplicate seed ids", () => {
    const ids = DOWNTIME_SEEDS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
