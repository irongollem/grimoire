import type { Database } from "./database.generated.ts";

// Types for the "Licenses & Attributions" surface (issue #567).
//
// ContentLicenseSource mirrors one row returned by the `get_content_licenses()`
// RPC — one row per content source document actually present in the shared
// tables (monsters, spells, items, species, rules, classes).
//
// What the columns mean beyond their type: `key` is our internal source_document_key, e.g. "tob3", "srd-2014",
// "grimoire-bundled"; `open5e_key` the Open5e v2 document key, equal to `key` for Open5e books and null for our own;
// `license_keys` e.g. ["ogl-10a"] or ["cc-by-40", "ogl-10a"], [] meaning no third-party license; `copyright_notice`
// the verbatim OGL section 15 line / CC-BY credit line for this product; `product_url` the publisher's own page;
// `gamesystem` "5e-2014" | "5e-2024" | null; `entry_count` the six counts above, plus backgrounds and Dungeon Craft
// (no column of their own).
//
// A table-returning function's generated type marks every column non-null, which it cannot know; the four nullable
// columns are restated here as nullable and everything else is the function's own.
type ContentLicenseRow = Database["public"]["Functions"]["get_content_licenses"]["Returns"][number];
/**
 * What the columns mean beyond their type:
 * - `open5e_key`: the Open5e v2 document key; equals `key` for Open5e books, null for our own.
 * - `title`: e.g. "Tome of Beasts 3"
 * - `publisher`: e.g. "Kobold Press"
 * - `license_keys`: e.g. ["ogl-10a"] or ["cc-by-40", "ogl-10a"]; [] means no third-party license.
 * - `product_url`: publisher's own page for the product.
 */
export type ContentLicenseSource = Omit<
  ContentLicenseRow,
  "open5e_key" | "copyright_notice" | "product_url" | "gamesystem"
> & {
  open5e_key: string | null;
  copyright_notice: string | null;
  product_url: string | null;
  gamesystem: string | null;
};

// One row from the `get_audio_licenses()` RPC — the soundboard's shipped
// catalogue, grouped by (license, source).
//
// Audio attribution is shaped differently from the compendium's: the credit is
// per-sound rather than per-document, and each sound already stores a
// ready-to-display credit line. Hence a separate type rather than bending
// ContentLicenseSource around it.
//
// `license` is e.g. "CC-BY 3.0" or "CC0"; `source` e.g. "OpenGameArt"; `requires_credit` is false for CC0, which is
// not the same as no credit being available; `attributions` is null (never []) when the license requires no credit.
type AudioLicenseRow = Database["public"]["Functions"]["get_audio_licenses"]["Returns"][number];
/**
 * What the columns mean beyond their type:
 * - `license`: e.g. "CC-BY 3.0", "CC0"
 * - `source`: e.g. "OpenGameArt", "Wikimedia Commons"
 * - `requires_credit`: false for CC0 — no credit is required, which is not the same as none being available.
 */
export type AudioLicenseGroup = Omit<AudioLicenseRow, "license_url" | "attributions"> & {
  license_url: string | null;
  attributions: string[] | null;
};

// A license the app knows about, with the plain-language summary shown on the
// Licenses tab. See src/data/licenses.ts for the concrete registry.
export interface LicenseDescriptor {
  key: string;                     // "ogl-10a"
  name: string;                    // "Open Game License 1.0a"
  shortName: string;               // "OGL 1.0a"
  url: string;                     // canonical license URL
  summary: string;                 // 1-2 sentences, plain language: what it permits and what it obliges us to show
  reproducesFullText: boolean;     // true only for OGL 1.0a
  requiredNotice: string | null;   // a specific statement the license conditions the grant on publishing verbatim, e.g. ORC License III(a); null when the license has no such fixed-text requirement
}
