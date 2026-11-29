import { computed } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { useMyUnread, unreadIdsOf, type UnreadRow } from "@/composables/player/useMyUnread";
import { useReadMarkers } from "@/composables/player/useReadItems";
import { usePlayerNoticeBoards } from "@/composables/noticeBoards/usePlayerNoticeBoards";
import { usePlayerVisibleNotes } from "@/composables/notes/useNotes";
import { usePlayerCanon } from "@/composables/canon/usePlayerCanon";
import { useMyMemberId } from "@/composables/canon/useMyStory";
import { useTableQuestionAnswers, useTableQuestions } from "@/composables/tableQuestions/useTableQuestions";
import { isWaitingOn } from "@/lib/tableQuestions/answers";
import { useAuthStore } from "@/stores/auth";

/** The quest statuses the Quest Log renders in a group; a shared quest outside them has no card to dot. */
export const QUEST_LOG_STATUSES: readonly string[] = ["active", "completed", "failed"];

interface Dated {
  id: string;
  updated_at: string;
}

/** True when any item is unread, by the same rule the journal cards use to draw their dot. */
export function anyUnread(
  items: readonly Dated[] | undefined,
  isNew: (id: string, updatedAt: string) => boolean,
): boolean {
  return (items ?? []).some((i) => isNew(i.id, i.updated_at));
}

export interface UnreadItem {
  kind: "quest" | "puzzle" | "handout" | "note" | "lore" | "chronicle" | "story" | "npc" | "location";
  id: string;
  title: string;
  updatedAt: string;
  to: RouteLocationRaw;
}

interface UnreadSources {
  lore: readonly (Dated & { title: string })[] | undefined;
  /** The shared notes the player can read: a note linked to a session is read in The World's Chronicle, the rest among DM Notes. */
  notes: readonly { id: string; session_id: string | null }[] | undefined;
  /** What the DM told this player of their own backstory (My story). */
  story?: readonly (Dated & { title: string })[] | undefined;
  /** What was revealed to this player's character and not read since (`get_my_unread`), dated by the reveal. People and places are titled generically: their names are not read on every page. */
  unread?: readonly UnreadRow[] | undefined;
  isNew: Record<"lore" | "story", (id: string, updatedAt: string) => boolean>;
}

/**
 * Every unread thing, newest first. Quests, puzzles, notes, Chronicle entries, handouts, people and places come from
 * the one unread set the nav dots read; lore and My story are still judged from their markers. Puzzles and DM notes
 * have no detail route, so they open their Journal tab. A 'note' row is a Chronicle entry when that note is linked to a
 * session; one the player's note list does not hold (yet) is left out rather than filed in the wrong place.
 */
