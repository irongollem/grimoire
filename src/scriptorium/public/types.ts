import type { JSONContent } from "@tiptap/core";
import type { AiProvenance } from "@/ai/provenance";
import type { PaperId } from "@/scriptorium/papers/papers";
import type { Dressing } from "@/scriptorium/dressing/dressing";
import type { Tables } from "@/types/database.generated";

export type ScriptoriumDocType =
  | "custom"
  | "spell"
  | "monster"
  | "item"
  | "class"
  | "subclass"
  | "race"
  | "background"
  | "adventure"
  | "npc-sheet" // generated NPC character sheet / stat block
  | "location"
  | "quest";

/** A document is a book of chapters, or a one-sheet handout (#1115). */
export type ScriptoriumKind = "book" | "handout";

/** The three book looks: the Grimoire house look and the two D&D editions. */
export type ScriptoriumBookTheme = "grimoire" | "onednd2024" | "phb2014";

/**
 * Who a book drawn from the campaign is for (#1226 story 8). A players' book resolves its linked entries, in the
 * preview and the PDF, from what the whole party may read; the DM's own is the default for every other book.
 */
export type ScriptoriumBookAudience = "dm" | "players";

/** The handout papers. */
export type ScriptoriumPaper = "letter" | "notice" | "journal" | "plain";

export type ScriptoriumTheme = ScriptoriumBookTheme | ScriptoriumPaper;

export type ScriptoriumPageSize = "A4" | "A5" | "Letter";

/**
 * What a right-hand page's running title says: the chapter's title, the book's,
 * or the book's own footer text. Left-hand pages always carry the book's title.
 */
export type ScriptoriumFooterTitle = "chapter" | "book" | "custom";
/** A document's own paper (the shared papers module's ids); null (the column's default) is the look's own. */
export type ScriptoriumPaperTone = PaperId;
/** How the running title is set at the foot of the page. */
export type ScriptoriumFooterStyle = "plain" | "ribbon";

/* ── Page furniture (Phase D, #456) ──────────────────────────────────────────
 * Decorations (watercolours, watermarks, artist credits, free art) live OUTSIDE
 * the Tiptap content stream, in a sibling `page_furniture` column, so they can
 * be anchored to a page or a block and dragged on the rendered book without
 * fighting auto-reflow. See SCRIPTORIUM_PLAN.md §2.2.
 */
export type FurnitureKind = "watercolor" | "watermark" | "artistCredit" | "art";

export type FurnitureAnchor =
  | { type: "page"; chapterId: string; page: number } // 1-based page WITHIN the chapter
  | { type: "block"; blockId: string }; // page that contains this block

/** A page corner a picture can be pinned to, flush against both paper edges. */
export type FurnitureCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export type PageFurnitureItem = {
  id: string;
  kind: FurnitureKind;
  anchor: FurnitureAnchor;
  /** Position as a percentage of the page box (so it survives page-size changes). */
  x: number; // left, % of page width
  y: number; // top, % of page height
  width: number; // % of page width
  /**
   * Art and watercolour only. When set, `x` is the inset from this corner's
   * vertical paper edge and `y` from its horizontal one (both % of the page,
   * 0/0 = flush against both), so widening the item grows it away from the
   * corner. Absent = free placement from the top-left.
   */
  corner?: FurnitureCorner;
  /** Behind the text (under) or above it (over). */
  z: "under" | "over";
  /** Kind-specific data: variant, color, opacity, text, rotation, src, position… */
  props: Record<string, string | number>;
};

/**
 * A `scriptorium_documents` row. Client never sets `demo_source`: that column exists only for the demo copy's
 * quota exemption and is not part of this type. `page_furniture` is the page-furniture decorations (Phase D, jsonb,
 * defaults to []); `page_dressing` the hand-painted marks every page carries (#1181), null is none, read through
 * `parseDressing`. `ai_provenance` is set when the Scriptorium AI drafted the body (epic #910); `markEdited` on a
 * body save. `audience` is who holds this document as a handout (#970, #1292): nobody unless the document belongs to
 * a campaign, written only through `share_handout`, which also applies what the handout's linked entries reveal;
 * `audience_members` names the characters when it is `members`, empty otherwise. `campaign_id` null is account-wide
 * (#915). `page_furniture` (Phase D page-furniture decorations, jsonb, defaults to []) stays optional until the
 * column and the editor wiring land. `footer_title` picks the running title of the right-hand pages (`footer_text`
 * is the "custom" one); `drawn_for` is who an authored book is drawn for, not who holds it; `drawn_from` is `canon`
 * for a book drawn from the campaign's canon, null for one the DM made (#1279); `paper_tone` is the paper the pages
 * are printed on, for books and handouts, and null is the look's own.
 */
