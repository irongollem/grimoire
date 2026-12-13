import { ref } from "vue";
import { useConcentration } from "@/composables/party/useConcentration";
import { useHeroCondition } from "@/composables/party/useHeroCondition";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { HP_MAX_UNKNOWN, useHpMax } from "@/composables/party/useHpMax";
import { useToast } from "@/composables/useToast";
import { describeDamageOutcome } from "@/rules/dying";
import { heroDamage, heroHealing } from "@/rules/heroHp";
import type { PartyMember } from "@/types/party.types";

/**
 * Damage, healing and a condition on several heroes at once. Writes go one hero after another, and a hero whose write
 * fails is named at the end while the rest still get theirs.
 */
export function usePartyGroupActions() {
  const { mutateAsync: updateMember } = useUpdatePartyMember();
  const { hpFor, readyToWrite } = useHpMax();
  const { concentrationAfterDamage } = useConcentration();
  const { addHeroCondition } = useHeroCondition();
  const toast = useToast();
  const busy = ref(false);

  /** One action at a time: a second press while the dice are still out would hit twice. */
  async function act(work: () => Promise<void>): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    try {
      await work();
    } finally {
      busy.value = false;
    }
  }

  /** Runs `write` for each hero in turn and says who could not be written. */
  async function each(targets: readonly PartyMember[], write: (member: PartyMember) => Promise<void>): Promise<void> {
    const failed: string[] = [];
    for (const member of targets) {
      try {
        await write(member);
      } catch {
        failed.push(member.name);
      }
    }
    if (failed.length) toast.error(`Could not update ${failed.join(", ")}.`);
  }

  /** A hero in `savedIds` made the save and takes half, rounded down. No critical hits or resistances in bulk. */
  function damage(targets: readonly PartyMember[], hit: { amount: number; savedIds: readonly string[] }): Promise<void> {
    return act(async () => {
      if (!(await readyToWrite())) {
        toast.error(HP_MAX_UNKNOWN);
        return;
      }
      const wounded: { member: PartyMember; amount: number; hpLeft: number }[] = [];
      const news: string[] = [];
      await each(targets, async (member) => {
        const amount = hit.savedIds.includes(member.id) ? Math.floor(hit.amount / 2) : hit.amount;
        if (!amount) return;
        const { update, outcome, hpLeft } = heroDamage(member, hpFor(member).max, { amount });
        await updateMember({ id: member.id, update });
        wounded.push({ member, amount, hpLeft });
        const line = describeDamageOutcome(member.name, amount, outcome);
        if (line) news.push(line);
      });
      if (news.length) toast.info(news.join(" "));
      // After every write, and one at a time: each save is a roll the table is asked for.
      const unasked: string[] = [];
      for (const { member, amount, hpLeft } of wounded) {
        try {
          await concentrationAfterDamage(member, amount, hpLeft);
        } catch {
          unasked.push(member.name);
        }
      }
      if (unasked.length) toast.error(`Could not update concentration for ${unasked.join(", ")}.`);
    });
  }

  function heal(targets: readonly PartyMember[], amount: number): Promise<void> {
    return act(async () => {
      if (!(await readyToWrite())) {
        toast.error(HP_MAX_UNKNOWN);
        return;
      }
      const healed: string[] = [];
      const dead: string[] = [];
      await each(targets, async (member) => {
        const { update } = heroHealing(member, hpFor(member).max, amount);
        if (!update) {
          dead.push(member.name);
          return;
        }
        await updateMember({ id: member.id, update });
        healed.push(member.name);
      });
      const lines: string[] = [];
      if (healed.length) lines.push(`Healed ${healed.join(", ")} for ${amount}.`);
      if (dead.length) lines.push(`Healing cannot bring back the dead (${dead.join(", ")}). Use Revive.`);
      if (lines.length) toast.info(lines.join(" "));
    });
  }

  function condition(targets: readonly PartyMember[], name: string): Promise<void> {
    return act(() => each(targets, (member) => addHeroCondition(member, name)));
  }

  return { busy, damage, heal, condition };
}
