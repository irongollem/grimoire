// Shell-level UI state: chat panel, DM persona, the DM/Player lens, the live-session mirror.
import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import type { NpcSpeechFace } from "@/lib/chat/npcSpeech";
import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { useAuthStore } from "@/stores/auth";

/** The lens's storage key; each account's lens lives under `<key>:<user id>`. */
const USER_MODE_KEY = "grimoire:user-mode";

/** A stored lens, or "" (never chosen) for anything the app does not write. */
export function readUserMode(raw: string): "dm" | "player" | "" {
  return raw === "dm" || raw === "player" ? raw : "";
}

export const useAppUiStore = defineStore("ui:app", () => {
  // Chat panel
  const chatOpen = ref(false);
  // Lit and cleared by CampaignChat from a per-campaign read position
  // (chatUnread.ts); nothing else should set it.
  const chatHasUnread = ref(false);
  const chatFocusMessageId = ref<string | null>(null);
  const chatFocusRequest = ref(0);

  function toggleChat() {
    chatOpen.value = !chatOpen.value;
    if (chatOpen.value) chatHasUnread.value = false;
  }

  function openChat() {
    chatOpen.value = true;
    chatHasUnread.value = false;
  }

  function openChatAt(messageId: string) {
    chatOpen.value = true;
    chatHasUnread.value = false;
    chatFocusMessageId.value = messageId;
    chatFocusRequest.value += 1;
  }

  // The focus id also drives the highlight ring, so it outlives the scroll on
  // purpose — but only for as long as the panel stays open. Closing ends the
  // jump; without this the ring, and the beat it points at, would follow the
  // DM around for the rest of the session. Several call sites close the panel
  // by assigning `chatOpen` directly, so watch the flag rather than the action.
  watch(chatOpen, (open) => {
    if (!open) chatFocusMessageId.value = null;
  });

  // The player's campaigns sheet, opened from the More sheet, the header's campaign name and the Hearth's title (#1437 y8).
  const playerCampaignsOpen = ref(false);

  // An editor that wants the whole screen (the Cartographer while a map is being
  // built): the shell hides its sidebar and bars while this is set. The editing host
  // sets it on mount and clears it on unmount, so no route can leave the app chrome
  // hidden behind it.
  const editorFocus = ref(false);
  // What an editorFocus surface keeps of the sidebar. "rail" is for the ones the DM still navigates from
  // (#1437: runner, Scriptorium); they set it on mount and put "none" back on unmount.
  const focusSidebar = ref<"none" | "rail">("none");

  // DM "talk as" NPC — DM can speak/act as any NPC
  const dmTalkAsNpcId   = ref("");
  const dmTalkAsNpcName = ref<string | null>(null);

  /** The portrait a line said as this NPC carries into the chat (#1270). */
  const dmTalkAsNpcFace = ref<NpcSpeechFace | null>(null);

  function setDmTalkAsNpc(id: string, name: string | null, face: NpcSpeechFace | null = null) {
    const cleanName = name || null;
    const sameFace = dmTalkAsNpcFace.value?.portrait === face?.portrait && dmTalkAsNpcFace.value?.focal?.x === face?.focal?.x && dmTalkAsNpcFace.value?.focal?.y === face?.focal?.y;
    if (dmTalkAsNpcId.value === id && dmTalkAsNpcName.value === cleanName && sameFace) return;
    dmTalkAsNpcId.value   = id;
    dmTalkAsNpcName.value = cleanName;
    dmTalkAsNpcFace.value = face;
  }

  // User-level DM/Player mode (#729) — a persisted *lens*, never a grant.
  // `campaign_members.role` stays the per-campaign truth that RLS and the
  // router's capability checks (playingAs, ?memberId=) key off; this only
  // decides which home the user lands on and which of their campaigns are in
  // view. Empty string = never chosen: the router guard takes it from the
  // account's memberships (`lensFromMemberships`), and an account in no
  // campaign gets the /welcome first-run choice. Switch via useModeSwitch(),
  // never by writing this directly — the switch also swaps the per-mode
  // active campaign.
  //
  // Kept per account, not per device (#1437 y1). It was one key for the whole
  // browser, so whoever used it last chose the lens for the next account: a
  // player signing in after their DM landed on the DM dashboard. Signed out,
  // nothing is read or written.
  //
  // Read through a guard: anything stored that is not a mode reads as "never
  // chosen". The lens fence (#847) acts only on a known mode, so a value the
  // app never writes (a quoted `"dm"` left by hand-edited storage was seen
  // locally) would otherwise switch the fence off while the shell still
  // rendered the DM side. Unknown is read from the memberships instead.
  //
  // The watch runs synchronously: between a sign-in and the next tick the key would
  // name the new account while the value was still the last one's, and the router
  // guard, which runs in that gap, would route the new account by the old lens.
  const auth = useAuthStore();
  const userModeKey = computed(() => (auth.user ? `${USER_MODE_KEY}:${auth.user.id}` : null));
  const storedUserMode = ref<"dm" | "player" | "">("");
  watch(
    userModeKey,
    (key) => {
      storedUserMode.value = key ? readUserMode(safeLocalStorage().getItem(key) ?? "") : "";
    },
    { immediate: true, flush: "sync" },
  );
  const userMode = computed<"dm" | "player" | "">({
    get: () => storedUserMode.value,
    set: (mode) => {
      storedUserMode.value = mode;
      const key = userModeKey.value;
      if (!key) return;
      if (mode) safeLocalStorage().setItem(key, mode);
      else safeLocalStorage().removeItem(key);
    },
  });
  // The device-wide key this replaced. Its value belongs to whichever account
  // last used the browser, so it is dropped, never carried over.
  safeLocalStorage().removeItem(USER_MODE_KEY);

  // Whether the campaign's session is live (#758). A *mirror* of
  // "a session in `campaign_sessions` is open" (#985), owned by `useCampaignSession()` and
  // written by nothing else — the row is the authority, this is the cheap
  // synchronous read the surfaces below already expect.
  //
  // It used to be a persisted ref keyed "grimoire:dm-mode": per browser, no start
  // time, no end. That is where every complaint about the Prep/Play switch came
  // from — a session ended on Thursday was still broadcasting on Sunday, a
  // co-DM could not see it, and a second device stayed in prep. #133 named the
  // fix as a Phase 2 against `campaigns.dm_mode`; the row it became is a better
  // shape, because a session has a span and a preference does not.
  const sessionRunning = ref(false);

  /**
   * Prep or play, derived. Read-only on purpose: the five consumers
   * (NPC reveal broadcast, bottom-bar tab pool, centre FAB, quest landing
   * surface, soundboard Arrange/Perform) keep reading exactly what they read
   * before, while the only way to *change* it is starting or ending a session
   * through `useCampaignSession()`. A writable mode is what let quest creation
   * end a DM's session as a side effect.
   */
  const dmMode = computed<"prep" | "play">(() => (sessionRunning.value ? "play" : "prep"));

  return {
    editorFocus,
    focusSidebar,
    playerCampaignsOpen,
    chatOpen,
    chatHasUnread,
    openChat,
    chatFocusMessageId,
    chatFocusRequest,
    toggleChat,
    openChatAt,
    dmTalkAsNpcId,
    dmTalkAsNpcName,
    dmTalkAsNpcFace,
    setDmTalkAsNpc,
    userMode,
    dmMode,
    sessionRunning,
  };
});
