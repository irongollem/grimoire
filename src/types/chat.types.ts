import type { Coins } from "../lib/currency/currency.ts";
import type { AiProvenance } from "../ai/provenance.ts";
import type { ItemQuality } from "./inventory.types.ts";
import type { RollModeKey, Thrown } from "../lib/dice/diceRules.ts";
import type { Tables, TablesInsert } from "./database.generated.ts";

export type MessageType = "chat" | "roll" | "system" | "item_drop" | "currency_drop" | "vendor_offer" | "player_offer" | "loot_chest" | "dm_roll";

export type RollMetadata = {
  label: string;
  total: number;
  breakdown: { val: number; dropped: boolean }[];
  modifier: number;
  isCrit: boolean;
  isFumble: boolean;
  /** A crit only if the roll hits (a 19 with a wider critical range). */
  critNeedsHit?: true;
  /** What was thrown, so a DM can correct the roll afterwards (#1437 t11). Absent on cards from before. */
  thrown?: Thrown;
  /** The lines that decided the d20's mode, as the roll was made ("Disadvantage: Exhaustion 1"); never rewritten by a correction, whose own line is derived from `correction.applies`. */
  reasons?: string[];
  /** A DM's correction of the roll; the card's own fields hold the corrected score, `was` the first one. `applies` is a roll option key, or "normal" for a straight roll. */
  correction?: {
    applies: RollModeKey;
    by: string;
    at: string;
    was: {
      label: string;
      total: number;
      breakdown: { val: number; dropped: boolean }[];
      isCrit: boolean;
      isFumble: boolean;
      critNeedsHit?: true;
    };
  };
  manual?: boolean;
  /** True for spell/weapon damage rolls — suppresses d20-centric display in chat. */
  isDamage?: boolean;
  /** Set when the roll was made for a character its roller is minding (#1059). */
  for_party_member_id?: string;
};

/**
 * Carried by a line sent for a character someone else owns, while it is handed
 * to the sender for the session (#1059). The owner's "while you were away"
 * summary reads messages by this key.
 */
export type SpeakerMetadata = {
  for_party_member_id: string;
};

/**
 * A line an NPC says (#1270): drawn as that NPC's speech bubble. The portrait's URL is stored so a player sees the face
 * the DM put in the chat without reading an NPC record RLS may hide (`lib/chat/npcSpeech.ts`). `ai` and its
 * provenance are set when the Familiar wrote the line.
 */
export type NpcSpeechMetadata = {
  for_npc_id: string;
  speaker_portrait_url?: string;
  speaker_portrait_focal?: { x: number; y: number };
  ai?: true;
  ai_provenance?: AiProvenance;
};

/** Whom a chat line addresses with an "@" (#1021 row 26; `lib/chat/chatMentions.ts`). Rides beside any other metadata of the line. */
export type MentionsMetadata = {
  mentions: StoredMention[];
};

export type ItemDropClaim = {
  user_id: string;
  name: string;
  party_member_id: string | null;
  qty: number;
  at: string; // ISO timestamp
};

export type LootRollChoice = "need" | "greed" | "pass";

/** One character's pick in a Need or Greed roll. `roll` is null for a pass. */
export type LootRollEntry = {
  party_member_id: string;
  user_id: string;
  name: string;
  choice: LootRollChoice;
  roll: number | null;
  at: string; // ISO timestamp
};

/**
 * The Need or Greed window on a drop. Stamped by a BEFORE INSERT trigger when the
 * campaign rule is on; the client never writes it.
 */
export type LootRoll = {
  seconds: number;
  closes_at: string; // ISO, server-stamped
  entries: LootRollEntry[];
  resolved_at: string | null;
  outcome: "won" | "unclaimed" | null; // null while open
};

/** How the DM chose to hand a drop out while Need or Greed is on. */
export type LootRollMode = "roll" | "free" | "give";

/** What the DM answered for one drop or loot batch while Need or Greed is on. */
export type LootDropChoice =
  | { mode: "roll" }
  | { mode: "free" }
  | { mode: "give"; partyMemberId: string };

