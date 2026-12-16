import { ref, computed, onScopeDispose, toValue, watch, type MaybeRefOrGetter } from "vue";
import { useEncounterRunStore } from "@/stores/encounterRun";
import { useParty } from "@/composables/party/useParty";
import { wholePartyAudience } from "@/lib/reveal";
import { useAutoDiscoverMonsters } from "@/composables/encounters/useDiscoveredMonsters";
import { useConcentration } from "@/composables/party/useConcentration";
import { useArmorClass } from "@/composables/party/useArmorClass";
import { useCombatantHpMax } from "@/composables/party/useHpMax";
import { boonArmorClass } from "@/rules/fight/boons";
import { attackedArmorClass, effectiveArmorClass } from "@/rules/fight/targeting";
import { applyDamage, displayTempHp as calcDisplayTempHp, formHpPools } from "@/rules/hitPoints";
import { describeDamageOutcome } from "@/rules/dying";
import { useToast } from "@/composables/useToast";
import { useInjectedTurnPlayback } from "@/composables/encounters/useTurnPlayback";
import { count } from "@/lib/usage/usageBuffer";
import type { RunCombatant, RevealState } from "@/types/encounter.types";

/**
 * A hit on one combatant, for a row's quick damage and for the hit on several at once. The fight takes it at once, so
 * several hits made in one synchronous loop join one batch; `concentrate` is the sheet's part (a save asked, or the
 * spell ended at 0 hit points), left for the caller to run when it is ready for a prompt.
 */
export function useCombatantDamage() {
  const store = useEncounterRunStore();
  const { data: partyList } = useParty();
  const { concentrationAfterDamage } = useConcentration();

  function damageCombatant(c: RunCombatant, amount: number, options: { critical?: boolean } = {}) {
    const member = c.party_member_id ? (partyList.value?.find((m) => m.id === c.party_member_id) ?? null) : null;
    const outcome = store.adjustHp(c.instance_id, -amount, { critical: options.critical ?? false });
    // Temp HP, then beast HP, soak damage before the character's own, so the REAL HP after this hit is worked out by
    // the same rules store.adjustHp applies, from the sheet as it was before it.
    const concentrate = async () => {
      if (!member?.concentration || amount <= 0) return;
      const pools = formHpPools(member, member.wildshape_state);
      await concentrationAfterDamage(member, amount, applyDamage(pools, amount).current_hp);
    };
    return { outcome, concentrate };
  }

  return { damageCombatant };
}

/**
 * Per-combatant logic for the encounter runner. Intended to be called once per
 * PlayRosterRow / card instance so each component owns its
 * own flash state, pending HP timer, and quick-amount field.
 */
