import { computed, ref, watch } from "vue";
import { useBulkSelection } from "@/composables/useBulkSelection";
import { useCombatantDamage } from "@/composables/encounters/useRunnerCombatant";
import { useCombatantConditions } from "@/composables/encounters/useRunnerConditions";
import { useToast } from "@/composables/useToast";
import { EXHAUSTION, getExhaustionLevel, hasCondition, setExhaustionLevel } from "@/rules/conditions";
import { describeDamageOutcome } from "@/rules/dying";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";

/**
 * Picking several combatants in the runner and acting on all of them (#1437). The pick is its own thing, apart from the
 * one combatant whose panel is open. Every action writes to the fight in one synchronous loop, so it reaches the server
 * as one batch; what a character's sheet then asks (concentration) comes after, one at a time.
 */
export function useRunnerGroupActions() {
  const store = useEncounterRunStore();
  const toast = useToast();
  const { damageCombatant } = useCombatantDamage();
  const { conditionsOf, applyConditionTo } = useCombatantConditions();
  const selection = useBulkSelection();
  const busy = ref(false);

  const picked = computed(() => store.sortedCombatants.filter((c) => selection.isSelected(c.instance_id)));
  const targets = computed(() => picked.value.map((c) => ({ id: c.instance_id, name: c.name })));

  // A combatant who leaves the fight leaves the pick with them.
  watch(
    () => store.sortedCombatants.map((c) => c.instance_id),
    (ids) => {
      selection.pruneTo(ids);
    },
  );

  /** One action at a time: a second press while the saves are still being asked would hit twice. */
  async function act(work: () => Promise<void>): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    try {
      await work();
    } finally {
      busy.value = false;
    }
  }

  async function settle(owed: { name: string; write: () => Promise<void> }[]): Promise<void> {
    const failed: string[] = [];
    for (const { name, write } of owed) {
      try {
        await write();
      } catch {
        failed.push(name);
      }
    }
    if (failed.length) toast.error(`Could not update concentration for ${failed.join(", ")}.`);
  }

  /** Whoever is in `savedIds` made the save and takes half, rounded down. No critical hits or resistances in bulk. */
  function damage(hit: { amount: number; savedIds: readonly string[] }): Promise<void> {
    return act(async () => {
      const news: string[] = [];
      const owed: { name: string; write: () => Promise<void> }[] = [];
      for (const c of picked.value) {
        const amount = hit.savedIds.includes(c.instance_id) ? Math.floor(hit.amount / 2) : hit.amount;
        if (!amount) continue;
        const { outcome, concentrate } = damageCombatant(c, amount);
        owed.push({ name: c.name, write: concentrate });
        const line = describeDamageOutcome(c.name, amount, outcome);
        if (line) news.push(line);
      }
      if (news.length) toast.info(news.join(" "));
      await settle(owed);
    });
  }

  function heal(amount: number): Promise<void> {
    return act(async () => {
      const healed: string[] = [];
      const dead: string[] = [];
      for (const c of picked.value) {
        const refused = store.adjustHp(c.instance_id, amount) === "healing-refused-dead";
        (refused ? dead : healed).push(c.name);
      }
      const lines: string[] = [];
      if (healed.length) lines.push(`Healed ${healed.join(", ")} for ${amount}.`);
      if (dead.length) lines.push(`Healing cannot bring back the dead (${dead.join(", ")}). Revive them from the party tracker.`);
      if (lines.length) toast.info(lines.join(" "));
    });
  }

  /** Adds the condition. One already there is left as it is (its source and end stay), except Exhaustion, which gains a level. */
  function give(c: RunCombatant, name: string): (() => Promise<void>) | null {
    const conditions = conditionsOf(c);
    if (name === EXHAUSTION) {
      store.setConditions(c.instance_id, setExhaustionLevel(conditions, getExhaustionLevel(conditions) + 1));
      return null;
    }
    return hasCondition(conditions, name) ? null : applyConditionTo(c, { name });
  }

  function condition(name: string): Promise<void> {
    return act(async () => {
      const owed: { name: string; write: () => Promise<void> }[] = [];
      for (const c of picked.value) {
        const write = give(c, name);
        if (write) owed.push({ name: c.name, write });
      }
      await settle(owed);
    });
  }

  return { selection, targets, busy, damage, heal, condition };
}
