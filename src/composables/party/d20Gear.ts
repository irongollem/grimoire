import type { Ref } from "vue";
import { until } from "@vueuse/core";
import { gearEffects, wearingOf, type WornGear } from "@/rules/armorClass";
import type { D20Creature } from "@/rules/d20";
import type { BurdenLevel } from "@/lib/inventory/pack";

/** What a d20 asks of a creature's gear: its effects and what it wears (`D20Creature.items` and `.wearing`). */
export type D20Gear = Pick<D20Creature, "items" | "wearing" | "burden">;

/**
 * The gear half of a character's d20 (#911 wave 5b): what the worn items do (a Ring of Protection's bonus on a save, noisy
 * armour's Stealth disadvantage) and what the character wears (so an effect that asks about armour or a shield is judged true
 * to life). Every surface that rolls a d20 for a character builds it here, so the gear is counted exactly once and in one way.
 * `ready` is whether the inventory has loaded: until then an effect that asks what is worn is offered, not applied, and none
 * is judged on an empty wardrobe. A Wild Shape form wears nothing, so `shaped` leaves the gear out altogether.
 */
export function d20GearOf(gear: readonly WornGear[], opts: { ready: boolean; shaped: boolean; burden?: BurdenLevel | undefined }): D20Gear {
  // The pack is carried in any shape: the Encumbrance variant's burden is on the person, so a form keeps it (as it keeps a custom rule).
  const burden = opts.burden === undefined ? {} : { burden: opts.burden };
  if (opts.shaped) return burden;
  return { items: gearEffects(gear).effects, wearing: opts.ready ? wearingOf(gear) : "unknown", ...burden };
}

/** How long a roll waits for the gear to load before it is scored without it. */
const GEAR_WAIT_MS = 4000;

/**
 * Resolves once the worn gear is known (`useWornGear().isReady`), for a roll to wait on as it waits on the grants: one scored
 * before the inventory lands would miss a ring. A read that never lands (an error) must not hang the roll, so it waits a while and no longer.
 */
export async function gearSettled(isReady: Readonly<Ref<boolean>>): Promise<void> {
  if (isReady.value) return;
  await until(isReady).toBe(true, { timeout: GEAR_WAIT_MS });
}
