import { getCurrentScope, hasInjectionContext, inject, onScopeDispose, provide, ref, shallowRef, type InjectionKey, type Ref } from "vue";
import type { TurnRun } from "@/composables/encounters/useFightCommands";
import { prefersReducedMotion, travelMs } from "@/lib/motion";
import type { ResolvedAction } from "@/rules/fight/fightState";
import type { RunCombatant } from "@/types/encounter.types";

/** The beat between the walk and the dice, and between the dice and the damage. */
export const PLAYBACK_BEAT_MS = 600;
/** How long each paced outcome stands alone before the next one shows. */
export const PLAYBACK_OUTCOME_MS = 700;
/** Outcomes beyond this many appear together with the last paced one. */
const PACED_OUTCOMES = 3;
/** A slide that never reports back (the layer is not mounted) is given its own travel time plus this much. */
const SLIDE_GRACE_MS = 300;
/** A cell is 64 px in the travel arithmetic of `lib/motion`. */
const CELL_PX = 64;

export type PlaybackStage = "idle" | "moving" | "rolling" | "landed";

/**
 * A server-played turn shown at a pace the table can follow (epic #1437 decision 6): the token slides, the dice show,
 * the damage lands, with a beat between each. Presentation only: by the time `play` is called the fight has already
 * adopted the turn, and nothing here is saved or sent. It only holds back what the screen *shows*.
 */
export interface TurnPlayback {
  stage: Readonly<Ref<PlaybackStage>>;
  /** The creature whose turn is being shown; null when idle. */
  actor: Readonly<Ref<string | null>>;
  /** The walk the token layer should slide along, while the move stage runs. */
  walk: Readonly<Ref<{ id: string; path: readonly { x: number; y: number }[] } | null>>;
  /** The outcomes that may be shown so far; all of them once landed. */
  shownOutcomes: Readonly<Ref<readonly ResolvedAction[]>>;
  /** Hit points to show instead of the real ones until the damage lands. */
  heldHp: Readonly<Ref<ReadonlyMap<string, number>>>;
  play(run: TurnRun, before: readonly RunCombatant[]): Promise<void>;
  /** The token layer's `onSlideEnd`. */
  slideEnded(instanceId: string): void;
  /** Releases everything at once. */
  skip(): void;
}

export const RUNNER_PLAYBACK: InjectionKey<TurnPlayback> = Symbol("runnerPlayback");

/** Who a resolved action may have hurt or healed. */
function affectedIds(outcome: ResolvedAction): string[] {
  switch (outcome.kind) {
    case "attack": return [outcome.targetId];
    case "save": return outcome.targets.map((t) => t.targetId);
    case "heal": return outcome.targets.map((t) => t.targetId);
    case "ongoing_damage": return [outcome.instanceId];
    default: return [];
  }
}

export function useTurnPlayback(options: { wait?: (ms: number) => Promise<void> } = {}): TurnPlayback {
  const wait = options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const stage = ref<PlaybackStage>("idle");
  const actor = ref<string | null>(null);
  const walk = shallowRef<{ id: string; path: readonly { x: number; y: number }[] } | null>(null);
  const shownOutcomes = shallowRef<readonly ResolvedAction[]>([]);
  const heldHp = shallowRef<ReadonlyMap<string, number>>(new Map());

  let generation = 0;
  /** Everything a running play is waiting on, so skip() can let it go at once. */
  const waiting = new Set<() => void>();
  let slideDone: { id: string; resolve: () => void } | null = null;

  /** Waits `ms`, or until skipped; either way the caller checks `alive()` afterwards. */
  function pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const release = () => { waiting.delete(release); resolve(); };
      waiting.add(release);
      void wait(ms).then(release);
    });
  }

  function skip(): void {
    generation += 1;
    if (stage.value === "idle") return;
    for (const release of waiting) release();
    slideDone = null;
    walk.value = null;
    heldHp.value = new Map();
    // Everything the turn did is on screen from here on.
    shownOutcomes.value = currentOutcomes;
    stage.value = "landed";
  }

  let currentOutcomes: readonly ResolvedAction[] = [];

  async function play(run: TurnRun, before: readonly RunCombatant[]): Promise<void> {
    skip();
    const mine = ++generation;
    const alive = () => generation === mine;
    const turn = run.turn;
    if (turn === null && run.outcomes.length === 0) return;

    currentOutcomes = run.outcomes;
    actor.value = turn?.instanceId ?? null;
    shownOutcomes.value = [];
    const hold = new Map<string, number>();
    const ids = new Set<string>(run.outcomes.flatMap(affectedIds));
    if (turn !== null) ids.add(turn.instanceId);
    for (const c of before) if (ids.has(c.instance_id)) hold.set(c.instance_id, c.hp);
    heldHp.value = hold;
    stage.value = "moving";

    const path = turn?.path;
    const moved = turn !== undefined && turn !== null && path !== undefined && path.length > 1 && !prefersReducedMotion();
    if (moved) {
      const id = turn.instanceId;
      walk.value = { id, path };
      await new Promise<void>((resolve) => {
        const release = () => { waiting.delete(release); slideDone = null; resolve(); };
        waiting.add(release);
        slideDone = { id, resolve: release };
        void wait(travelMs((path.length - 1) * CELL_PX) + SLIDE_GRACE_MS).then(release);
      });
      if (!alive()) return;
      walk.value = null;
      await pause(PLAYBACK_BEAT_MS);
      if (!alive()) return;
    }

    if (run.outcomes.length > 0) {
      stage.value = "rolling";
      for (let i = 0; i < Math.min(PACED_OUTCOMES, run.outcomes.length); i++) {
        shownOutcomes.value = run.outcomes.slice(0, i === PACED_OUTCOMES - 1 ? run.outcomes.length : i + 1);
        await pause(PLAYBACK_OUTCOME_MS);
        if (!alive()) return;
      }
      await pause(PLAYBACK_BEAT_MS);
      if (!alive()) return;
    }

    shownOutcomes.value = run.outcomes;
    heldHp.value = new Map();
    stage.value = "landed";
  }

  function slideEnded(instanceId: string): void {
    if (slideDone?.id === instanceId) slideDone.resolve();
  }

  // A screen that goes away mid-play must not leave a row on stale hit points.
  if (getCurrentScope()) onScopeDispose(skip);

  return { stage, actor, walk, shownOutcomes, heldHp, play, slideEnded, skip };
}

/** What an unprovided runner gets: nothing is ever held and every outcome is shown. */
function noopPlayback(): TurnPlayback {
  return {
    stage: ref<PlaybackStage>("idle"),
    actor: ref(null),
    walk: ref(null),
    shownOutcomes: ref([]),
    heldHp: ref<ReadonlyMap<string, number>>(new Map()),
    async play() {},
    slideEnded() {},
    skip() {},
  };
}

const NOOP = noopPlayback();

/** One playback for the runner, provided by whoever owns the screen; returns it for that owner's own use. */
export function provideTurnPlayback(options: { wait?: (ms: number) => Promise<void> } = {}): TurnPlayback {
  const playback = useTurnPlayback(options);
  provide(RUNNER_PLAYBACK, playback);
  return playback;
}

export function useInjectedTurnPlayback(): TurnPlayback {
  return (hasInjectionContext() ? inject(RUNNER_PLAYBACK, null) : null) ?? NOOP;
}
