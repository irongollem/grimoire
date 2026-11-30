import type { Tables } from "./database.generated.ts";

export const MINI_FORMATS = ["print", "vtt"] as const;
export type MiniFormat = (typeof MINI_FORMATS)[number];

export const MINI_FORMAT_LABELS: Record<MiniFormat, string> = {
  print: "Print",
  vtt:   "VTT",
};

export const MINI_STATUSES = [
  "stylizing",
  "image_ready",
  "sculpting",
  "downloading",
  "ready",
  "failed",
] as const;
export type MiniStatus = (typeof MINI_STATUSES)[number];

export const MINI_STATUS_LABELS: Record<MiniStatus, string> = {
  stylizing:   "Stylizing",
  image_ready: "Image Ready",
  sculpting:   "Sculpting",
  downloading: "Downloading",
  ready:       "Ready",
  failed:      "Failed",
};

export type MiniSourceTable = "npcs" | "monsters" | "party_members";

// Optional formats fetched alongside glb/stl (which get their own columns).
export type MiniExtraPaths = {
  usdz?: string;
  "3mf"?: string;
  obj?: string;
  // Uncomposed figure-only copies, kept alongside the composed model.* files
  // so forge-mini's `set_base` action can recompose onto a different base/
  // scale without re-running Meshy (Phase 4.5, #542).
  raw_glb?: string;
  raw_stl?: string;
};

/**
 * A mini, as `minis` holds it, without the poller's own bookkeeping
 * (`download_started_at`, `sculpt_started_at`, `poll_lease_*`,
 * `poll_last_error`). Column notes:
 *
 * - `label`: snapshot of the source entity's name at forge time (gallery
 *   display).
 * - `stylize_job_id`: durable link to the in-flight style render, if any.
 * - `base_id`: which curated base (`mini-bases.ts` registry) the model is
 *   composited onto, with its real-world tabletop scale `scale_mm` (Phase 4.5,
 *   #542). Null means not yet composed (or composition fell back to
 *   raw-as-model on failure).
 * - `polled_at`: last time poll-meshy-jobs claimed this mini. Written only by
 *   the poller; `private.sweep_stranded_minis()` reads its staleness as "no
 *   poller is running" (#771) and never writes it. Null until first claimed.
 */
export type Mini = Omit<
  Tables<"minis">,
  | "source_table"
  | "format"
  | "status"
  | "extra_paths"
  | "reservation_ids"
  | "download_started_at"
  | "sculpt_started_at"
  | "poll_lease_id"
  | "poll_lease_until"
  | "poll_last_error"
> & {
  source_table: MiniSourceTable;
  format: MiniFormat;
  status: MiniStatus;
  extra_paths: MiniExtraPaths;
  reservation_ids: string[] | null;
};

/**
 * What a player is allowed to see of someone else's mini — the shape returned
 * by the `get_player_visible_mini` RPC. The `minis` table itself is DM-only
 * (see migration `20260805000001`), so this projection deliberately omits the
 * job and credit columns; `label` also arrives null for an NPC whose name the
 * DM has not shared, even when the portrait is shared.
 */
export type PlayerVisibleMini = Pick<
  Mini,
  | "id"
  | "campaign_id"
  | "source_table"
  | "source_id"
  | "format"
  | "status"
  | "provider"
  | "glb_path"
  | "stl_path"
  | "thumbnail_url"
  | "label"
  | "base_id"
  | "scale_mm"
  | "created_at"
  | "updated_at"
>;

export const SIMULACRUM_MODES = ["hidden", "teaser", "live"] as const;
export type SimulacrumMode = (typeof SIMULACRUM_MODES)[number];

export type SimulacrumConfig = Omit<Tables<"simulacrum_config">, "mode"> & { mode: SimulacrumMode };

export type FeatureInterest = Tables<"feature_interest">;

// 1 initial sculpt + 2 free re-sculpts, per mini_sculpt's 500-credit bundle.
export const MAX_SCULPTS = 3;

// The feature_interest key for the Simulacrum demand gate — one constant so
// the teaser's register call and the admin counter can never typo-diverge.
export const SIMULACRUM_FEATURE_KEY = "simulacrum";
