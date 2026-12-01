import { computed, ref, watch, type Ref } from "vue";
import { useResource, useUpdatePartyMember } from "@/composables/party/useParty";
import type { PartyMember } from "@/types/party.types";
import type { Json } from "@/types/database.generated";

/** `party_members.class_choices`: a jsonb record the rules read by key. */
type ClassChoices = Record<string, Json | undefined>;
import { useWildshapeDruid } from "@/composables/player/useWildshapeDruid";
import { WILD_SHAPE_KEY, type UsesCost } from "@/rules/features/mechanics.types";
import { wildShapeLeft, wildShapePool } from "@/rules/features/wildShapePool";
import { restOf, type ResourcePool, type ResourcesUsed } from "@/rules/features/characterFeatures";
import { canPay, payCost, remainingUses, restoreUses, withToggle, type Remaining } from "@/rules/features/uses";

/**
 * Writes a character's feature uses and toggles (#976): the one place the
 * Features tab, the Actions list and the encounter runner spend Rage, Ki or
 * Channel Divinity, so two surfaces cannot disagree about what is left.
 *
 * What is spent is written by `use_resource`, which adds to the count on the
 * server, so two tabs spending at once both land. Locally the next value builds
 * on the last one this composable wrote until the character refetches with it,
 * so two quick taps spend two uses rather than writing the same "one more" twice.
 */
export function useFeatureUses(member: Ref<PartyMember>, pools: Ref<readonly ResourcePool[]>) {
  const { mutateAsync: updateMember, isPending: isUpdating } = useUpdatePartyMember();
  const { mutateAsync: useResourceCall, isPending: isSpending } = useResource();
  const isSaving = computed(() => isUpdating.value || isSpending.value);

  // Wild Shape is a pool a feature may spend, but its count is `wildshapes_used`
  // on the character (the Wild Shape tab's own write), not a `resources_used` entry.
  const druid = useWildshapeDruid(computed(() => member.value.id), () => member.value);
  const wildPool = computed(() => wildShapePool(druid.rules.value));
  const allPools = computed<readonly ResourcePool[]>(() => (wildPool.value ? [...pools.value, wildPool.value] : pools.value));
  const wildUsed = ref(member.value.wildshapes_used ?? 0);
  watch(() => member.value.wildshapes_used, next => { wildUsed.value = next ?? 0; });

  const used = ref<ResourcesUsed>(member.value.resources_used);
  const choices = ref<ClassChoices>(member.value.class_choices);
  watch(() => member.value.resources_used, next => { used.value = next; });
  watch(() => member.value.class_choices, next => { choices.value = next; });

  /**
   * Adds `by` to one pool's spent count on the server, with the toggle switched in the same call when given. The refs are
   * applied before the write so quick taps build on each other; a failed write puts the previous values back, otherwise the
   * sheet would show a spend the database never took. The error is rethrown so callers still toast. A pool with no maximum
   * (unlimited, or not held) has nothing to write.
   */
  async function writeUse(
    key: string,
    by: number,
    nextUsed: ResourcesUsed,
    toggle: { key: string; on: boolean } | null,
  ) {
    const pool = pools.value.find(p => p.key === key);
    if (!pool || pool.max === "unlimited") return;
    const entry = Object.hasOwn(used.value, key) ? used.value[key] : undefined;
    const previousUsed = used.value;
    const previousChoices = choices.value;
    used.value = nextUsed;
    if (toggle) choices.value = withToggle(choices.value, toggle.key, toggle.on);
    try {
      await useResourceCall({
        partyMemberId: member.value.id,
        key,
        by,
        max: pool.max,
        rest: entry ? entry.rest : restOf(pool.recharge),
        ...(pool.shortRestRegain === null ? {} : { shortRestRegain: pool.shortRestRegain }),
        ...(toggle ? { toggle: `${toggle.key}_active`, on: toggle.on } : {}),
      });
    } catch (e) {
      used.value = previousUsed;
      choices.value = previousChoices;
      throw e;
    }
  }

  async function writeChoices(nextChoices: ClassChoices) {
    const previous = choices.value;
    choices.value = nextChoices;
    try {
      await updateMember({ id: member.value.id, update: { class_choices: nextChoices } });
    } catch (e) {
      choices.value = previous;
      throw e;
    }
  }

  function remaining(key: string): Remaining {
    if (key === WILD_SHAPE_KEY) return wildPool.value ? wildShapeLeft(wildPool.value, wildUsed.value) : null;
    return remainingUses(used.value, pools.value, key);
  }

  function payable(cost: UsesCost | null): boolean {
    if (cost === null) return true;
    if (cost.key === WILD_SHAPE_KEY) {
      const left = remaining(cost.key);
      return left !== null && (left === "unlimited" || left >= cost.amount);
    }
    return canPay(used.value, pools.value, cost);
  }

  /** The spent Wild Shape count after paying `cost`; throws when it cannot be paid. */
  function wildUsedAfter(cost: UsesCost): number {
    if (!payable(cost)) throw new Error("No Wild Shape left");
    return wildPool.value?.max === "unlimited" ? wildUsed.value : wildUsed.value + cost.amount;
  }

  async function writeWildUsed(next: number) {
    const previous = wildUsed.value;
    wildUsed.value = next;
    try {
      await updateMember({ id: member.value.id, update: { wildshapes_used: next } });
    } catch (e) {
      wildUsed.value = previous;
      throw e;
    }
  }

  /** Spends a cost. Throws (and writes nothing) when it cannot be paid. */
  async function spend(cost: UsesCost) {
    if (cost.key === WILD_SHAPE_KEY) {
      await writeWildUsed(wildUsedAfter(cost));
      return;
    }
    await writeUse(cost.key, cost.amount, payCost(used.value, pools.value, cost), null);
  }

  async function restore(key: string, amount = 1) {
    if (key === WILD_SHAPE_KEY) {
      if (wildPool.value) await writeWildUsed(Math.max(0, wildUsed.value - amount));
      return;
    }
    const next = restoreUses(used.value, pools.value, key, amount);
    if (next !== used.value) await writeUse(key, -amount, next, null);
  }

  /** Switches a toggle. Switching it on pays its cost in the same write. */
  async function setToggle(key: string, on: boolean, cost: UsesCost | null) {
    if (on && cost && cost.key === WILD_SHAPE_KEY) {
      const nextUsed = wildUsedAfter(cost);
      const previousChoices = choices.value;
      const previousUsed = wildUsed.value;
      const nextChoices = withToggle(choices.value, key, on);
      choices.value = nextChoices;
      wildUsed.value = nextUsed;
      try {
        await updateMember({ id: member.value.id, update: { class_choices: nextChoices, wildshapes_used: nextUsed } });
      } catch (e) {
        choices.value = previousChoices;
        wildUsed.value = previousUsed;
        throw e;
      }
      return;
    }
    // The cost and the switch are one call, so a toggle cannot pay without switching or switch without paying. An unlimited
    // pool has nothing to pay, so that switch is a plain choices write.
    if (on && cost && remaining(cost.key) !== "unlimited") {
      await writeUse(cost.key, cost.amount, payCost(used.value, pools.value, cost), { key, on });
      return;
    }
    await writeChoices(withToggle(choices.value, key, on));
  }

  function isOn(key: string): boolean {
    return choices.value[`${key}_active`] === true;
  }

  return { remaining, payable, spend, restore, setToggle, isOn, isSaving, pools: allPools };
}