export type ItemDropMetadata = {
  /** Set on a drop that left someone's pack: whether they knew what it was. Absent: its rarity decides (`mundane` is known). */
  is_identified?: boolean;
  item_id: string | null;
  /**
   * The shared-library half of the reference (#815/#819). `claim_item_drop`
   * and `grab_item_drop` have read both columns out of this metadata since
   * migration `20260906185016`, but the send path only ever wrote `item_id`,
   * so a library-sourced item dropped to chat arrived with both null and was
   * claimed as unlinked free text — no art, tags, rarity or stats, and no
   * error anywhere. Optional because messages sent before this carry neither
   * key.
   */
  library_item_id?: string | null;
  /** The base of an entry that has bases (a Flame Tongue on a longsword); `claim_item_drop` carries it onto the new row (#1359). */
  base_library_item_id?: string | null;
  item_name: string;
  item_rarity: string | null;
  /** The dropped row's quality (#1102); `claim_item_drop` / `grab_item_drop` carry it onto the new row. Absent = standard. */
  quality?: ItemQuality;
  /** Container flag captured from the sender's item at drop time. Absent on
   *  legacy messages — the claimer falls back to its vault cache. */
  is_container?: boolean;
  quantity: number;
  /** Remaining stock after partial grabs. Absent on legacy messages — treat as quantity. */
  quantity_remaining?: number;
  /** All grabs so far (new stacked drop format). Absent on legacy messages. */
  claims?: ItemDropClaim[];
  image_url?: string | null;
  description?: string | null;
  /** Legacy single-claim fields — set on old messages and when remaining hits 0. */
  claimed_by_user_id: string | null;
  claimed_by_name: string | null;
  claimed_party_member_id: string | null; // null when claimed to stash or NPC inventory
  npc_id?: string | null; // present when claimed into a specific NPC's inventory
  /** Set when the item was dropped for a character its sender is minding (#1059). */
  for_party_member_id?: string;
  /** Absent = not a rolled drop (rule off, a player's drop, or an old message). */
  roll?: LootRoll;
  /** Set by the thrown-weapon path; tells the server never to roll it. */
  thrown?: boolean;
  /** The DM's choice when the drop was made; absent on drops from before 20261117234419. */
  roll_mode?: LootRollMode;
};

/**
 * A coin split the DM made (`split_coins`): every member's share is already in their purse and the drop is
 * stamped claimed, so it is never claimable. A recipient only acknowledges it ("Got it", `ack_coin_split`),
 * which appends their party member id to `acks`. `remainder` is what did not divide evenly.
 */
export type CoinSplit = {
  share: Coins;
  remainder: Coins;
  members: Array<{ party_member_id: string; name: string }>;
  acks: string[];
};

export type CurrencyDropMetadata = {
  label: string | null;
  coins: Coins;
  /** Present only on a split the DM made; see `CoinSplit`. The database strips a client-forged one. */
  split?: CoinSplit;
  claimed_by_user_id: string | null;
  claimed_by_name: string | null;
  claimed_party_member_id: string | null;
  /** Set when the coin was dropped for a character its sender is minding (#1059). */
  for_party_member_id?: string;
};

export type VendorOfferMetadata = {
  description: string;          // what is being sold / flavor text
  item_name: string | null;     // if set, added to buyer's inventory on payment
  item_id: string | null;       // optional vault item link
  /** The shared-library half of the reference, and the base of an entry that has bases (#1359). Absent on offers sent before this. */
  library_item_id?: string | null;
  base_library_item_id?: string | null;
  price: Coins;
  paid_by_user_id: string | null;
  paid_by_name: string | null;
  paid_party_member_id: string | null;
};

export type PlayerOfferMetadata = {
  item_name: string;
  item_id: string | null;
  /** The shared-library half of the reference, and the base of an entry that has bases (#1359). Absent on offers sent before this. */
  library_item_id?: string | null;
  base_library_item_id?: string | null;
  inventory_item_id: string;        // party_inventory row being sold
  quantity: number;
  price: Coins;
  seller_party_member_id: string;   // needed to credit money after sale
  sold_to_user_id: string | null;
  sold_to_name: string | null;
  sold_to_party_member_id: string | null; // null when sold to DM
};