export function collectUnreadItems(src: UnreadSources): UnreadItem[] {
  const sessionOfNote = new Map((src.notes ?? []).map((n) => [n.id, n.session_id]));
  const items: UnreadItem[] = [
    ...(src.lore ?? [])
      .filter((l) => src.isNew.lore(l.id, l.updated_at))
      .map((l): UnreadItem => ({ kind: "lore", id: l.id, title: l.title, updatedAt: l.updated_at, to: { name: "play-journal", query: { tab: "world" } } })),
    ...(src.story ?? [])
      .filter((b) => src.isNew.story(b.id, b.updated_at))
      .map((b): UnreadItem => ({ kind: "story", id: b.id, title: b.title, updatedAt: b.updated_at, to: { name: "play-journal", query: { tab: "story" } } })),
    ...(src.unread ?? []).flatMap((d): UnreadItem[] => {
      switch (d.kind) {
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
        case "note": {
          const session = sessionOfNote.get(d.entity_id);
          if (session === undefined) return [];
          const chronicle = session !== null;
          return [{ kind: chronicle ? "chronicle" : "note", id: d.entity_id, title: d.title ?? "A note", updatedAt: d.revealed_at, to: { name: "play-journal", query: { tab: chronicle ? "world" : "dm-notes" } } }];
        }
      }
    }),
  ];
  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * Is anything new, per section, for the signed-in player. It reads the same
 * lists the journal tabs read (TanStack dedupes by key, and their live sync is
 * already wired) against the same `player_read_items` rows, so the nav dot and
 * the card dot cannot disagree and nothing new polls.
 */
export function usePlayerUnread() {
  const { data: allNotes } = usePlayerVisibleNotes();
  const { data: noticeBoards } = usePlayerNoticeBoards();
  // Lore the player can read, dated by when it last grew for them (a new passage relights it, like a DM edit).
  const { world } = usePlayerCanon();
  const lore = computed(() => (world.value?.lore ?? []).map((l) => ({ id: l.entry.id, title: l.entry.title, updated_at: l.latestAt })));
  // My story: the player's own backstory grows for them when the DM tells them a passage (their own writing is never news).
  const myMemberId = useMyMemberId();
  const story = computed(() =>
    (world.value?.backstories ?? []).flatMap((b) =>
      b.memberId === myMemberId.value && b.latestDmAt !== null ? [{ id: b.entry.id, title: "Your story", updated_at: b.latestDmAt }] : [],
    ),
  );
  // One request for all the types (#999); they used to be four.
  const { isNew: isNewOfType } = useReadMarkers(["notice_board", "canon_lore", "canon_backstory", "canon_told"]);
  const isLoreNew = (id: string, updatedAt?: string) => isNewOfType("canon_lore", id, updatedAt);
  const isStoryNew = (id: string, updatedAt?: string) => isNewOfType("canon_backstory", id, updatedAt);
  // A truth told to the party, or a secret revealed, is New until the World tab has shown it: the same marker and rule the tab's own dot uses (#1279 item 27).
  const told = computed(() => {
    const w = world.value;
    if (w === undefined) return [];
    return [...w.onlyMine, ...w.known, ...w.revealed].flatMap((e) => (e.revealed_at != null ? [{ id: e.id, updated_at: e.revealed_at }] : []));
  });
  const isToldNew = (id: string, updatedAt?: string) => isNewOfType("canon_told", id, updatedAt);
  const isNoticeBoardNew = (id: string, updatedAt?: string) => isNewOfType("notice_board", id, updatedAt);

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

  // One request: the people, places and handouts revealed to this character and not read since. The server judges it, so the
  // nav, the cards and the Hearth cannot disagree, and a DM's later edit to something already shared never lights it again.
  const { data: unread } = useMyUnread();
  const newPeople = computed(() => (unread.value ?? []).some((d) => d.kind === "npc"));
  const newPlaces = computed(() => (unread.value ?? []).some((d) => d.kind === "location"));
  const newHandouts = computed(() => (unread.value ?? []).some((d) => d.kind === "handout"));
  // A 'note' row is a Chronicle entry (The World) or a DM note, by whether the note is linked to a session.
  const noteIds = computed(() => unreadIdsOf(unread.value, "note"));
  const newChronicle = computed(() => (allNotes.value ?? []).some((n) => n.session_id !== null && noteIds.value.has(n.id)));
  const newDmNotes = computed(() => (allNotes.value ?? []).some((n) => n.session_id === null && noteIds.value.has(n.id)));

  const sections = computed(() => ({
    quests: (unread.value ?? []).some((d) => d.kind === "quest"),
    puzzles: (unread.value ?? []).some((d) => d.kind === "puzzle"),
    handouts: newHandouts.value,
    dmNotes: newDmNotes.value,
    // The RPC lists revealed boards only, so any new one is news for the player.
    noticeBoards: anyUnread(noticeBoards.value, isNoticeBoardNew),
    world: anyUnread(lore.value, isLoreNew) || newChronicle.value || anyUnread(told.value, isToldNew),
    story: anyUnread(story.value, isStoryNew),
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
      lore: lore.value,
      notes: allNotes.value,
      story: story.value,
      unread: unread.value,
      isNew: { lore: isLoreNew, story: isStoryNew },
    }),
  );

  return { sections, journal, unreadPaths, items, isNoticeBoardNew };
}
