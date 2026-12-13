import { computed } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { useMyUnread, unreadIdsOf, type UnreadRow } from "@/composables/player/useMyUnread";
import { usePlayerVisibleNotes } from "@/composables/notes/useNotes";
import { usePlayerRecapNoteIds } from "@/composables/sessions/useRecapNote";
import { useTableQuestionAnswers, useTableQuestions } from "@/composables/tableQuestions/useTableQuestions";
import { isWaitingOn } from "@/lib/tableQuestions/answers";
import { useAuthStore } from "@/stores/auth";

/** The quest statuses the Quest Log renders in a group; a shared quest outside them has no card to dot. */
export const QUEST_LOG_STATUSES: readonly string[] = ["active", "completed", "failed"];

export interface UnreadItem {
  kind: "quest" | "puzzle" | "handout" | "note" | "lore" | "truth" | "chronicle" | "story" | "npc" | "location";
  id: string;
  title: string;
  updatedAt: string;
  to: RouteLocationRaw;
}

interface UnreadSources {
  /** The shared notes the player can read: a session's recap is read in the Chronicle, the rest among DM Notes. */
  notes: readonly { id: string }[] | undefined;
  /** Which of them are recaps (`get_player_recap_note_ids`); undefined until answered. */
  recapIds: ReadonlySet<string> | undefined;
  /** What was revealed to this player's character and not read since (`get_my_unread`), dated by the reveal. People and places are titled generically: their names are not read on every page. */
  unread?: readonly UnreadRow[] | undefined;
}

/**
 * Every unread thing, newest first, all from the one unread set the nav dots read. Puzzles and DM notes
 * have no detail route, so they open their Journal tab. A 'note' row is a Chronicle entry when that note is a session's
 * recap; one the player's note list does not hold (yet) is left out rather than filed in the wrong place.
 */
