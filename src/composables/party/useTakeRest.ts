import { effectScope, getCurrentInstance, nextTick } from "vue";
import { useQueryClient } from "@tanstack/vue-query";
import { HP_MAX_UNKNOWN, useMemberHpMax } from "@/composables/party/useHpMax";
import { useTakeSpellcastingRest, useUpdatePartyMember } from "@/composables/party/useParty";
import { useOptionalRules, isRuleEffectivelyEnabled } from "@/composables/rules/useOptionalRules";
import { parseItemsRecharged, type ItemRecharged } from "@/rules/items/itemRules";
import { withoutCondition } from "@/rules/conditions";
import { isDeadHero } from "@/rules/heroHp";
import { restSheetUpdate } from "@/rules/rest/restSheetUpdate";
import { wildShapeRulesFor } from "@/rules/wildshape";
import { useCampaignStore } from "@/stores/campaign";
import type { PartyMember, PartyMemberUpdate } from "@/types/party.types";
import { count } from "@/lib/usage/usageBuffer";

export type RestOutcome =
  | { status: "rested"; recharged: ItemRecharged[] }
  /** The rest is taken: never retry it, taking it again would tick every tracker twice. */
  | { status: "sheet-not-saved"; recharged: ItemRecharged[]; error: unknown }
  /** Nothing happened; safe to retry. */
  | { status: "rest-refused"; error: unknown };

export interface RestSpend {
  /** Hit dice rolled, by class row id. */
  hitDice: Record<string, number>;
  healing: number | "full";
}

type HpPool = ReturnType<typeof useMemberHpMax>;

/**
 * One hero's rest: the server's part, then the row's part and the hit points. `sheet` is the hero a sheet is about, so its
 * features are read in that screen's own scope; without it (a DM resting the party) they are read per hero when needed.
 */
export function useTakeRest(sheet?: () => PartyMember) {
  const app = getCurrentInstance()?.appContext.app;
  if (!app) throw new Error("useTakeRest must be called while a component is being set up");
  const queryClient = useQueryClient();
  const campaign = useCampaignStore();
  const rules = useOptionalRules();
  const { mutateAsync: takeSpellcastingRest } = useTakeSpellcastingRest();
  const { mutateAsync: updateMember } = useUpdatePartyMember();
  const own = sheet ? { id: () => sheet().id, pool: useMemberHpMax(sheet) } : null;

  /** The hero as the party was last read: a rest ticks trackers, which can move the maximum. */
  function latest(member: PartyMember): PartyMember {
    for (const [, rows] of queryClient.getQueriesData<PartyMember[]>({ queryKey: ["party"] })) {
      const row = Array.isArray(rows) ? rows.find((r) => r.id === member.id) : undefined;
      if (row) return row;
    }
    return member;
  }

  /** The hit points the rest leaves, from the maximum it leaves. */
  async function healedFrom(pool: HpPool, update: PartyMemberUpdate, healing: number | "full"): Promise<number> {
    if (!(await pool.readyToWrite())) throw new Error(HP_MAX_UNKNOWN);
    const hp = pool.hpWith(update.conditions ?? undefined);
    return healing === "full" ? hp.max : Math.min(hp.max, hp.current + healing);
  }

  async function healedHp(member: PartyMember, update: PartyMemberUpdate, healing: number | "full"): Promise<number | null> {
    if (healing === 0) return null;
    await nextTick();
    if (own && own.id() === member.id) return healedFrom(own.pool, update, healing);
    const scope = effectScope(true);
    try {
      const pool = app!.runWithContext(() => scope.run(() => useMemberHpMax(() => latest(member))))!;
      return await healedFrom(pool, update, healing);
    } finally {
      scope.stop();
    }
  }

  /** No dice: a short rest heals nothing, and so does a long one under Slow Natural Healing. */
  async function withoutDice(rest: "short" | "long"): Promise<RestSpend> {
    if (rest === "short") return { hitDice: {}, healing: 0 };
    if (campaign.activeCampaignId && rules.data.value === undefined) await rules.suspense();
    if (campaign.activeCampaignId && rules.data.value === undefined) throw new Error("The table's rules have not loaded. Try again.");
    return { hitDice: {}, healing: isRuleEffectivelyEnabled(rules.data.value, "slow_natural_healing") ? 0 : "full" };
  }

  /** `onlyIfCalled`: this rest answers the DM's call, so the server refuses it when the call was already answered or cancelled. */
  async function takeRest(
    member: PartyMember,
    rest: "short" | "long",
    spend?: RestSpend,
    { onlyIfCalled = false }: { onlyIfCalled?: boolean } = {},
  ): Promise<RestOutcome> {
    // Every rest goes through here, so this is where the dead are refused: a rest would give them hit points and clear the saves.
    if (isDeadHero(member)) return { status: "rest-refused", error: new Error(`${member.name} is dead. Only Revive brings them back.`) };
    let recharged: ItemRecharged[];
    let used: RestSpend;
    try {
      used = spend ?? (await withoutDice(rest));
      // The rest comes first: it spends the hit dice and refuses what is not there, and the healing they rolled is written only
      // once it has succeeded (a refused die must not still heal).
      recharged = parseItemsRecharged(await takeSpellcastingRest({ partyMemberId: member.id, rest, hitDice: used.hitDice, onlyIfCalled }));
    } catch (error) {
      return { status: "rest-refused", error };
    }
    try {
      // How much a short rest gives back depends only on the character's own edition.
      const update = restSheetUpdate(member, rest, wildShapeRulesFor(null, [], member.ruleset));
      const current_hp = await healedHp(member, update, used.healing);
      // Healing from 0 wakes a hero, as it does everywhere else: the dying saves and Unconscious go with it.
      if (current_hp !== null && current_hp > 0 && member.current_hp <= 0) {
        update.death_save_successes = 0;
        update.death_save_failures = 0;
        update.conditions = withoutCondition(update.conditions ?? member.conditions, "Unconscious");
      }
      await updateMember({ id: member.id, update: current_hp === null ? update : { ...update, current_hp } });
    } catch (error) {
      return { status: "sheet-not-saved", recharged, error };
    }
    count("action", rest === "short" ? "rest_short" : "rest_long");
    return { status: "rested", recharged };
  }

  return { takeRest };
}
