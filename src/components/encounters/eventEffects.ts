import { describePassive } from "@/components/features/mechanics/passiveKinds";
import { SAVE_STATS } from "@/rules/characterCreation";
import { parsePassive } from "@/rules/features/parsePassive";
import type { AbilityKey, PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type { EventAction, EventSave, EventTargets } from "@/types/encounter.types";

/** The editor's working copy of an "effect" action: a save is on while `saveAbility` is an ability, off while it is "". */
export interface EffectDraft {
  targets: EventTargets;
  saveAbility: AbilityKey | "";
  saveDc: number;
  effects: PassiveEffect[];
}


export const TARGET_LABELS: Record<EventTargets, string> = { everyone: "Everyone", party: "The party", enemies: "The enemies" };

const abilityName = (key: AbilityKey): string => SAVE_STATS.find((s) => s.key === key)?.label ?? key;

/** What the editor shows for an existing effect action: the draft to edit. */
export function draftOfEffect(action: Extract<EventAction, { type: "effect" }>): EffectDraft {
  return {
    targets: action.targets,
    saveAbility: action.save === null ? "" : action.save.ability,
    saveDc: action.save === null ? 13 : action.save.dc,
    effects: [...action.effects],
  };
}

/** The first thing wrong with the draft, worded for the DM, or null when it all reads. Same strict parser the app reads the effects back with. */
export function eventEffectsError(name: string, draft: Pick<EffectDraft, "effects" | "saveAbility" | "saveDc">): string | null {
  const { effects } = draft;
  if (effects.length === 0) return "Put at least one rule on the creatures.";
  // A cleared number field holds "", which no save can be judged against.
  if (draft.saveAbility !== "" && !(Number.isInteger(draft.saveDc) && draft.saveDc >= 1 && draft.saveDc <= 30)) return "Give the save a DC from 1 to 30.";
  const errors: string[] = [];
  parsePassive(effects, errors, "effects");
  if (errors.length === 0) return null;
  const who = name.trim() === "" ? "This event" : `"${name.trim()}"`;
  return `${who} has an effect that is not finished: ${errors[0]}.`;
}

export function effectActionOf(draft: EffectDraft): Extract<EventAction, { type: "effect" }> {
  const save: EventSave | null = draft.saveAbility === "" ? null : { ability: draft.saveAbility, dc: draft.saveDc };
  return { type: "effect", targets: draft.targets, save, effects: draft.effects };
}

/** "everyone, DC 13 Dexterity save, Prone" */
export function describeEffectAction(action: Extract<EventAction, { type: "effect" }>): string {
  const who = TARGET_LABELS[action.targets].toLowerCase();
  const save = action.save === null ? null : `DC ${action.save.dc} ${abilityName(action.save.ability)} save`;
  return [who, save, action.effects.map(describePassive).join("; ")].filter((part) => part !== null && part !== "").join(", ");
}