export function useRunnerCombatant(getCombatant: MaybeRefOrGetter<RunCombatant>) {
  const store = useEncounterRunStore();
  const { data: partyList } = useParty();
  // Resolving a combatant needs everyone; discovery goes to who is playing.
  const { mutateAsync: autoDiscover } = useAutoDiscoverMonsters();
  const { damageCombatant } = useCombatantDamage();
  const { acFor } = useArmorClass();
  // A combatant's maximum is the one the fight holds (a character's seeded from its rules, or set by the DM), with its own conditions on it.
  const { maxOf, hpOf } = useCombatantHpMax();
  const toast = useToast();
  const playback = useInjectedTurnPlayback();

  const partyMap = computed(
    () => new Map(partyList.value?.map((m) => [m.id, m]) ?? []),
  );

  const combatant = computed(() => toValue(getCombatant));

  // ── Display derivations ───────────────────────────────────────────────────

  const wildshape = computed(() => {
    const c = combatant.value;
    if (c.type === "player")
      return partyMap.value.get(c.party_member_id ?? "")?.wildshape_state ?? undefined;
    return c.wildshape;
  });

  /** Hit points a server-played turn has not yet "landed" (the only HP read that is held; see `useTurnPlayback`). */
  const heldHp = computed((): number | undefined => {
    const c = combatant.value;
    return c.wildshape ? undefined : playback.heldHp.value.get(c.instance_id);
  });

  const displayHp = computed((): number => {
    const c = combatant.value;
    if (heldHp.value !== undefined) return heldHp.value;
    if (c.type === "player") {
      const m = partyMap.value.get(c.party_member_id ?? "");
      if (m) return m.wildshape_state?.beast_hp ?? hpOf({ hp: m.current_hp, max_hp: c.max_hp, conditions: c.conditions }).hp;
    }
    return c.wildshape?.beast_hp ?? c.hp;
  });

  const displayMaxHp = computed((): number => {
    const c = combatant.value;
    if (c.type === "player") {
      const m = partyMap.value.get(c.party_member_id ?? "");
      if (m) return m.wildshape_state?.beast_max_hp ?? maxOf(c);
    }
    return c.wildshape?.beast_max_hp ?? maxOf(c);
  });

  // Temp HP survives Wild Shape and is spent before the beast's HP, so it is
  // shown in both forms. For players the party row is the authority — the player
  // can grant themselves temp HP on their own sheet mid-encounter.
  const displayTempHp = computed((): number => calcDisplayTempHp(combatant.value, partyMap.value));

  const displayAc = computed((): string => {
    const c = combatant.value;
    const m = c.type === "player" ? partyMap.value.get(c.party_member_id ?? "") : undefined;
    const sheet = m ? { ac: acFor(m, c.conditions), beastAc: m.wildshape_state?.beast_ac ?? null } : undefined;
    // A printed AC (a monster's, a Wild Shape form's) takes a boon on top: show the number attacks are rolled against, else the printed text as it reads.
    if (boonArmorClass(c.conditions) !== 0) {
      const attacked = attackedArmorClass(c, sheet);
      if (attacked !== null) return String(attacked);
    }
    return effectiveArmorClass(c, sheet);
  });

  function combatantInitials(): string {
    return combatant.value.name
      .split(" ")
      .slice(0, 2)
      .map((w) => w[0] ?? "")
      .join("")
      .toUpperCase();
  }

  function factionColor(): string {
    return store.factions.find((f) => f.id === combatant.value.faction_id)?.color ?? "#3D3D3D";
  }

  /** The reveal chip's colour: grey hidden, amber unseen, green revealed. */
  function revealTone(state: RevealState | undefined): "neutral" | "caution" | "success" {
    if (state === "revealed") return "success";
    if (state === "unseen") return "caution";
    return "neutral";
  }

  function revealBtnTitle(state: RevealState | undefined): string {
    if (state === "revealed") return "Revealed. Click to hide";
    if (state === "unseen") return "Unseen. Click to reveal";
    return "Hidden. Click to show slot";
  }

  // ── Flash overlay ─────────────────────────────────────────────────────────

  const flashInfo = ref<{ delta: number; id: number } | undefined>(undefined);

  function showFlash(delta: number) {
    flashInfo.value = { delta, id: Date.now() };
  }

  // The damage lands: the flash fires when the hold lets go, not when the turn was adopted.
  watch(heldHp, (now, was) => {
    if (now !== undefined || was === undefined) return;
    const delta = displayHp.value - was;
    if (delta !== 0) showFlash(delta);
  });

  function clearFlash() {
    flashInfo.value = undefined;
  }

  // ── HP management ─────────────────────────────────────────────────────────

  // A run of +/- taps lands as one write. The taps belong to the combatant they
  // were made on: one sheet serves every combatant on a phone, so the target is
  // captured with the first tap and a switch to another combatant settles the
  // run first, rather than applying it to whoever is shown when the timer fires.
  let pendingDelta = 0;
  let pendingId: string | undefined;
  let pendingTimer: ReturnType<typeof setTimeout> | undefined;

  function settlePending() {
    playback.skip();
    if (pendingTimer) clearTimeout(pendingTimer);
    if (pendingId !== undefined && pendingDelta !== 0) {
      store.adjustHp(pendingId, pendingDelta);
      count("action", pendingDelta < 0 ? "damage" : "heal");
      if (pendingId === combatant.value.instance_id) showFlash(pendingDelta);
    }
    pendingDelta = 0;
    pendingId = undefined;
    pendingTimer = undefined;
  }

  function handleAdjustHp(delta: number) {
    playback.skip();
    const id = combatant.value.instance_id;
    if (pendingId !== undefined && pendingId !== id) settlePending();
    pendingId = id;
    pendingDelta += delta;
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(settlePending, 500);
  }

  onScopeDispose(() => {
    if (pendingTimer) settlePending();
  });

  /** The HP field commits on blur. A field left blank means "never mind", not 0 HP. */
  function handleSetHp(raw: string | number) {
    if (raw === "") return;
    const newHp = Number(raw);
    if (!Number.isFinite(newHp) || newHp < 0) return;
    playback.skip();
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = undefined;
      pendingDelta = 0;
      pendingId = undefined;
    }
    const delta = newHp - displayHp.value;
    store.setHp(combatant.value.instance_id, newHp);
    if (delta !== 0) showFlash(delta);
  }

  function handleSetMaxHp(newMax: number) {
    if (!Number.isFinite(newMax) || newMax < 1) return;
    store.setMaxHp(combatant.value.instance_id, newMax);
  }

  // ── Quick HP ──────────────────────────────────────────────────────────────

  const quickAmount = ref<number | null>(null);

  /** "Critical hit" on the quick damage: a hit on a character at 0 HP is two
   *  failed death saves instead of one (2014 and 2024 alike), so the toggle only
   *  exists where it can matter, a party member who is already down. */
  const quickCritical = ref(false);

  // An amount typed for one combatant is not meant for the next one opened.
  watch(() => combatant.value.instance_id, () => {
    if (pendingTimer) settlePending();
    quickAmount.value = null;
    quickCritical.value = false;
  });
  const canCrit = computed(() => {
    const c = combatant.value;
    return c.type === "player" && !!c.party_member_id && c.hp <= 0;
  });

  async function quickDamage() {
    const amt = quickAmount.value;
    if (!amt) return;
    playback.skip();
    const c = combatant.value;
    const { outcome, concentrate } = damageCombatant(c, amt, { critical: canCrit.value && quickCritical.value });
    count("action", "damage");
    showFlash(-amt);
    quickAmount.value = null;
    quickCritical.value = false;
    const message = describeDamageOutcome(c.name, amt, outcome);
    if (message) toast.info(message);
    await concentrate();
  }

  function quickHeal() {
    const amt = quickAmount.value;
    if (!amt) return;
    playback.skip();
    const c = combatant.value;
    const outcome = store.adjustHp(c.instance_id, amt);
    if (outcome !== "healing-refused-dead") count("action", "heal");
    if (outcome === "healing-refused-dead") {
      toast.info(`${c.name} is dead. Healing cannot bring them back. Revive them from the party tracker.`);
    } else {
      showFlash(amt);
    }
    quickAmount.value = null;
  }

  function quickTemp() {
    const amt = quickAmount.value;
    if (!amt) return;
    playback.skip();
    store.setTempHp(combatant.value.instance_id, amt);
    quickAmount.value = null;
  }

  // ── Reveal ────────────────────────────────────────────────────────────────

  async function handleCycleReveal() {
    const c = combatant.value;
    store.cycleRevealState(c.instance_id);
    const updated = store.sortedCombatants.find((x) => x.instance_id === c.instance_id);
    if (updated?.reveal_state !== "revealed" || !updated.monster_id) return;
    const monstersToDiscover = store.availableMonsters.filter((m) => m.id === updated.monster_id);
    if (monstersToDiscover.length) {
      void autoDiscover({ monsters: monstersToDiscover, audience: wholePartyAudience() });
    }
  }

  return {
    wildshape,
    displayHp,
    displayMaxHp,
    displayTempHp,
    displayAc,
    combatantInitials,
    factionColor,
    revealTone,
    revealBtnTitle,
    flashInfo,
    clearFlash,
    handleAdjustHp,
    handleSetHp,
    handleSetMaxHp,
    quickAmount,
    quickCritical,
    canCrit,
    quickDamage,
    quickHeal,
    quickTemp,
    handleCycleReveal,
  };
}