export type ScriptoriumDocument = Omit<
  Tables<"scriptorium_documents">,
  | "kind"
  | "doc_type"
  | "theme"
  | "page_size"
  | "footer_title"
  | "paper_tone"
  | "footer_style"
  | "drawn_for"
  | "drawn_from"
  | "page_furniture"
  | "page_dressing"
  | "ai_provenance"
  | "demo_source"
> & {
  kind: ScriptoriumKind;
  doc_type: ScriptoriumDocType;
  theme: ScriptoriumTheme;
  page_size: ScriptoriumPageSize;
  footer_title: ScriptoriumFooterTitle;
  paper_tone: ScriptoriumPaperTone | null;
  footer_style: ScriptoriumFooterStyle;
  drawn_for: ScriptoriumBookAudience;
  drawn_from: "canon" | null;
  page_furniture?: PageFurnitureItem[];
  page_dressing?: Dressing | null;
  ai_provenance?: AiProvenance | null;
};

/** What the read-only renderers need of a book; its chapters travel beside it.
 *  A player's handout carries exactly these columns (#970): the DM's tags, AI
 *  provenance and owner id are filing, not part of the handout. */
export type ReadableBook = Pick<
  ScriptoriumDocument,
  "id" | "title" | "kind" | "doc_type" | "campaign_id" | "theme" | "paper_tone" | "page_dressing" | "updated_at"
>;

/** One chapter of a book: a Tiptap document of its own (#1115). */
export interface ScriptoriumChapter {
  id: string;
  document_id: string;
  position: number;
  /** The text of the first top-level heading; written by the client on save. */
  title: string;
  content: JSONContent;
  word_count: number;
  created_at: string;
  updated_at: string;
}

/** A chapter without its body, for the chapter list. */
export type ScriptoriumChapterSummary = Omit<ScriptoriumChapter, "content">;

/** A DM's margin note on a chapter, or on one block of it. */
export interface ScriptoriumNote {
  id: string;
  user_id: string;
  document_id: string;
  chapter_id: string;
  block_id: string | null;
  body: string;
  done: boolean;
  created_at: string;
  updated_at: string;
}

/** What `get_player_handout` returns: the book's head, its chapter list and one
 *  chapter with DM-only blocks and Deep halves already stripped server-side. */
export interface PlayerHandout extends ReadableBook {
  chapters: { id: string; position: number; title: string }[];
  /** `art` is the pictures placed on the page, each tied to a block the player can see (#1175). */
  chapter: { id: string; title: string; content: JSONContent; art: { blockId: string; src: string }[] } | null;
}

/** What the document list renders. Deliberately excludes `content` — the full
 *  Tiptap JSON body — so browsing the list does not ship every document's text.
 *  The editor fetches the whole row separately by id. */
export type ScriptoriumDocumentSummary = Pick<
  ScriptoriumDocument,
  | "id"
  | "title"
  | "doc_type"
  | "campaign_id"
  | "kind"
  | "theme"
  | "tags"
  | "is_published"
  | "audience"
  | "audience_members"
  | "word_count"
  | "created_at"
  | "updated_at"
  | "drawn_for"
  | "drawn_from"
> & {
  /** PostgREST's embedded `scriptorium_chapters(count)`: always one row. */
  scriptorium_chapters: { count: number }[];
};

/** `paper_tone` and `footer_style` are left to the columns' defaults (the look's own paper, a plain footer) on insert. */
export type ScriptoriumDocInsert = Omit<
  ScriptoriumDocument,
  | "id"
  | "user_id"
  | "created_at"
  | "updated_at"
  | "audience"
  | "audience_members"
  | "word_count"
  | "paper_tone"
  | "footer_style"
  | "drawn_for"
  | "drawn_from"
> &
  Partial<Pick<ScriptoriumDocument, "paper_tone" | "footer_style" | "drawn_for" | "drawn_from">>;
export type ScriptoriumDocUpdate = Partial<ScriptoriumDocInsert>;

/** One linked entry the handout would reveal, as `share_handout` reports it. */
export type HandoutRevealed =
  | { type: "npc"; id: string; name: string; fields: string[]; seen_as: string | null }
  | { type: "location"; id: string; name: string; description: boolean }
  | { type: "quest"; id: string; name: string; starts: boolean }
  | { type: "monster"; id: string; name: string; stats: boolean }
  | { type: "deity" | "faction"; id: string; name: string };

export type HandoutWithheldReason = "not_revealed" | "found_only" | "outside_campaign";

/** A linked entry the handout leaves hidden, and why. */
export interface HandoutWithheld {
  type: string;
  id: string;
  name?: string;
  reason: HandoutWithheldReason;
}

/** The `share_handout` result; with `p_dry_run` it is the confirmation summary. */
export interface HandoutShareResult {
  /** Only what would change; entries already revealed to everyone are absent. */
  revealed: HandoutRevealed[];
  /** In document order. */
  withheld: HandoutWithheld[];
  /** Party member ids newly given the handout. */
  added: string[];
  removed: string[];
}