export function collectUnreadItems(src: UnreadSources): UnreadItem[] {
  const held = new Set((src.notes ?? []).map((n) => n.id));
  const items: UnreadItem[] = (src.unread ?? []).flatMap((d): UnreadItem[] => {
    switch (d.kind) {
      case "canon_lore":
        return [{ kind: "lore", id: d.entity_id, title: d.title ?? "A story", updatedAt: d.revealed_at, to: { name: "play-journal", query: { tab: "world" } } }];
      case "canon_backstory":
        return [{ kind: "story", id: d.entity_id, title: "Your story", updatedAt: d.revealed_at, to: { name: "play-journal", query: { tab: "story" } } }];
      case "canon_told":
        return [{ kind: "truth", id: d.entity_id, title: d.title ?? "A truth", updatedAt: d.revealed_at, to: { name: "play-journal", query: { tab: "world" } } }];
      case "npc":
        return [{ kind: "npc", id: d.entity_id, title: "Someone new", updatedAt: d.revealed_at, to: { name: "play-party", query: { npc: d.entity_id } } }];
      case "location":
        return [{ kind: "location", id: d.entity_id, title: "A new place", updatedAt: d.revealed_at, to: { name: "play-atlas", query: { open: d.entity_id } } }];
      case "handout":
        return [{ kind: "handout", id: d.entity_id, title: d.title ?? "A handout", updatedAt: d.revealed_at, to: { name: "play-handout", params: { id: d.entity_id } } }];
      case "quest":
        return [{ kind: "quest", id: d.entity_id, title: d.title ?? "A quest", updatedAt: d.revealed_at, to: { name: "play-quest-detail", params: { id: d.entity_id } } }];
      case "puzzle":
        return [{ kind: "puzzle", id: d.entity_id, title: d.title ?? "A puzzle", updatedAt: d.revealed_at, to: { name: "play-journal", query: { tab: "puzzles" } } }];
      case "notice_board":
        return []; // a board lights its Journal tab and its cards; the Hearth lists no board
      case "discovery":
        return []; // a discovered monster lights its Bestiary card; the Hearth lists no monster
      case "note": {
        if (!held.has(d.entity_id) || !src.recapIds) return [];
        const chronicle = src.recapIds.has(d.entity_id);
        return [{ kind: chronicle ? "chronicle" : "note", id: d.entity_id, title: d.title ?? "A note", updatedAt: d.revealed_at, to: { name: "play-journal", query: { tab: chronicle ? "sessions" : "dm-notes" } } }];
      }
    }
  });
  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Is anything new, per section, for the signed-in player. Every section but the question the Hearth asks is a kind in
 * the one unread set (`get_my_unread`), the same set the journal cards' dots read, so the nav dot and the card dot
 * cannot disagree and nothing new polls.
 */
export function usePlayerUnread() {
  const { data: allNotes } = usePlayerVisibleNotes();

  // The Hearth's "Your DM asks…": an open question this player has not answered (#1212).
  const auth = useAuthStore();
  // The same two reads the Hearth's own section makes (every question, then their
  // answers), so TanStack shares them: an open-only read here was one more request
  // on every player's first load (perf budgets, 16 Nov 2026). isWaitingOn skips
  // the closed ones.
  const { data: tableQuestions } = useTableQuestions();
  const questionIds = computed(() => (tableQuestions.value === undefined ? [] : tableQuestions.value.map((q) => q.id)));
  const { data: questionAnswers } = useTableQuestionAnswers(questionIds);
  // Until the answers arrive nothing counts as waiting: judged from a missing list,
  // every open question looks unanswered and the dot flashes on at each load.
  const waitingOnAnswer = computed(() => {
    const userId = auth.user?.id;
    const questions = tableQuestions.value;
    const answers = questionAnswers.value;
    if (!userId || !questions || questions.length === 0 || !answers) return false;
    return questions.some((q) => isWaitingOn(q, answers.filter((a) => a.question_id === q.id), userId));
  });

  // One request: the people, places, handouts, boards and the rest revealed to this character and not read since. The server judges it, so the
  // nav, the cards and the Hearth cannot disagree, and a DM's later edit to something already shared never lights it again.
  const { data: unread } = useMyUnread();
  const newPeople = computed(() => (unread.value ?? []).some((d) => d.kind === "npc"));
  const newPlaces = computed(() => (unread.value ?? []).some((d) => d.kind === "location"));
  const newHandouts = computed(() => (unread.value ?? []).some((d) => d.kind === "handout"));
  // A 'note' row is a Chronicle entry (the Sessions tab) or a DM note, by whether the note is a session's recap. Asked
  // only when a note is unread, so a player with nothing new sends nothing for it.
  const noteIds = computed(() => unreadIdsOf(unread.value, "note"));
  const { recapIds } = usePlayerRecapNoteIds(() => noteIds.value.size > 0);
  const unreadNotes = computed(() => (allNotes.value ?? []).filter((n) => noteIds.value.has(n.id)));
  const newChronicle = computed(() => !!recapIds.value && unreadNotes.value.some((n) => recapIds.value?.has(n.id)));
  const newDmNotes = computed(() => !!recapIds.value && unreadNotes.value.some((n) => !recapIds.value?.has(n.id)));

  const sections = computed(() => ({
    quests: (unread.value ?? []).some((d) => d.kind === "quest"),
    puzzles: (unread.value ?? []).some((d) => d.kind === "puzzle"),
    handouts: newHandouts.value,
    dmNotes: newDmNotes.value,
    noticeBoards: (unread.value ?? []).some((d) => d.kind === "notice_board"),
    sessions: newChronicle.value,
    world: (unread.value ?? []).some((d) => d.kind === "canon_lore" || d.kind === "canon_told"),
    story: (unread.value ?? []).some((d) => d.kind === "canon_backstory"),
  }));

  /** The Journal tile in the nav: anything new in any of its sections. */
  const journal = computed(() => Object.values(sections.value).some(Boolean));

  /** Nav paths that carry a dot. Keyed by route so the nav needs no knowledge of sections. */
  const unreadPaths = computed(() => [
    ...(waitingOnAnswer.value ? ["/play"] : []),
    ...(journal.value ? ["/play/journal"] : []),
    ...(newPeople.value ? ["/play/party"] : []),
    ...(newPlaces.value ? ["/play/atlas"] : []),
  ]);

  /** The unread things themselves, newest first (the Hearth's "new for you" list). */
  const items = computed(() =>
    collectUnreadItems({
      notes: allNotes.value,
      recapIds: recapIds.value,
      unread: unread.value,
    }),
  );

  return { sections, journal, unreadPaths, items };
}
