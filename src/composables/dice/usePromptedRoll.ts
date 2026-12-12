import { ref } from "vue";
import { activeDiceRules } from "@/systems/registry";
import { ALL_DICE, rollDie } from "@/lib/dice/dice";
import { NORMAL_ROLL, type RollModeKey, type RollOffer, type RolledFaces } from "@/lib/dice/diceRules";
import { parseBonusDice } from "@/lib/dice/bonusDice";
import { applyDieRules, type DieRule } from "@/lib/dice/dieRules";
import { planRoll, type RollBasis, type RollPlan } from "@/lib/dice/rollPlan";
import { reportHandledError } from "@/lib/observability/sentry";
import { rollDiceWithRules } from "@/lib/dice/roller";
import { playDiceRollSound } from "@/lib/dice/diceAudio";
import type { DieSize, RollResult } from "@/lib/dice/dice";
import { useDicePrefs } from "@/composables/dice/useDicePrefs";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { restorePickedMode, takePickedMode } from "@/composables/dice/useNextRollMode";
import { claimOneShots } from "@/composables/party/useNextRollEffects";
import { toast } from "@/lib/toast";
import type { RollPromptArgs } from "@/rules/rollPrompt";

export interface PromptedRollArgs {
  counts: Partial<Record<DieSize, number>>;
  modifier: number;
  label: string;
  /** One source's roll option, for a caller with just the one. Counts with `modes`. */
  mode?: RollModeKey;
  /**
   * Every source's roll option, none of them decided (5e: one per advantage and
   * disadvantage the character has). The system combines them once, together
   * with the player's pick and any offer they tick, so pass them all here
   * rather than folding them yourself.
   */
  modes?: readonly RollModeKey[];
  /**
   * Sources that count only if this roll wins the claim on them (a DM's ruling for the player's next roll, #1437 t11). The prompt
   * shows them; after it is answered and before the roll is scored each is claimed once on the server, and a roll that loses
   * the claim (another tab took it) or cannot make it is made without that source.
   */
  oneShots?: RollPromptArgs["oneShots"];
  /**
   * Things the roll may take if the player says they apply. A roll with offers
   * asks first, with a tick for each, even in digital mode. A silent roll too:
   * silent is about the chat (a death save, a craft), not about who decides.
   */
  offers?: readonly RollOffer[];
  /** Why the roll is as it is ("Disadvantage: Poisoned"): shown while a prompt is open. Only the lines in `modeReasons` (and the ones the roll adds itself) reach the result. */
  reasons?: readonly string[];
  /** The lines that decided the d20's mode ("Disadvantage: Exhaustion 1"), a subset of `reasons`. The roll stores these on its result, plus the rulings it won and the player's own pick. */
  modeReasons?: readonly string[];
  /** A roll the character makes (every roll built by `rolls.args`): it is the one that takes the player's pick. A bestiary roll, the dice tray and chat dice are not. */
  ownRoll?: true;
  /** Dice rolled beside the pool and added with their sign: "1d4", "-1d4". */
  bonusDice?: readonly string[];
  /**
   * Rules over some of the pool's dice (reroll a low die, count a low die as higher). A digital roll applies them whole. A physical roll applies only the floor to
   * the faces typed in: there is no die to throw again, so the player rerolls by hand and types what stands (say so in `reasons`).
   */
  dieRules?: readonly DieRule[];
  /** A natural d20 below this counts as this (5e Reliable Talent). */
  floor?: number | null;
  /** The lowest d20 face that is a critical hit when the attack lands (a Champion's 19, a keen blade). Omit for the system's top face; death saves and checks never pass it. */
  critFrom?: number;
  recipientUserId?: string | null;
  senderName?: string;
  /** Skip posting to chat (e.g. internal mechanics rolls). Default false. */
  silent?: boolean;
  /** Flag as a damage/healing roll — chat renders breakdown instead of d20 display. */
  isDamage?: boolean;
}

/** What a prompt hands back: the offers ticked, and for a physical roll the faces typed in. */
export interface PromptAnswer {
  accepted: string[];
  faces?: RolledFaces;
  /** One face per die of the plan's bonus dice, in the plan's order. */
  bonusFaces?: number[];
}

export interface PendingManualRoll {
  counts: Partial<Record<DieSize, number>>;
  label: string;
  /** The roll before any offer is ticked. */
  basis: RollBasis;
  offers: readonly RollOffer[];
  reasons: readonly string[];
  /** Physical dice ask for faces; a digital roll with offers only asks for ticks. */
  physical: boolean;
  resolve: (answer: PromptAnswer | null) => void;
  /** Gives the pick this roll took back, run when the prompt is cancelled (synchronously, so a roll that replaces it sees it). */
  restorePick: () => void;
}

const pending = ref<PendingManualRoll | null>(null);

/** The roll a prompt will make for the offers ticked so far. One function, so the faces the prompt asks for and the roll scored agree. */
export function planPending(p: PendingManualRoll, accepted: readonly string[]): RollPlan {
  return planRoll(activeDiceRules(), p.basis, p.offers, accepted);
}

