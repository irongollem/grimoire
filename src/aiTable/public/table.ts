// The AI table's UI state: the list filters (today the search over the story so far) and who the user is playing.
import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { safeSessionStorage } from "@/lib/safeLocalStorage";
import type { Presence } from "@/aiTable/public/seats";

/** Who is being played at the AI table, and in which sitting once it has an id. */
export interface TablePlay {
  memberId: string;
  sessionId: string | null;
}

const TABLE_PLAY_KEY = "grimoire:table-play";

// Through the safe storage: where the browser will not hand session storage over, the lens lasts until the next reload.
function readTablePlay(): TablePlay | null {
  try {
    const raw = JSON.parse(safeSessionStorage().getItem(TABLE_PLAY_KEY) ?? "null") as unknown;
    if (typeof raw !== "object" || raw === null) return null;
    const { memberId, sessionId } = raw as Record<string, unknown>;
    if (typeof memberId !== "string" || memberId === "") return null;
    return { memberId, sessionId: typeof sessionId === "string" ? sessionId : null };
  } catch {
    return null;
  }
}

function writeTablePlay(value: TablePlay | null): void {
  try {
    if (value === null) safeSessionStorage().removeItem(TABLE_PLAY_KEY);
    else safeSessionStorage().setItem(TABLE_PLAY_KEY, JSON.stringify(value));
  } catch {
    // Not kept for a reload; nothing else depends on it.
  }
}

export const useTableUiStore = defineStore("ui:table", () => {
  const storyRecordSearch = ref("");
  const storyRecordHasActiveFilters = computed(() => storyRecordSearch.value.trim() !== "");
  function resetStoryRecordFilters(): void {
    storyRecordSearch.value = "";
  }

  // Playing at the AI table (#1021). "When you are playing, you are a player: the DM navigation should no longer be
  // visible. You see only what your character has discovered, not the full DM toolkit which lets you see the entire
  // story" (maintainer, 17 Nov 2026). So sitting down puts the shell on the player side AS the played character:
  // every player page then reads through the player-visible rules for that character, passing its id to the database.
  // This is the only way a DM enters the player side (the old "player view" lens is gone, #1292).
  //
  // Kept for the tab, in session storage: a reload in the middle of a sitting must land back in the story, and the
  // router turns a DM away from /play without it. It grants nothing: what a page may read is still decided by the
  // database, and this only chooses which side of the app is on screen. `playingAs` and `playingAsMemberId` are
  // derived from it, never a second copy kept in step.
  const tablePlay = ref<TablePlay | null>(readTablePlay());
  const playingAs = computed(() => tablePlay.value !== null);
  const playingAsMemberId = computed(() => tablePlay.value?.memberId ?? null);

  function enterTablePlay(memberId: string, sessionId: string | null = null) {
    tablePlay.value = { memberId, sessionId };
    writeTablePlay(tablePlay.value);
  }

  /** The sitting now has an id (its first turn created it), so "back to the story" can find it. */
  function setTablePlaySession(sessionId: string) {
    if (tablePlay.value === null || tablePlay.value.sessionId === sessionId) return;
    tablePlay.value = { ...tablePlay.value, sessionId };
    writeTablePlay(tablePlay.value);
  }

  function exitTablePlay() {
    if (tablePlay.value === null) return;
    tablePlay.value = null;
    writeTablePlay(null);
  }

  // Who sits at the next new sitting, by campaign and party member (`agent_session_seats`, #1021): chosen on the door
  // page and sent with the first turn. Kept for the session of the page, not the browser: the next sitting starts from
  // what the last one's seats were, which the door page reads from the database.
  const seats = ref<Record<string, Record<string, Presence>>>({});
  function seatsFor(campaignId: string): Record<string, Presence> {
    return seats.value[campaignId] ?? {};
  }
  function setSeats(campaignId: string, next: Record<string, Presence>): void {
    seats.value = { ...seats.value, [campaignId]: next };
  }
  function setSeat(campaignId: string, memberId: string, presence: Presence): void {
    setSeats(campaignId, { ...seatsFor(campaignId), [memberId]: presence });
  }

  return {
    seats,
    seatsFor,
    setSeats,
    setSeat,
    storyRecordSearch,
    storyRecordHasActiveFilters,
    resetStoryRecordFilters,
    tablePlay,
    playingAs,
    playingAsMemberId,
    enterTablePlay,
    setTablePlaySession,
    exitTablePlay,
  };
});
