import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useQuery } from "@tanstack/vue-query";
import { supabase } from "@/lib/supabase";

/** Root key, so a rejected level-up can refresh every read of it. */
export const LEVEL_UP_SPELL_REQUIREMENTS_KEY = "levelUpSpellRequirements";

/**
 * What `apply_level_up` will be handed for the class row, derived the way the
 * server derives it from the wizard's payload. Null while not yet known.
 */
export interface LevelUpSpellRequirementArgs {
  memberId: string | null;
  className: string | null;
  /** The class row's levels AFTER this level-up. */
  newClassLevel: number | null;
  definitionKind: "system" | "custom" | null;
  definitionId: string | null;
  /** The subclass the row will hold after this level: the one picked now, else the held one. */
  subclassDefinitionId: string | null;
}

/** What the wizard knows of the level-up being built. */
export interface LevelUpRequirementInput {
  memberId: string;
  isAddingNewClass: boolean;
  /** The class being levelled: the one picked to add, else the existing row's. */
  className: string;
  /** The class row's levels after this level-up (`levelInChosenClass`). */
  levelInChosenClass: number;
  /** The definition of the class being added, or null while none is picked. */
  newClass: { kind: "system" | "custom"; id: string } | null;
  existingRow: { class_definition_kind: "system" | "custom"; class_definition_id: string; subclass_definition_id?: string | null } | null;
  /** A subclass is being chosen at this level (name and definition both set). */
  subclassBeingChosen: boolean;
  chosenSubclassDefinitionId: string;
}

/**
 * The arguments `apply_level_up` derives from the payload's class op
 * (`buildLevelUpPayload`): the definition from the op (add) or the held row
 * (update), the subclass from the op when it carries one, else the row's own.
 * Passing anything else makes the answer differ from what the server enforces.
 */
export function spellRequirementArgsFor(input: LevelUpRequirementInput): LevelUpSpellRequirementArgs {
  const definition = input.isAddingNewClass
    ? input.newClass
    : input.existingRow
      ? { kind: input.existingRow.class_definition_kind, id: input.existingRow.class_definition_id }
      : null;
  return {
    memberId: input.memberId || null,
    className: input.className || null,
    newClassLevel: input.className ? input.levelInChosenClass : null,
    definitionKind: definition?.kind ?? null,
    definitionId: definition?.id ?? null,
    // A new class row holds no subclass but the one chosen with it, whatever row was selected before.
    subclassDefinitionId: input.subclassBeingChosen
      ? input.chosenSubclassDefinitionId
      : input.isAddingNewClass ? null : (input.existingRow?.subclass_definition_id ?? null),
  };
}

export interface LevelUpSpellRequirements {
  spellCount: number;
  cantripCount: number;
}

async function fetchRequirements(args: LevelUpSpellRequirementArgs): Promise<LevelUpSpellRequirements> {
  if (!args.memberId || !args.className || args.newClassLevel === null) {
    throw new Error("level_up_spell_requirements needs a character, a class and a class level; enabled guarantees them");
  }
  const { data, error } = await supabase.rpc("level_up_spell_requirements", {
    p_member_id: args.memberId,
    p_class_name: args.className,
    p_new_class_level: args.newClassLevel,
    p_definition_kind: args.definitionKind ?? undefined,
    p_definition_id: args.definitionId ?? undefined,
    p_subclass_definition_id: args.subclassDefinitionId ?? undefined,
  });
  if (error) throw error;
  const row = data?.[0];
  if (!row) throw new Error("level_up_spell_requirements returned no row");
  return { spellCount: row.spell_count, cantripCount: row.cantrip_count };
}

/**
 * How many spells and cantrips this level-up must pick, read from the same
 * function `apply_level_up` holds the level to (#1287). Never cached: the
 * class tables behind it can change under an open tab, and a count the client
 * worked out for itself is what let the wizard and the server disagree.
 */
export function useLevelUpSpellRequirements(args: MaybeRefOrGetter<LevelUpSpellRequirementArgs>) {
  const query = useQuery({
    queryKey: computed(() => {
      const a = toValue(args);
      return [
        LEVEL_UP_SPELL_REQUIREMENTS_KEY,
        a.memberId, a.className, a.newClassLevel, a.definitionKind, a.definitionId, a.subclassDefinitionId,
      ] as const;
    }),
    queryFn: () => fetchRequirements(toValue(args)),
    enabled: () => {
      const a = toValue(args);
      return !!a.memberId && !!a.className && a.newClassLevel !== null;
    },
    staleTime: 0,
    // Asked again whenever the wizard opens or its choice changes, not each time the window regains focus: a
    // background re-ask would take Confirm away from a player who only looked a spell up in another tab.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  return {
    spellCount: computed(() => query.data.value?.spellCount ?? 0),
    cantripCount: computed(() => query.data.value?.cantripCount ?? 0),
    /** True only once the server has answered for the current arguments, and not while it is being asked again after a refused level. */
    isReady: computed(() => query.isSuccess.value && !query.isFetching.value),
    isLoading: computed(() => query.isPending.value || query.isFetching.value),
    error: computed(() => query.error.value),
  };
}