/** The prompt's answer, or `null` for a cancel. */
export function answerRollPrompt(answer: PromptAnswer | null): void {
  const p = pending.value;
  if (!p) return;
  pending.value = null;
  if (answer === null) p.restorePick();
  p.resolve(answer);
}

/**
 * Makes typed faces fit the roll now decided: keeps the typed ones in order, drops any the roll no longer needs, and throws
 * the ones it now needs and the player never typed (a ruling shown in the prompt was lost, and the roll is still advantage by
 * a feature: the prompt asked for one die, the roll needs two). `rolled` is the size of the first die thrown for the player.
 */
export function fitFaces(
  rules: ReturnType<typeof activeDiceRules>,
  counts: PromptedRollArgs["counts"],
  plan: Pick<RollPlan, "mode">,
  faces: RolledFaces,
  throwDie: (sides: number) => number,
): { faces: RolledFaces; rolled: DieSize | null } {
  let rolled: DieSize | null = null;
  const fitted: RolledFaces = {};
  for (const sides of ALL_DICE) {
    const n = counts[sides] ?? 0;
    if (n <= 0) continue;
    const typed = faces[sides];
    const need = rules.facesNeeded(sides, n, plan.mode);
    const list = (typed ?? []).slice(0, need);
    while (list.length < need) {
      list.push(throwDie(sides));
      rolled ??= sides;
    }
    fitted[sides] = list;
  }
  return { faces: fitted, rolled };
}

