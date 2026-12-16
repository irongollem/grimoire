/**
 * What `LookupSurface` draws and walks (#1437): the DM's Look up and a player's Search are two sources of it. A source
 * reads only what its viewer may read; the surface never knows which one it has.
 */
import type { Ref } from "vue";
import type { SearchThumbnails } from "@/composables/useGlobalSearch";
import type { LookupCommand } from "@/lib/search/lookupCommands";
import type { SearchGroup, SearchHit } from "@/lib/search/mergeSearchHits";

export interface LookupSource {
  placeholder: string;
  /** The box's accessible name. */
  boxLabel: string;
  /** A line under the box saying how the search reads, or null (#1449: a DM's campaign with no AI matches words only). */
  boxNote: string | null;
  /** Each row names its kind, under `groupsHeading`; false where each group carries its own heading instead. */
  kindLabels: boolean;
  /** The one heading over `groups`; null where the groups name themselves. */
  groupsHeading: string | null;
  /** Rules with no page of their own, listed first under "Rules". */
  conditions: Readonly<Ref<readonly { name: string; show: () => void }[]>>;
  /** Also under "Rules", ahead of `groups`. */
  ruleGroups: Readonly<Ref<SearchGroup[]>>;
  groups: Readonly<Ref<SearchGroup[]>>;
  pages: Readonly<Ref<LookupCommand[]>>;
  actions: Readonly<Ref<LookupCommand[]>>;
  thumbnails: Readonly<Ref<SearchThumbnails>>;
  isFetching: Readonly<Ref<boolean>>;
  /** Every read failed: the search is down, which is not "no matches". */
  isError: Readonly<Ref<boolean>>;
  isSemanticPending: Readonly<Ref<boolean>>;
  /** Which parts could not be searched, in words. */
  failedMessage: Readonly<Ref<string | null>>;
  showProUpsell: Readonly<Ref<boolean>>;
  dismissProUpsell: () => void;
  /** Words typed here may be put to the Familiar as a question. */
  canAsk: Readonly<Ref<boolean>>;
  /** The Familiar opens from here (#1449: for every DM, AI or not), so its row ends the list even where nothing can be asked. */
  canOpenFamiliar: Readonly<Ref<boolean>>;
  /** What is being read in place of the results, or null; the surface's `detail` slot draws it. */
  reading: Readonly<Ref<object | null>>;
  /** Opens one result of `ruleGroups` or `groups` to read. */
  pick: (hit: { kind: string; id: string; name: string }, row: SearchHit | undefined) => void;
}

/** Called by the surface in its own setup, so a source's reads live and die with the surface. */
export type LookupSourceFactory = (query: Ref<string>) => LookupSource;
