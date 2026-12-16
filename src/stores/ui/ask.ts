// Ask Grimoire (#1253): app-shell state of the panel. Whether it is open, whether it has ever been (so the lazy
// panel is mounted and then stays mounted, which is what keeps a running turn alive while it is hidden), a result
// the DM has not seen, and a question waiting for the panel to send it (from the search box).
import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { useStorage } from "@vueuse/core";
import type { AskRecordRef } from "@edge-shared/agent/askContract";
import type { AskBind } from "@/lib/ask/askBind";
import { DEFAULT_ERA, ERAS, type Era } from "@/lib/names/eras";
import type { AdvisorId } from "@/lib/ask/askAdvisor";
import type { RollOnlyId } from "@/lib/ask/askRoll";
import type { NameKind } from "@/lib/names/types";
import { safeLocalStorage } from "@/lib/safeLocalStorage";

/** What the player's Familiar rolls from its shelf: copied or used, never made into a record. */
export type PlayerRollId = "trinket" | "backstory";

/** How a Name card builds its names: from a culture's meaningful parts, or invented by a chain that only sounds right. */
export type NameEngine = "meaningful" | "invented";
const NAME_KINDS: readonly NameKind[] = ["given", "family", "both"];

/** A Name card that was asked for, and the culture it was asked to start on (the editor's Build names, a culture found on the shelf), if any. */
/** An advisor card asked for: which, and the token of the open form a page wants its Apply to fill (null from the shelf). */
export interface PendingAdvisor {
  advisor: AdvisorId;
  target: string | null;
}

export interface PendingNames {
  cultureId: string | null;
}

/** A generator its button asked the Familiar to open: its card waits here until the conversation takes it. */
export interface PendingGenerator {
  generatorId: string;
  /** Over the generator's own `opened` inputs. */
  inputs?: Record<string, unknown>;
  /** The record a `fill` generator works on. */
  target?: AskRecordRef;
  concept?: string;
  /** What the record this card makes is tied to once it lands (a species' form for its stat block). */
  bind?: AskBind;
}

