/**
 * The deck's keyboard (#1136): the same protocol as the screen and a Launchpad,
 * so a key does exactly what the pad under it does.
 *
 *   1 to 8      the pad of lanes 1 to 8 in the row in view (press, and release for Gate and Repeat)
 *   L S F O V E  the Loop, Stop, Fade, Solo, Volume and Edit tools: hold to borrow, tap to lock
 *   P           back to Play
 *   H           Hush: hold to dip the mix, tap to lock it
 *   X           stop everything
 *   Shift+F     fade everything out
 *
 * Hold-versus-tap is the rule the MIDI driver uses (`lib/audio/deck/holdTap.ts`).
 * Bound on the global layer, so they work on every page; /soundboard adds only
 * a page-layer Space (pause all) while the deck is locked for play. With
 * `overlay` true the same bindings move to the overlay layer instead (the
 * fight's open drawer, #1437): overlay is a hard cutoff, so the deck's keys beat
 * the map's V, F, P and D while it is open, and the registry does the arbitrating.
 *
 * No Space here, on purpose: the registry claims a key the moment a binding
 * matches, so a global Space would stop Space pressing buttons and scrolling
 * pages across the whole app. Pause all keeps its button.
 */

import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useHotkeys, type HotkeyBinding } from "@/composables/useHotkeys";
import { useDeck } from "@/composables/soundboard/useDeck";
import { DECK_LANES, type DeckAction, type DeckPhase, type DeckTool } from "@/lib/audio/deck/deckSurface";
import { createHoldTap } from "@/lib/audio/deck/holdTap";

export interface DeckHotkeyTarget {
  dispatch(action: DeckAction): void;
  /** The row keys 1 to 8 fire now (`DeckSnapshot.keyRow`). */
  keyRow(): number;
}

function deckTarget(): DeckHotkeyTarget {
  const deck = useDeck();
  return { dispatch: deck.dispatch, keyRow: () => deck.snapshot.value.keyRow };
}

export interface DeckHotkeyOptions {
  /** Milliseconds, injectable for tests. */
  now?: () => number;
  enabled?: MaybeRefOrGetter<boolean>;
  /** True: the keys are on the overlay layer (win over page bindings); false: global (page bindings win). */
  overlay?: MaybeRefOrGetter<boolean>;
}

const TOOL_KEYS: ReadonlyArray<{ key: string; tool: DeckTool; label: string }> = [
  { key: "l", tool: "loop", label: "Loop" },
  { key: "s", tool: "stop", label: "Stop" },
  { key: "f", tool: "fade", label: "Fade" },
  { key: "o", tool: "solo", label: "Solo" },
  { key: "v", tool: "volume", label: "Volume" },
  { key: "e", tool: "edit", label: "Edit" },
];

export function useDeckHotkeys(target: DeckHotkeyTarget = deckTarget(), options: DeckHotkeyOptions = {}): void {
  const buttons = createHoldTap(options.now ?? (() => Date.now()));
  // The row each held key pressed. The row in view can change under a held key
  // (the Row bar stepped, the deck scrolled), and a release sent to the new row
  // would leave a Gate pad on the old one playing.
  const heldRows = new Map<number, number>();

  const toolSender = (tool: DeckTool) => (phase: DeckPhase) => target.dispatch({ type: "tool", tool, phase });
  const hushSender = (phase: DeckPhase) => target.dispatch({ type: "hush", phase });

  const bindings = computed<HotkeyBinding[]>(() => {
    const list: HotkeyBinding[] = [];

    for (let lane = 0; lane < DECK_LANES; lane++) {
      list.push({
        combo: String(lane + 1),
        description: lane === 0 ? "Fire lanes 1 to 8 in the row showing" : `Fire lane ${lane + 1} in the row showing`,
        hidden: lane !== 0,
        ignoreRepeat: true,
        handler: () => {
          buttons.padPressed();
          const row = target.keyRow();
          heldRows.set(lane, row);
          target.dispatch({ type: "press", lane, row });
        },
        onRelease: () => {
          const row = heldRows.get(lane);
          if (row === undefined) return;
          heldRows.delete(lane);
          target.dispatch({ type: "release", lane, row });
        },
      });
    }

    for (const { key, tool, label } of TOOL_KEYS) {
      const send = toolSender(tool);
      list.push({
        combo: key,
        description: `${label} tool: hold to borrow, tap to lock`,
        ignoreRepeat: true,
        handler: () => buttons.edge(`tool:${tool}`, true, send),
        onRelease: () => buttons.edge(`tool:${tool}`, false, send),
      });
    }

    list.push(
      {
        combo: "p",
        description: "Back to the Play tool",
        handler: () => target.dispatch({ type: "tool", tool: "play", phase: "toggle" }),
      },
      {
        combo: "h",
        description: "Hush: hold to dip the mix, tap to lock",
        ignoreRepeat: true,
        handler: () => buttons.edge("hush", true, hushSender),
        onRelease: () => buttons.edge("hush", false, hushSender),
      },
      {
        combo: "x",
        description: "Stop everything",
        ignoreRepeat: true,
        handler: () => target.dispatch({ type: "stopAll" }),
      },
      {
        combo: "shift+f",
        description: "Fade everything out",
        ignoreRepeat: true,
        handler: () => target.dispatch({ type: "fadeAll" }),
      },
    );
    return list;
  });

  // One binding list, two registrations: only the one for the current layer is
  // enabled, so a key is never claimed twice and no listener of our own exists.
  const on = () => toValue(options.enabled) ?? true;
  const raised = () => toValue(options.overlay) === true;
  useHotkeys(bindings, { layer: "global", enabled: () => on() && !raised() });
  useHotkeys(bindings, { layer: "overlay", enabled: () => on() && raised() });
}
