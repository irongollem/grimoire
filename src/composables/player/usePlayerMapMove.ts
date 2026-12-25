// The phone battle map's own turn and move (#1125 decision 14): whose turn it is for the header, the character's speed
// and feet used, and the tap-a-token-then-a-square plan with its confirm. The view wires the map to it.
import { computed, ref, toValue, type ComputedRef, type MaybeRefOrGetter, type Ref } from "vue";
import { useCombatantSpeeds } from "@/composables/encounters/useCombatantSpeeds";
import type { PathLine } from "@/components/encounters/play/PlayMovePath.vue";
import { actsBefore, ownChoice, type OwnChoice, type OwnGround } from "@/components/player/playerMapMove";
import { liveState, updateCombatantPosition } from "@/composables/encounters/useEncounterLive";
import { usePlayerMonstersByIds } from "@/composables/monsters/usePlayerMonstersByIds";
import { useParty } from "@/composables/party/useParty";
import { useToast } from "@/composables/useToast";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import type { MapGrid } from "@/lib/battlemap/imageGrid";
import { snapAnchor, type Cell } from "@/lib/battlemap/movement";
import { occludersOf } from "@/lib/battlemap/occlusion";
import type { ZoneGround } from "@/lib/battlemap/terrainZones";
import { combatantFootprint } from "@/lib/battlemap/tokenFootprint";
import { sortCombatantsByInitiative } from "@/rules/combatantSort";
import { isHostileTo } from "@/rules/fight/sides";
import { hiddenFromPlayers } from "@/rules/fight/stances";
import type { ReachCreature } from "@/rules/fight/terrain/reach";
import { gridBounds, nothingDrawn, sizeOfFootprint, walkReach, walkTerrain, type WalkGround } from "@/rules/fight/terrain/walk";
import { DEFAULT_FACTIONS, type RunCombatant } from "@/types/encounter.types";
import type { MapLive, MapLiveDoorState } from "@/types/mapLive.types";
import type { Monster } from "@/types/monster.types";

