import type { Tables } from "./database.generated.ts";
import type { NpcInsert } from "./npc.types.ts";
import type { ItemInsert } from "./item.types.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import type { Coins } from "../lib/currency/currency.ts";

// ── Reward + status vocabularies ──────────────────────────────────────────────
// Mirrors the CHECK constraints in migration 20260710000001.

export const DOWNTIME_REWARD_TYPES = [
  "npc",
  "item",
  "spell",
  "quest",
  "note",
  "faction",
] as const;
export type DowntimeRewardType = (typeof DOWNTIME_REWARD_TYPES)[number];

export const DOWNTIME_DRAW_STATUSES = ["pending", "resolved", "cancelled"] as const;
export type DowntimeDrawStatus = (typeof DOWNTIME_DRAW_STATUSES)[number];

export const DOWNTIME_DRAW_STATUS_LABELS: Record<DowntimeDrawStatus, string> = {
  pending: "Awaiting the DM",
  resolved: "Resolved",
  cancelled: "Cancelled",
};

// ── Proposed effects ──────────────────────────────────────────────────────────
// An outcome *proposes*; the DM disposes. Nothing here mutates a character until
// the DM ticks it on the resolution board. `gold` is the only kind Phase 1
// applies programmatically — the rest are a checklist the DM enacts at the table.

type DowntimeEffectShared = {
  applied: boolean;
  /** Why this effect exists, in the DM's voice. Absent when self-evident. */
  note: string | null;
};

export type DowntimeEffect =
  | (DowntimeEffectShared & {
      kind: "gold";
      /** Coins the character receives, in the campaign's denominations (#934). */
      gain: Coins;
      /** Coins the character pays; the server makes change and refuses an unaffordable price. */
      spend: Coins;
    })
  | (DowntimeEffectShared & { kind: "item"; item_id: string; qty: number })
  | (DowntimeEffectShared & { kind: "hp"; delta: number })
  | (DowntimeEffectShared & { kind: "condition"; condition: string });

// ── The archetype catalog ─────────────────────────────────────────────────────
// Lives in code (src/data/downtimeActivities.ts), never the DB: a new archetype
// is data, not a migration. Shaped card-ready so a future Cardforge `CardSubject`
// adapter reads it directly rather than forcing a refactor.

export type DowntimeRisk = 1 | 2 | 3;

export interface DowntimeActivity {
  key: string;
  title: string;
  /** One-line flavour printed on the card face. */
  hook: string;
  risk: DowntimeRisk;
  rewardType: DowntimeRewardType;
  /** Hex accent for the procedural card face. */
  accent: string;
  /** Single glyph for the procedural card face. */
  glyph: string;
  /**
   * The artwork's name under `downtime-images/srd/`, once we have it; null means render the procedural face. A name,
   * not a URL, so the deck stays plain data the narrator's edge function can read (#1222): `art()` makes the URL.
   */
  art: string | null;
}

// ── Seed content ──────────────────────────────────────────────────────────────
// System templates cloned into a campaign as ordinary, private, editable rows.
// Nothing canonical is stored, so the `srd/` storage rules do not apply here.
//
// A seed's reward is polymorphic (Phase 2): Carouse mints an NPC, Craft an item,
// Research a note. The `reward.kind` is a subset of `DowntimeRewardType` — every
// kind here has a real create path in `downtimeSeedReward.ts`. Prepped card backs
// can still point at *any* reward type; only the on-the-fly seed side is bounded
// to the kinds we can mint from a template.

/**
 * The NPC-shaped fields a seed contributes; the rest get campaign defaults.
 *
 * `portrait` names a **canonical** picture under `downtime-images/srd/`, the same
 * image for every campaign that draws this seed. It is null until the artwork
 * ships; the card falls back to its procedural face, so no milestone waits on it.
 */
export type DowntimeSeedNpc = Pick<
  NpcInsert,
  | "name"
  | "race"
  | "alignment"
  | "occupation"
  | "appearance"
  | "personality"
  | "backstory"
  | "relationship"
  | "tags"
> & {
  /** The portrait's name under `downtime-images/srd/` (`art()` makes its URL); null until the artwork ships. */
  portrait: string | null;
};

/** The item-shaped fields a seed contributes; the builder fills sane defaults. */
export type DowntimeSeedItem = Pick<
  ItemInsert,
  | "name"
  | "item_type"
  | "subtype"
  | "rarity"
  | "description"
  | "weight"
  | "cost"
  | "requires_attunement"
  | "tags"
> & {
  /** The picture's name under `downtime-images/srd/` (`art()` makes its URL); null until the artwork ships. */
  image: string | null;
};

/**
 * The note-shaped fields a seed contributes. `body` is authored as Markdown and
 * converted to the Tiptap JSON `notes.content` expects at clone time — a seed
 * never hand-writes Tiptap.
 */
export interface DowntimeSeedNote {
  title: string;
  body: string;
  tags: string[];
}

export type DowntimeSeedReward =
  | { kind: "npc"; npc: DowntimeSeedNpc }
  | { kind: "item"; item: DowntimeSeedItem }
  | { kind: "note"; note: DowntimeSeedNote };

export interface DowntimeSeed {
  id: string;
  activityKey: string;
  /** Relative weight for the random pick. Must be > 0. */
  weight: number;
  /** Vignette title, e.g. "A friend in low places". */
  title: string;
  vignette: string;
  proposedEffects: DowntimeEffect[];
  /** What a resolved draw mints and links to this outcome. */
  reward: DowntimeSeedReward;
  /**
   * Art for the *outcome card itself*, distinct from the reward entity's art.
   *
   * This exists for **note** seeds: `notes` has no image column, so a minted note
   * can never carry a picture — but the card the DM draws at the table still can.
   * The image lives only here, on the seed.
   *
   * Null for npc/item seeds, which fall back to the reward's own art
   * (`portrait` / `image`) — the contact's face *is* the card. A name under `downtime-images/srd/`; `art()`
   * makes its URL.
   */
  art: string | null;
}

// ── DB rows ───────────────────────────────────────────────────────────────────

export type DowntimeGrant = Tables<"downtime_grants">;

export type DowntimeDraw = Omit<Tables<"downtime_draws">, "status"> & { status: DowntimeDrawStatus };

export type DowntimeDeckBack = Omit<Tables<"downtime_deck_backs">, "reward_type"> & {
  reward_type: DowntimeRewardType;
};

/**
 * `reward_type` and `reward_id` are null together — an outcome may create nothing.
 */
export type DowntimeOutcome = Omit<
  Tables<"downtime_outcomes">,
  "reward_type" | "proposed_effects" | "ai_provenance"
> & {
  reward_type: DowntimeRewardType | null;
  proposed_effects: DowntimeEffect[];
  ai_provenance?: AiProvenance | null;
};

export type DowntimeGrantInsert = Pick<
  DowntimeGrant,
  "party_member_id" | "amount" | "reason"
>;

export type DowntimeDeckBackInsert = Pick<
  DowntimeDeckBack,
  "activity_key" | "reward_type" | "reward_id" | "is_recurring" | "position"
>;

// ── Draw resolution ───────────────────────────────────────────────────────────

/** What the deck yielded. `null` upstream means the deck had nothing to give. */
export type DrawResult =
  | { source: "prepped"; back: DowntimeDeckBack }
  | { source: "seed"; seed: DowntimeSeed };