export type FlavorMetadata = {
  skill_label: string;
  for_party_member_id?: string;
};

export type EntityLinkType = 'note' | 'quest' | 'npc' | 'location' | 'calendar_event';

export type EntityLinkMetadata = {
  entity_type: EntityLinkType;
  entity_id: string;
};

// ── Loot chest (issue #121, part B) ──────────────────────────────────────────
//
// Posted by the DM via the "Drop in chat" button on a loot table. Each
// chest carries a flat list of `rolled_atoms` (an entry with qty 2 expands
// to two atoms with the same item_id but distinct atom_id), plus a
// `claims_total` cap rolled from a dice expression at drop time.
//
// Players race to click — the `claim_loot_chest_atom()` Postgres RPC
// (migration 20260414000012) takes a row lock so concurrent clicks
// serialise. Once `claims.length === claims_total` the chest is empty.

export type LootChestAtomType = "item" | "currency";

export type LootChestAtom = {
  /** Stable client uuid — primary key when racing to claim. */
  atom_id: string;
  /** Missing in legacy chests — treat as "item". */
  type?: LootChestAtomType;

  // ── Item fields (type === "item") ──────────────────────────────────────────
  // Art objects are vault items of type "art_object" — no separate atom type.
  item_id?: string | null;
  item_name?: string;
  item_image_url?: string | null;
  item_rarity?: string | null;
  /** Container flag from the source item at roll time. Absent on legacy chests
   *  — the claimer falls back to its vault cache. */
  item_is_container?: boolean;

  // ── Currency fields (type === "currency") ──────────────────────────────────
  currency_label?: string | null;
  coins?: Coins;
};

export type LootChestClaim = {
  atom_id: string;
  claimed_by_user_id: string;
  claimed_by_name: string;
  claimed_at: string;  // ISO timestamp
};

export type LootChestMetadata = {
  /** Snapshot of the source loot table (id may be null if the table was deleted). */
  loot_table_id: string | null;
  loot_table_name: string;
  /** Optional DM-provided chest art (uploaded to asset-images). */
  chest_image_url: string | null;
  /** Total atoms rolled — may differ from claims_total when a chest spawns more
   *  items than it can dispense. */
  rolled_atoms: LootChestAtom[];
  /** Atoms that have been claimed. Length === claims_total → chest empty. */
  claims: LootChestClaim[];
  /** Cap on how many atoms can be claimed from this chest. Rolled at drop time
   *  from the DM's dice expression (default 1). */
  claims_total: number;
};

export type MessageMetadata =
  | RollMetadata
  | ItemDropMetadata
  | CurrencyDropMetadata
  | VendorOfferMetadata
  | PlayerOfferMetadata
  | FlavorMetadata
  | SpeakerMetadata
  | NpcSpeechMetadata
  | MentionsMetadata
  | LootChestMetadata
  | EntityLinkMetadata;

/**
 * A `campaign_messages` row. `recipient_user_id` is null for the group, non-null for a private whisper.
 * `server_rolled` is true for a roll the server made (#1204): only a service-role insert can set it, so it tells a
 * roll Grimoire threw from one a member typed or rolled on a device.
 *
 * What the columns mean beyond their type:
 * - `recipient_user_id`: null = group, non-null = private whisper.
 */
export type CampaignMessage = Omit<Tables<"campaign_messages">, "type" | "metadata" | "created_at"> & {
  /** The column is nullable but defaults to `now()` and nothing writes null, so a message always has its time. */
  created_at: string;
  type: MessageType;
  metadata: MessageMetadata | null;
};

export type CampaignMessageInsert = Pick<
  TablesInsert<"campaign_messages">,
  "campaign_id" | "user_id" | "recipient_user_id" | "sender_name" | "message"
> & Pick<CampaignMessage, "type" | "metadata">;

/** A mention as it is stored on the message. */
export type StoredMention = {
  kind: "member" | "dm" | "party";
  party_member_id: string | null;
  name: string;
};
