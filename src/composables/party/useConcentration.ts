import { useConfirm } from "@/composables/useConfirm";
import { useUpdatePartyMember } from "@/composables/party/useParty";
import { useSeatedSpeaker } from "@/composables/party/useSpeaker";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useRollsAtTheRoll } from "@/composables/party/useRollsAtTheRoll";
import { abilityMod } from "@/rules/abilityScore";
import { concentrationDc } from "@/rules/combat/concentration";
import type { ConcentrationState, PartyMember } from "@/types/party.types";
import type { Spell } from "@/types/spell.types";

/**
 * Conditions that automatically end concentration when applied to a creature.
 * Per 5e RAW: Unconscious, Paralyzed, Stunned, Petrified, Incapacitated (and death).
 */
export const CONCENTRATION_BREAKING_CONDITIONS = [
  "Unconscious",
  "Paralyzed",
  "Stunned",
  "Petrified",
  "Incapacitated",
];

export function useConcentration() {
  const { mutateAsync: updateMember } = useUpdatePartyMember();
  const { confirm } = useConfirm();
  const { sendFlavorMessage } = useCampaignMessages();
  const { speakerName } = useSeatedSpeaker();
  const { reportChatFailure } = useChatSendFailure();
  const { promptRoll } = usePromptedRoll();
  // Mounted by the HP controls, the spell lists and the runner, so it reads the character's grants only when a save is rolled.
  const withRolls = useRollsAtTheRoll();

  async function prepareConcentration(
    member: PartyMember,
    spell: Spell,
    opts: { castAtLevel?: number; round?: number | null } = {},
  ): Promise<ConcentrationState | null> {
    if (member.concentration) {
      const ok = await confirm(
        `You are concentrating on ${member.concentration.spellName}. Casting ${spell.name} will end ${member.concentration.spellName}.`,
        { title: "Break concentration?", confirmLabel: "Cast anyway", danger: false },
      );
      if (!ok) return null;
    }
    return {
      spellId: spell.id ?? null,
      spellName: spell.name,
      castAtLevel: opts.castAtLevel ?? spell.level ?? 0,
      startedRound: opts.round ?? null,
      appliedEffectIds: [],
      castAt: new Date().toISOString(),
    };
  }

  /**
   * Begin concentration on a spell. If the caster is already concentrating,
   * prompts the user to drop the previous one.
   *
   * Returns true if concentration was started, false if the user cancelled.
   */
  async function startConcentration(
    member: PartyMember,
    spell: Spell,
    opts: { castAtLevel?: number; round?: number | null } = {},
  ): Promise<boolean> {
    const state = await prepareConcentration(member, spell, opts);
    if (!state) return false;
    await updateMember({ id: member.id, update: { concentration: state } });
    sendFlavorMessage(`begins concentrating on ${spell.name}`, spell.name).catch((e) =>
      reportChatFailure(e, "announce the concentration in the chat"),
    );
    return true;
  }

  /** Clear the member's concentration. Silent mode skips the chat log entry. */
  async function endConcentration(
    member: PartyMember,
    opts: { silent?: boolean; reason?: string } = {},
  ): Promise<void> {
    if (!member.concentration) return;
    const prevName = member.concentration.spellName;
    await updateMember({ id: member.id, update: { concentration: null } });
    if (!opts.silent) {
      const tail = opts.reason ? ` (${opts.reason})` : "";
      sendFlavorMessage(`concentration on ${prevName} ends${tail}`, prevName).catch((e) =>
        reportChatFailure(e, "announce the end of concentration in the chat"),
      );
    }
  }

  /**
   * Prompt a Constitution saving throw for concentration after taking `damage`, as a concentration save to the engine
   * (#911 wave 4): the member's conditions and features (War Caster's advantage, a condition's disadvantage) decide its mode.
   * Returns true if concentration held (or member wasn't concentrating), false
   * if the save failed (caller should expect concentration to be cleared).
   * Ends concentration automatically on failure.
   */
  async function rollConcentrationSave(
    member: PartyMember,
    damage: number,
  ): Promise<boolean> {
    if (!member.concentration || damage <= 0) return true;
    const dc = concentrationDc(damage, member.ruleset);
    const pb = member.saving_throw_proficiencies?.includes("con") ? member.proficiency_bonus : 0;
    const spellName = member.concentration.spellName;
    const label = `Con Save (concentration on ${spellName}, DC ${dc})`;
    const result = await withRolls(member, (rolls) =>
      promptRoll({
        counts: { 20: 1 },
        label,
        senderName: speakerName(member),
        // The Constitution in effect, as the sheet's own save reads it (an Amulet of Health counts).
        ...rolls.args(rolls.save("con", { kind: "concentration" }), abilityMod(rolls.scores().con) + pb),
      }),
    );
    if (!result) return true;
    const success = result.total >= dc;
    if (!success) {
      await endConcentration(member, { reason: "failed save" });
    }
    return success;
  }

  /** What damage does to a character's concentration: gone at 0 hit points, else a Constitution save. */
  async function concentrationAfterDamage(member: PartyMember, damage: number, hpLeft: number): Promise<void> {
    if (!member.concentration) return;
    if (hpLeft === 0) await endConcentration(member, { reason: "dropped to 0 HP" });
    // Damage soaked by temporary hit points is still damage taken (SAC ruling), and concentration survives Wild Shape.
    else await rollConcentrationSave(member, damage);
  }

  return {
    concentrationAfterDamage,
    prepareConcentration,
    startConcentration,
    endConcentration,
    rollConcentrationSave,
  };
}
