/*
 * The Roll a map screen's locks (#1456): the DM draws a ring round a part they like and what it holds (a town's
 * houses, a land's border) stays through later rolls, sliders and paint. Same gestures as the brush: a drag draws, a pause fits, a tap selects,
 * Undo and Delete. Nothing is stored here: an edit goes out through `commit`.
 */
import { computed, getCurrentScope, onScopeDispose, ref, shallowRef } from "vue";
import { BRUSH_FIT_PAUSE_MS } from "@/lib/map/gestures/brushPath";
import { lockAt, ringFrom, ringsOverlap, type RingRule } from "@/mapwright/lib/lock/lockRing";
import type { Point } from "@/mapwright/public/types";

export interface LockDraft {
  raw: Point[];
  /** The ring that would be locked, once the pointer has rested. */
  fitted: Point[] | null;
}

/** Why the last ring locked nothing. */
export type LockRefusal = "tooSmall" | "overlap" | "notDrawn" | "dropped" | "nothing" | "tooBig" | "failed";

/** What every map's lock has; the rest is the maker's own. */
export interface RingLock {
  id: string;
  ring: Point[];
}

export interface MapLocksInputs<T extends RingLock> {
  locks: () => readonly T[];
  /** Changes whenever the map does: a lock still being taken from the old one is dropped. */
  town: () => unknown;
  /** The picture on screen is the current recipe's: no drawing on its way and none failed. */
  ready: () => boolean;
  /** Takes the lock from the map; null when nothing stands there to hold. */
  take: (id: string, ring: Point[]) => T | null | Promise<T | null>;
  /** A lock that was taken and holds nothing. */
  isEmpty?: (lock: T) => boolean;
  /** Whether the recipe's parser would read the lock back. */
  isWhole: (lock: T) => boolean;
  /** How a drawn line becomes a ring. */
  ring: RingRule;
  /** Whether the place could store these locks with the rest of the recipe. */
  fits: (locks: T[]) => boolean;
  commit: (next: T[]) => void;
  newId: () => string;
}

export function useMapLocks<T extends RingLock>(inputs: MapLocksInputs<T>) {
  const active = ref(false);
  const draft = shallowRef<LockDraft | null>(null);
  const picked = ref<string | null>(null);
  const refused = ref<LockRefusal | null>(null);
  const pending = ref(false);
  const history = shallowRef<T[][]>([]);
  const selectedId = computed(() => inputs.locks().find((lock) => lock.id === picked.value)?.id ?? null);

  let slop = 0;
  let dragged = false;
  let pause: ReturnType<typeof setTimeout> | undefined;
  /** Moves on when the session is reset, so a lock still on its way lands nowhere. */
  let session = 0;

  function cancel(): void {
    clearTimeout(pause);
    draft.value = null;
  }

  const on = computed<boolean>({
    get: () => active.value,
    set: (next) => {
      active.value = next;
      if (!next) cancel();
    },
  });

  function begin(point: Point, options: { tapSlopMetres: number }): void {
    if (!active.value || draft.value || pending.value) return;
    refused.value = null;
    slop = options.tapSlopMetres;
    dragged = false;
    draft.value = { raw: [point], fitted: null };
  }

  function to(point: Point): void {
    const current = draft.value;
    if (!current) return;
    const dx = point[0] - current.raw[0][0];
    const dy = point[1] - current.raw[0][1];
    if (Math.sqrt(dx * dx + dy * dy) >= slop) dragged = true;
    const next: LockDraft = { raw: [...current.raw, point], fitted: null };
    draft.value = next;
    clearTimeout(pause);
    pause = setTimeout(() => {
      draft.value = { ...next, fitted: ringFrom(next.raw, inputs.ring) };
    }, BRUSH_FIT_PAUSE_MS);
  }

  function apply(next: T[]): void {
    history.value = [...history.value, [...inputs.locks()]];
    inputs.commit(next);
  }

  async function lock(ring: Point[]): Promise<void> {
    const id = inputs.newId();
    const town = inputs.town();
    const asked = session;
    pending.value = true;
    try {
      const taken = await inputs.take(id, ring);
      if (asked !== session) return;
      if (inputs.town() !== town) {
        refused.value = "dropped";
        return;
      }
      if (!taken || inputs.isEmpty?.(taken)) {
        refused.value = "nothing";
        return;
      }
      const next = [...inputs.locks(), taken];
      if (!inputs.isWhole(taken) || !inputs.fits(next)) refused.value = "tooBig";
      else {
        apply(next);
        picked.value = id;
      }
    } catch {
      if (asked === session) refused.value = inputs.town() === town ? "failed" : "dropped";
    } finally {
      if (asked === session) pending.value = false;
    }
  }

  /** A tap picks the lock under it; a drag rings a part of the map. */
  function end(): void {
    const drawn = draft.value;
    if (!drawn) return;
    cancel();
    if (!dragged) {
      picked.value = lockAt(inputs.locks(), drawn.raw[0][0], drawn.raw[0][1], slop)?.id ?? null;
      return;
    }
    const ring = ringFrom(drawn.raw, inputs.ring);
    if (!ring) refused.value = "tooSmall";
    else if (inputs.locks().some((held) => ringsOverlap(held.ring, ring))) refused.value = "overlap";
    // A lock is taken from the recipe, so never while the DM is looking at an older picture of it.
    else if (!inputs.ready()) refused.value = "notDrawn";
    else void lock(ring);
  }

  function undo(): void {
    const previous = history.value[history.value.length - 1];
    if (!previous || pending.value) return;
    cancel();
    refused.value = null;
    history.value = history.value.slice(0, -1);
    inputs.commit(previous);
  }

  /** Takes the selected lock off. */
  function remove(): void {
    const id = selectedId.value;
    if (!id || pending.value) return;
    cancel();
    refused.value = null;
    apply(inputs.locks().filter((held) => held.id !== id));
    picked.value = null;
  }

  function reset(): void {
    session += 1;
    cancel();
    pending.value = false;
    history.value = [];
    picked.value = null;
    refused.value = null;
  }

  if (getCurrentScope()) onScopeDispose(cancel);

  return {
    on,
    draft,
    selectedId,
    refused,
    pending,
    canUndo: computed(() => history.value.length > 0),
    begin,
    to,
    end,
    cancel,
    undo,
    remove,
    reset,
  };
}

/** The same for every maker's lock: nothing it gives out names what a lock holds. */
export type MapLocks = ReturnType<typeof useMapLocks>;