export const useAskUiStore = defineStore("ask-ui", () => {
  const open = ref(false);
  const everOpened = ref(false);
  /** A result arrived while the panel was closed (or elsewhere on screen): the Ask button wears a dot. */
  const hasUnread = ref(false);
  /** A question to send as the first message the moment the panel is there. */
  const pendingQuery = ref<string | null>(null);
  /** A request to write into the box unsent (the Canon's Suggest): the DM may change it, then sends. */
  const prefill = ref<string | null>(null);
  /** A generator's card to open in the thread (a page's Generate button); no question is sent and nothing is charged. */
  const pendingGenerator = ref<PendingGenerator | null>(null);
  /** A roll table to roll in the thread (the shelf, a table's page, the list; #1449): the panel takes it once. */
  const pendingTable = ref<string | null>(null);
  /** The Name card was asked for (the shelf's Names row; #1449): the panel takes it once and opens the card in its thread. */
  const pendingNames = ref<PendingNames | null>(null);
  /** A generator that is only rolled (Rumour, Trinket) asked for from the shelf (#1449): the panel takes it once and opens its rolled card. */
  const pendingRoller = ref<RollOnlyId | null>(null);
  /** A roll asked for from the player's shelf (#1449): the player's panel takes it once. */
  const pendingPlayerRoller = ref<PlayerRollId | null>(null);
  /** The Weather card asked for from the shelf (#1449): the panel takes it once and opens the card. */
  const pendingWeather = ref(false);
  /** An advisor card asked for (the shelf's Advise group, a page's Advise button; #1449 round 5): the panel takes it once. `target` is the open form's token, when a page opened it. */
  const pendingAdvisor = ref<PendingAdvisor | null>(null);
  /**
   * What the Name card remembers across cards and sessions (#1449). The era is the table's own setting of time, picked
   * here and never stored on the campaign; the kind and the engine are the DM's last choice. A stored value that is no
   * longer one of the choices reads as the default.
   */
  const storedEra = useStorage<string>("ask.nameEra", DEFAULT_ERA, safeLocalStorage());
  const nameEra = computed<Era>({
    get: () => ERAS.find((e) => e === storedEra.value) ?? DEFAULT_ERA,
    set: (era) => { storedEra.value = era; },
  });
  const storedKind = useStorage<string>("ask.nameKind", "both", safeLocalStorage());
  const nameKind = computed<NameKind>({
    get: () => NAME_KINDS.find((k) => k === storedKind.value) ?? "both",
    set: (kind) => { storedKind.value = kind; },
  });
  const storedEngine = useStorage<string>("ask.nameEngine", "meaningful", safeLocalStorage());
  const nameEngine = computed<NameEngine>({
    get: () => (storedEngine.value === "invented" ? "invented" : "meaningful"),
    set: (engine) => { storedEngine.value = engine; },
  });
  /** "Design it with me" asked for from a page (#1282): the panel takes it once and starts the walk in its thread. */
  const pendingWalk = ref(false);
  /** Rises each time the input should take focus (the hotkey, the button). */
  const focusRequest = ref(0);

  function openPanel(query?: string, { send = true }: { send?: boolean } = {}) {
    open.value = true;
    everOpened.value = true;
    hasUnread.value = false;
    focusRequest.value += 1;
    const q = query?.trim();
    if (!q) return;
    if (send) pendingQuery.value = q;
    else prefill.value = q;
  }

  /** Opens the Familiar on the generator's own card, ready for the DM to fill in. */
  function openGenerator(generatorId: string, options: Omit<PendingGenerator, "generatorId"> = {}) {
    openPanel();
    pendingGenerator.value = { generatorId, ...options };
  }

  /** Opens the Familiar and rolls this table (a campaign's uuid or a library table's id) as a card. Free. */
  function openTable(tableId: string) {
    // Not `openPanel`: a roll has nothing to type, and asking for the input would raise a phone's keyboard over the card.
    open.value = true;
    everOpened.value = true;
    hasUnread.value = false;
    pendingTable.value = tableId;
  }

  /** Takes the waiting table once: a second call, or a remount, gets nothing, so it is never rolled twice. */
  function takePendingTable(): string | null {
    const id = pendingTable.value;
    pendingTable.value = null;
    return id;
  }

  /** Opens the Familiar on a Name card, with this culture picked when given. Free; like a table roll it asks for no text box. */
  function openNames(cultureId: string | null = null) {
    open.value = true;
    everOpened.value = true;
    hasUnread.value = false;
    pendingNames.value = { cultureId };
  }

  /** Takes the waiting request once: a second call, or a remount, gets null, so the card is never opened twice. */
  function takePendingNames(): PendingNames | null {
    const pending = pendingNames.value;
    pendingNames.value = null;
    return pending;
  }

  /** Opens the Familiar on a rolled card for Rumour or Trinket. Free; asks for no text box, like a table roll. */
  function openRoller(id: RollOnlyId) {
    open.value = true;
    everOpened.value = true;
    hasUnread.value = false;
    pendingRoller.value = id;
  }

  /** Takes the waiting roller once: a second call, or a remount, gets null, so the card is never opened twice. */
  function takePendingRoller(): RollOnlyId | null {
    const id = pendingRoller.value;
    pendingRoller.value = null;
    return id;
  }

  /** Opens the player's Familiar on a rolled Trinket or Backstory hook. Asks for no text box, like a table roll. */
  function openPlayerRoller(id: PlayerRollId) {
    open.value = true;
    everOpened.value = true;
    hasUnread.value = false;
    pendingPlayerRoller.value = id;
  }

  /** Takes the waiting request once, so the card is never opened twice. */
  function takePendingPlayerRoller(): PlayerRollId | null {
    const id = pendingPlayerRoller.value;
    pendingPlayerRoller.value = null;
    return id;
  }

  /** Opens the Familiar on the Weather card. Free; asks for no text box. */
  function openWeather() {
    open.value = true;
    everOpened.value = true;
    hasUnread.value = false;
    pendingWeather.value = true;
  }

  /** Takes the waiting Weather request once: a second call, or a remount, gets false. */
  function takePendingWeather(): boolean {
    const pending = pendingWeather.value;
    pendingWeather.value = false;
    return pending;
  }

  /** Opens the Familiar on an advisor card. Free; asks for no text box. A page passes the `target` of the form its Apply fills. */
  function openAdvisor(advisor: AdvisorId, target?: string) {
    open.value = true;
    everOpened.value = true;
    hasUnread.value = false;
    pendingAdvisor.value = { advisor, target: target ?? null };
  }

  /** Takes the waiting advisor request once: a second call, or a remount, gets null. */
  function takePendingAdvisor(): PendingAdvisor | null {
    const pending = pendingAdvisor.value;
    pendingAdvisor.value = null;
    return pending;
  }

  /** Opens the Familiar on the walk through the canon: the first question is asked, nothing is charged. */
  function openWalk() {
    openPanel();
    pendingWalk.value = true;
  }

  function closePanel() {
    open.value = false;
  }

  function togglePanel() {
    if (open.value) closePanel();
    else openPanel();
  }

  function markUnread() {
    hasUnread.value = true;
  }

  /** Takes the waiting question once: a second call, or a remount, gets nothing, so it is never sent twice. */
  function takePendingQuery(): string | null {
    const q = pendingQuery.value;
    pendingQuery.value = null;
    return q;
  }

  /** Takes the waiting request once, for the composer to write into its box. */
  function takePrefill(): string | null {
    const q = prefill.value;
    prefill.value = null;
    return q;
  }

  /** Takes the waiting generator once: a second call, or a remount, gets nothing, so the card is never opened twice. */
  function takePendingGenerator(): PendingGenerator | null {
    const pending = pendingGenerator.value;
    pendingGenerator.value = null;
    return pending;
  }

  /** Takes the waiting walk request once: a second call, or a remount, gets false, so the walk never starts twice. */
  function takePendingWalk(): boolean {
    const pending = pendingWalk.value;
    pendingWalk.value = false;
    return pending;
  }

  return { pendingPlayerRoller, openPlayerRoller, takePendingPlayerRoller, pendingRoller, openRoller, takePendingRoller, pendingWeather, openWeather, takePendingWeather, pendingAdvisor, openAdvisor, takePendingAdvisor, pendingNames, openNames, takePendingNames, nameEra, nameKind, nameEngine, pendingTable, openTable, takePendingTable, pendingWalk, takePendingWalk, openWalk, open, everOpened, hasUnread, pendingQuery, prefill, takePrefill, pendingGenerator, takePendingGenerator, openGenerator, focusRequest, openPanel, closePanel, togglePanel, markUnread, takePendingQuery };
});