export function usePromptedRoll() {
  const { diceMode } = useDicePrefs();
  const { sendRoll } = useCampaignMessages();
  const { reportChatFailure } = useChatSendFailure();

  async function promptRoll(args: PromptedRollArgs): Promise<RollResult | null> {
    // Resolved per call so the active campaign's system decides, not the module load.
    const rules = activeDiceRules();
    // An option picked on the sheet applies to the next roll it applies to that
    // anyone makes for the player (5e: a d20), whichever button made it. Damage
    // and internal rolls never take it.
    const poolTakesOption = ALL_DICE.some((sides) => (args.counts[sides] ?? 0) > 0 && rules.optionAppliesTo(sides));
    // Only a roll the character makes takes it (silent or not: a death save and a craft are theirs), never a bestiary roll or the dice tray.
    const takesPick = poolTakesOption && !args.isDamage && args.ownRoll === true;
    // A ruling for the next roll is taken only by a roll it applies to: a d20 that is not damage.
    const oneShots = poolTakesOption && !args.isDamage ? (args.oneShots ?? []) : [];
    // The dice mode is read once, here: the prompt is shown with it and the roll is scored by it, so a preference
    // changed while the prompt is open cannot make the two disagree.
    const physical = diceMode.value === "physical";
    const offers = args.offers ?? [];
    // One prompt at a time: an open one is cancelled (so its roll resolves null and gives ITS pick back) BEFORE this
    // roll takes the pick, or that restore would overwrite the pick this roll just used.
    if (physical || offers.length > 0) answerRollPrompt(null);
    const picked = takesPick ? takePickedMode() : NORMAL_ROLL;
    try {
      return await rollWithPick(args, rules, picked, physical, offers, oneShots);
    } catch (e) {
      // A roll that failed never used the pick; give it back.
      if (takesPick) restorePickedMode(picked);
      throw e;
    }
  }

  async function rollWithPick(
    args: PromptedRollArgs,
    rules: ReturnType<typeof activeDiceRules>,
    picked: RollModeKey,
    physical: boolean,
    offers: readonly RollOffer[],
    oneShots: NonNullable<PromptedRollArgs["oneShots"]>,
  ): Promise<RollResult | null> {
    const takesPick = picked !== NORMAL_ROLL;
    const sources: RollModeKey[] = [
      ...(args.mode === undefined ? [] : [args.mode]),
      ...(args.modes ?? []),
      picked,
    ];
    const shown: RollModeKey[] = [...sources, ...oneShots.map((o) => o.mode)];
    const bonus = parseBonusDice(args.bonusDice ?? []);
    const basis: RollBasis = {
      modes: shown,
      modifier: args.modifier + bonus.flat,
      bonus: bonus.dice,
      floor: args.floor ?? null,
    };
    for (const term of bonus.unreadable) reportHandledError(new Error(`Bonus dice term left out of a roll: "${term}"`), "promptRoll");
    // The rulings are shown as if they held: the player sees the roll they would make, and a claim lost later only takes one away.
    const reasons = [...(args.reasons ?? []), ...oneShots.map((o) => o.reason)];
    let result: RollResult | null = null;

    const isHidden = !!args.recipientUserId;
    let plan = planRoll(rules, basis, [], []);
    let claimed = oneShots;
    let answer: PromptAnswer | null = { accepted: [] };

    if (physical || offers.length > 0) {
      answer = await new Promise<PromptAnswer | null>((resolve) => {
        pending.value = {
          counts: args.counts,
          label: args.label,
          basis,
          offers,
          reasons,
          physical,
          resolve,
          // The pick was for a roll that never happened; the next one may still use it.
          restorePick: () => {
            if (takesPick) restorePickedMode(picked);
          },
        };
      });
      if (answer === null) return null;
    }
    // An answer without faces is refused before anything is claimed: a ruling is spent only by a roll that can be made.
    if (physical && !answer.faces) throw new Error("A physical roll was answered without faces");
    // Only now, with the prompt answered, does the roll take what it was promised: a cancelled prompt claims nothing.
    let rolledForPlayer: DieSize | null = null;
    if (oneShots.length > 0) {
      claimed = await claimOneShots(oneShots);
      if (claimed.length < oneShots.length) {
        basis.modes = [...sources, ...claimed.map((o) => o.mode)];
        if (answer.faces) {
          // The faces typed were asked for the plan that held the lost ruling. The roll now needs fewer (the extra die is dropped) or,
          // when a feature's advantage is no longer cancelled by the ruling, more (the missing die is thrown for the player).
          const fitted = fitFaces(rules, args.counts, planRoll(rules, basis, offers, answer.accepted), answer.faces, rollDie);
          answer = { ...answer, faces: fitted.faces };
          rolledForPlayer = fitted.rolled;
        }
      }
    }
    if (rolledForPlayer !== null) {
      toast.info(`Your DM's ruling was already spent, so Grimoire rolled the missing d${rolledForPlayer} for you.`);
    }
    if (physical || offers.length > 0 || claimed.length < oneShots.length) {
      plan = planRoll(rules, basis, offers, answer.accepted);
      for (const term of plan.unreadable) reportHandledError(new Error(`Offer dice term left out of a roll: "${term}"`), "promptRoll");
    }
    // What decided the d20's mode, built after the claim so a ruling this roll lost is not on the card.
    const optionLabel = (key: RollModeKey): string => rules.options.find((o) => o.key === key)?.label ?? key;
    const modeLines = [
      ...(args.modeReasons ?? []),
      ...claimed.map((o) => o.reason),
      ...(picked === NORMAL_ROLL ? [] : [`${optionLabel(picked)}: the player's choice`]),
      ...offers.filter((o) => o.mode !== undefined && answer.accepted.includes(o.id)).map((o) => o.label),
    ].filter((line, i, all) => all.indexOf(line) === i);
    // Only a roll with an option in play is re-tagged, so a caller's own label stays untouched otherwise.
    const label = plan.mode !== NORMAL_ROLL || sources.some((m) => m !== NORMAL_ROLL) ? rules.tagLabel(args.label, plan.mode, args.counts) : args.label;

    if (physical) {
      const typed = answer.faces;
      if (!typed) throw new Error("A physical roll was answered without faces");
      // A physical roll is scored by the same rules as a digital one: the die rules (the floor on a face) apply to the faces typed in,
      // and what is kept is what stands after them, as a digital roll keeps it.
      const standing = applyDieRules(typed, args.dieRules ?? [], null).faces;
      result = {
        ...rules.score(args.counts, plan.modifier, plan.mode, standing, {
          bonus: plan.bonus,
          bonusFaces: answer.bonusFaces,
          floor: plan.floor,
          ...(args.critFrom === undefined ? {} : { critFrom: args.critFrom }),
        }),
        manual: true,
      };
      // What stands, kept so the roll can be scored again (a correction, #1437 t11).
      result.thrown = {
        counts: { ...args.counts },
        faces: standing,
        modes: [...plan.modes],
        ...(plan.bonus.length > 0 ? { bonus: [...plan.bonus], bonusFaces: answer.bonusFaces ?? [] } : {}),
        floor: plan.floor,
        ...(args.critFrom === undefined ? {} : { critFrom: args.critFrom }),
      };
      // Play sound manually for physical rolls — suppress fumble on hidden rolls
      playDiceRollSound(result.isCrit, isHidden ? false : result.isFumble);
    } else {
      // Mute automatic sound so we can control fumble suppression
      result = rollDiceWithRules(rules, args.counts, plan.modifier, plan.mode, {
        mute: true,
        bonus: plan.bonus,
        floor: plan.floor,
        modes: plan.modes,
        ...(args.critFrom === undefined ? {} : { critFrom: args.critFrom }),
        ...(args.dieRules === undefined ? {} : { dieRules: args.dieRules }),
      });
      playDiceRollSound(result.isCrit, isHidden ? false : result.isFumble);
    }

    if (label) result.label = label;
    if (modeLines.length > 0) result.reasons = modeLines;
    if (args.isDamage) result.isDamage = true;
    if (!args.silent) {
      // The roll happened whether or not the table hears of it, so a failed
      // post toasts and the caller still gets its result.
      await sendRoll(result, args.recipientUserId ?? null, args.senderName).catch((e) =>
        reportChatFailure(e, "post the roll to the chat"),
      );
    }
    return result;
  }

  return { promptRoll, pending, answerRollPrompt };
}