export function usePlayerMapMove(
  ownInstanceId: ComputedRef<string | null>,
  activeInstanceId: Ref<string | null>,
  /** What this player's screen shows: the drawing and its doors, and the tokens drawn on it. */
  surroundings: {
    live: MaybeRefOrGetter<MapLive | null>;
    doorStates: MaybeRefOrGetter<readonly MapLiveDoorState[]>;
    grid: MaybeRefOrGetter<MapGrid | null>;
    seen: MaybeRefOrGetter<readonly RunCombatant[]>;
    /** Difficult (#1480) and impassable (#1482) squares the party has seen. */
    zones: MaybeRefOrGetter<ZoneGround>;
  },
) {
  const toast = useToast();
  const { ruleset } = useTableRuleset();
  const { data: party } = useParty();
  async function onOwnTokenMoved(instanceId: string, position: { x: number; y: number }) {
    if (!liveState.value) return;
    if (instanceId !== ownInstanceId.value) return;
    try {
      await updateCombatantPosition(liveState.value.id, instanceId, position);
    } catch (e) {
      // No slide follows a move that did not happen, so nothing else would drop the way it was to take.
      ownWalk.value = null;
      toast.error(toast.fromError(e, "Couldn't move your token."));
    }
  }

  // ── Turn and header ─────────────────────────────────────────────────────────
  const ownCombatant = computed(() => liveState.value?.combatants_live?.find((c) => c.instance_id === ownInstanceId.value) ?? null);
  // Only while shaped: the form's block is the one stat block the phone needs, for the beast's speed. No form, no request.
  // Read the player's way (`monsters` is the DM's table); a form whose stat block the DM keeps hidden has no known speed.
  const { data: forms } = usePlayerMonstersByIds(() => (ownCombatant.value?.wildshape ? [ownCombatant.value.wildshape.monster_id] : []));
  const { walkingFeetOf } = useCombatantSpeeds({ members: () => party.value ?? [], monsters: () => [...forms.value.values()].filter((m): m is Monster => m.stat_block !== null), npcs: () => [] });
  const isMyTurn = computed(() => ownInstanceId.value !== null && activeInstanceId.value === ownInstanceId.value);
  const activeCombatant = computed(() => liveState.value?.combatants_live?.find((c) => c.instance_id === activeInstanceId.value) ?? null);
  const ownSpeed = computed(() => (ownCombatant.value ? walkingFeetOf(ownCombatant.value) : null));
  const ownUsedFeet = computed(() => (isMyTurn.value ? (ownCombatant.value?.movement_used ?? 0) : 0));

  const turnTitle = computed(() => {
    if (isMyTurn.value) return "Your turn";
    return activeCombatant.value && (activeCombatant.value.reveal_state ?? "revealed") === "revealed"
      ? `${activeCombatant.value.name}'s turn`
      : "Waiting for your turn";
  });
  const turnSubtitle = computed(() => {
    const round = liveState.value ? `Round ${liveState.value.current_round}` : null;
    if (isMyTurn.value) {
      if (ownSpeed.value === null) return round;
      return `${round} · ${Math.max(0, ownSpeed.value - ownUsedFeet.value)} ft to move`;
    }
    const list = liveState.value?.combatants_live;
    const before = list && ownInstanceId.value ? actsBefore(sortCombatantsByInitiative(list), ownInstanceId.value) : null;
    return before ? `You're after the ${before}` : round;
  });
  const turnPortraitUrl = computed(() => ownCombatant.value?.portrait_url ?? null);
  const ownHp = computed(() => (ownCombatant.value ? { current: ownCombatant.value.hp, max: ownCombatant.value.max_hp } : null));

  // ── Moving: tap your token, then a square ───────────────────────────────────
  const picked = ref(false);
  const pickedSet = computed<ReadonlySet<string> | null>(() => (picked.value && ownInstanceId.value ? new Set([ownInstanceId.value]) : null));
  const target = ref<Cell | null>(null);
  const dragTo = ref<Cell | null>(null);
  const moving = ref(false);

  const ownFootprint = computed(() => (ownCombatant.value ? combatantFootprint(ownCombatant.value) : 1));

  // The ground under a move, from the player's own snapshot (#1479) and the zones the party has seen (#1480, #1482).
  const walkGround = computed<WalkGround | null>(() => {
    const live = toValue(surroundings.live);
    const grid = toValue(surroundings.grid);
    if (!grid) return null;
    const occluders = live ? occludersOf(live, toValue(surroundings.doorStates)) : null;
    return { occluders, bounds: gridBounds(grid), ...toValue(surroundings.zones) };
  });
  // Only a creature the player sees and is shown by name bends their path: a "???" silhouette does not.
  const others = computed<ReachCreature[]>(() => {
    const me = ownCombatant.value;
    if (!me) return [];
    return toValue(surroundings.seen).flatMap((c) => {
      if (c.instance_id === me.instance_id || !c.position || c.hp <= 0) return [];
      if ((c.reveal_state ?? "revealed") !== "revealed" || hiddenFromPlayers(c)) return [];
      const footprint = combatantFootprint(c);
      // The player's screen is not told the fight's factions, so the default sides are what it has to go by.
      return [{ anchor: c.position, footprint, size: sizeOfFootprint(footprint), hostile: isHostileTo(me, c, DEFAULT_FACTIONS), incapacitated: false }];
    });
  });
  const ground = computed<OwnGround | null>(() => {
    const walk = walkGround.value;
    const from = ownCombatant.value?.position;
    if (!walk || !from) return null;
    const mover = { anchor: from, footprint: ownFootprint.value, size: sizeOfFootprint(ownFootprint.value) };
    // Far enough to go the long way through every square of the map.
    const budgetFeet = (walk.bounds.maxX + 1) * (walk.bounds.maxY + 1) * 10;
    const search = (past: readonly ReachCreature[]) => walkReach({ mover, budgetFeet, ground: walk, others: past, ruleset: ruleset.value });
    // The search past everyone is kept, so a drag does not run it again at every square.
    const pastAll = computed(() => search(others.value));
    return {
      drawn: !nothingDrawn(walk.occluders) || toValue(surroundings.zones).impassable.size > 0,
      terrain: walkTerrain(walk),
      mover,
      others: others.value,
      ruleset: ruleset.value,
      reach: (past) => (past.length === others.value.length ? pastAll.value : search(past)),
    };
  });

  function choiceFor(to: Cell | null): OwnChoice | null {
    const from = ownCombatant.value?.position;
    if (!to || !from || !ownInstanceId.value) return null;
    return ownChoice({
      instanceId: ownInstanceId.value,
      from,
      footprint: ownFootprint.value,
      to,
      speed: ownSpeed.value,
      usedFeet: ownUsedFeet.value,
      ground: ground.value,
    });
  }
  // `target` is the pointer's place in cells, so the snap happens here, the same rounding a drag uses.
  const pending = computed(() => choiceFor(target.value ? snapAnchor(target.value, ownFootprint.value) : null));
  const dragging = computed(() => choiceFor(dragTo.value));
  const pathLines = computed<PathLine[]>(() => {
    const m = pending.value ?? dragging.value;
    const move = m?.walk ?? m?.straight;
    return move ? [move.line] : [];
  });

  // The way this screen's own token just walked round, so it slides along it and not through the wall.
  const ownWalk = ref<Cell[] | null>(null);
  function endOwnWalk(instanceId: string) {
    if (instanceId === ownInstanceId.value) ownWalk.value = null;
  }

  function onOwnTokenTapped(instanceId: string) {
    if (instanceId !== ownInstanceId.value) return;
    picked.value = true;
  }
  function onOwnTokenDragPreview(instanceId: string, to: Cell | null) {
    dragTo.value = instanceId === ownInstanceId.value ? to : null;
  }

  /** A dropped token moves where the way is open; with something in the way it goes back and the sheet asks. */
  function onOwnTokenDropped(instanceId: string, position: Cell): boolean {
    if (instanceId !== ownInstanceId.value) return false;
    ownWalk.value = null;
    if (choiceFor(position)?.straight) {
      const mid = ownFootprint.value / 2;
      picked.value = true;
      target.value = { x: position.x + mid, y: position.y + mid };
      return false;
    }
    cancelMove();
    void onOwnTokenMoved(instanceId, position);
    return true;
  }

  function cancelMove() {
    target.value = null;
    picked.value = false;
  }

  async function confirmMove(way: keyof OwnChoice) {
    const move = pending.value?.[way];
    if (!move || !ownInstanceId.value) return;
    moving.value = true;
    ownWalk.value = way === "walk" ? [move.plan.from, ...move.plan.steps.map((s) => s.to)] : null;
    try {
      await onOwnTokenMoved(ownInstanceId.value, move.plan.to);
    } finally {
      moving.value = false;
      cancelMove();
    }
  }

  return {
    ownCombatant, isMyTurn, activeCombatant, turnTitle, turnSubtitle, turnPortraitUrl, ownHp,
    picked, pickedSet, target, moving, pending, pathLines, ownWalk, endOwnWalk,
    onOwnTokenDropped, onOwnTokenTapped, onOwnTokenDragPreview, cancelMove, confirmMove,
  };
}
