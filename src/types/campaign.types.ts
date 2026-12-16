import type { Climate } from "@/types/calendar.types";
import type { WeatherPin } from "@/lib/calendar/weather";
import type { SettingCalendarDef } from "@/settings/types";
import type { GameSystemKey } from "@/systems/registry";
import type { CurrencyConfig } from "@/lib/currency/currency";

import type { TableShows } from "@/types/bookNook.types";
import type { ExploreParty } from "./exploreParty.types.ts";
import type { Tables, TablesInsert, TablesUpdate } from "./database.generated.ts";

/** Re-exported: the shape lives in its own file so the server can read it without this module's imports. */
export type { ExploreParty };

/**
 * A `campaigns` row. What the columns mean beyond their type:
 * - `game_system` is the game system this campaign plays (#934); never empty. Its 5e edition, if it has one, comes
 *   from `gameSystemEdition`.
 * - `allows_mixed_rulesets`: when true, characters built for a compatible system may be seated here (5e only).
 * - `setting` is the world the DM named; null = none named.
 * - `calendar_id` references CalendarAdapter.id; 'custom' uses `custom_calendar`. null = none chosen, read as the
 *   blank calendar. When `calendar_id === 'custom'`, `custom_calendar` holds the per-campaign calendar definition
 *   used to build a runtime adapter.
 * - `theme` references GrimoireTheme.id, defaulting to 'vellum' (DEFAULT_THEME_ID).
 * - `map_memory`: what the map keeps of what the party has seen: "remembered" greys it out, "strict" hides it again.
 * - `player_sight`: "shared" lets the party see through each other's eyes; "own" shows each player only their own
 *   character.
 * - `table_violence`: how hard the AI table's narrator tells violence and horror. The sexual-content rules have no
 *   setting.
 * - `battle_map_show_tokens`: when false, the VTT token layer is hidden from players entirely (the DM still sees
 *   their own view). Useful for in-person sessions where the VTT is used for map + fog only.
 * - `image_provider` is the active image provider selection (text is picked by the platform).
 * - `ai_level` is how much AI the owner chose (#1449; context/compliance/ai-act.md section 4): "none", "search"
 *   (smart search only) or "everything", and null = not chosen yet, which behaves as "search". New campaigns start
 *   null; only the owner may choose. A create leaves it out so the campaign starts unchosen (see the column comment on
 *   `campaigns.ai_level`).
 * - `ai_level_reask` is true where AI was switched off before there was a middle stop (#1449): the owner is shown
 *   the chooser once more, and answering it (or saving the AI settings) sets it false.
 * - `ical_token` is a UUID used as the shared secret for the iCal subscription URL.
 * - `open_land_terrain` is the terrain between places with no road, which a journey across a map goes over (#1222;
 *   `rules/travelSpeed.ts`).
 * - `opening_quest_id` is the quest the campaign's story opens with (#1021): the AI table's first sitting begins
 *   at its entry beat. Not a foreign key, so it can name a quest that was since deleted; readers treat one they
 *   cannot find as none.
 * - `party_level` is the level the party has reached by milestone (#1021 row 27); null until the DM sets a
 *   starting level or a milestone is reached. In a campaign that levels by milestone, a character below it may
 *   level up.
 * - `table_shows` is what the Table screen shows while no fight runs: the map, or the picture of a place's nook
 *   (#1142).
 * - `explore_party` is where each character stands on a site's grid while the party explores it (#1125 decision 9).
 *   Null until a site is explored.
 * - `presented_npc_id`, `presented_location_id`, `presented_document_id` and `presented_notice_board_id` hold what the
 *   DM is showing the players right now (#1299): at most one of them is set, and `presented_at` is the moment the
 *   server stamped it, so presenting the same thing again is a new moment. `presents_on_table_screen` sends it to the
 *   Table screen as well. `src/lib/moments/presented.ts` reads and writes them as one entry.
 * - `climate` is the weather's climate wherever no Atlas place names one (#1086); `weather_pins` the DM's
 *   overrides of the generated weather, for every climate source.
 * - `currency` is the denominations this campaign counts money in (#934).
 * - `demo_template` is true on the one campaign new users can load as the demo (#912); set only by
 *   `publish_demo_version`. `demo_version` is the published version stamp on the template, null everywhere else.
 *   `demo_source` on a user's copy of the demo is the template version it was copied from; non-null marks a demo
 *   campaign.
 */
export type Campaign = Omit<Tables<"campaigns">, CampaignNarrowedKey> & CampaignNarrowed;

type CampaignNarrowed = {
  game_system: GameSystemKey;
  custom_calendar: SettingCalendarDef | null;
  health_visibility: "strategic" | "immersive" | "unknown";
  map_memory: "remembered" | "strict";
  player_sight: "shared" | "own";
  table_violence: "gentle" | "standard" | "grim";
  table_shows: TableShows;
  explore_party: ExploreParty | null;
  climate: Climate;
  weather_pins: WeatherPin[];
  currency: CurrencyConfig;
};
type CampaignNarrowedKey = keyof CampaignNarrowed;

export type CampaignInsert = Omit<
  TablesInsert<"campaigns">,
  | "id"
  | "user_id"
  | "created_at"
  | "updated_at"
  | "ical_token"
  | "group_portrait_url"
  | "opening_quest_id"
  | "party_level"
  // Written only by the demo RPCs; a trigger discards client writes to them.
  | "demo_template"
  | "demo_version"
  | "demo_source"
  | "demo_offered"
  // A new campaign shows nobody anything: a trigger clears these, and the server stamps the moment (#1299).
  | "presented_npc_id"
  | "presented_location_id"
  | "presented_document_id"
  | "presented_notice_board_id"
  | "presented_at"
  | CampaignNarrowedKey
> &
  Partial<CampaignNarrowed>;
export type CampaignUpdate = Partial<CampaignInsert> &
  Pick<
    TablesUpdate<"campaigns">,
    | "opening_quest_id"
    | "party_level"
    | "ical_token"
    | "group_portrait_url"
    | "presented_npc_id"
    | "presented_location_id"
    | "presented_document_id"
    | "presented_notice_board_id"
    | "presented_at"
  >;

export type CampaignRole = "dm" | "player";

export type CampaignMember = Omit<Tables<"campaign_members">, "role"> & { role: CampaignRole };

export type CampaignMemberUpdate = Partial<
  Pick<CampaignMember, "display_name" | "party_member_id">
>;

export type CampaignInvite = Omit<Tables<"campaign_invites">, "role"> & { role: CampaignRole };

export type CampaignInviteInsert = Pick<CampaignInvite, "campaign_id"> &
  Partial<Pick<CampaignInvite, "role" | "label" | "expires_at" | "max_uses">>;
