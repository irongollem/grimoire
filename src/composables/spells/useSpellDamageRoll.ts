import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useToast } from "@/composables/useToast";
import { parseExpression, parsedToCounts, type RollResult } from "@/lib/dice/dice";
import { rollDice, rollParsed } from "@/lib/dice/roller";
import { assembleDamage } from "@/rules/features/damageRoll";

export interface SpellDamageLine {
  dice: string;
  type?: string | null;
  /** Said after "damage" in the label, e.g. " (half on dex)". */
  note?: string;
}

/**
 * The one copy of "roll a spell's damage lines" (#1409): the Spells tab, the innate tab and the rider picker all
 * roll through it, so a line is labelled and posted the same wherever it is thrown.
 *
 * Every line reads `<spell>: <dice> <type> damage`. The first line also carries `firstRiders`, the riders the player
 * ticked, in the same roll (so a critical doubles their dice with the spell's) and their names after the label.
 * A flat-only line has no dice to throw and posts at once; an expression that cannot be read toasts and is skipped.
 * Resolves to null when a dice prompt was closed without a roll, so the caller spends nothing for a cast that did not happen.
 */
export function useSpellDamageRoll() {
  const toast = useToast();
  const { promptRoll } = usePromptedRoll();
  const { sendRoll } = useCampaignMessages();
  const { reportChatFailure } = useChatSendFailure();

  async function post(result: RollResult, senderName: string | undefined, silent: boolean): Promise<RollResult> {
    if (!silent) await sendRoll(result, null, senderName).catch(e => reportChatFailure(e, "post the roll to the chat"));
    return result;
  }

  async function rollSpellLines(input: {
    lines: readonly SpellDamageLine[];
    label: string;
    critical?: boolean;
    firstRiders?: readonly { dice: string; name: string }[];
    senderName?: string;
    silent?: boolean;
  }): Promise<RollResult[] | null> {
    const { lines, label, critical = false, firstRiders = [], senderName, silent = false } = input;
    const results: RollResult[] = [];

    for (const [index, line] of lines.entries()) {
      const lineLabel = `${label}: ${line.dice}${line.type ? ` ${line.type}` : ""} damage${line.note ?? ""}`;
      const riders = index === 0 ? firstRiders : [];
      const text = [lineLabel, ...riders.map(r => r.name)].join(" + ") + (critical ? " (Critical)" : "");

      if (index === 0 && riders.length > 0) {
        // Riders join the first line's own dice: one roll, so a critical doubles them with the spell's.
        let assembled: ReturnType<typeof assembleDamage>;
        try {
          assembled = assembleDamage({ base: line.dice, modifier: 0, riders: [...riders], critical });
        } catch {
          toast.error(`Cannot roll unsupported damage expression: ${line.dice}`);
          continue;
        }
        const result = Object.keys(assembled.counts).length === 0
          ? await post({ ...rollDice({}, assembled.modifier), label: text, isDamage: true }, senderName, silent)
          : await promptRoll({ counts: assembled.counts, modifier: assembled.modifier, label: text, isDamage: true, senderName, silent });
        if (!result) return null;
        results.push(result);
        continue;
      }

      const parsed = parseExpression(line.dice);
      if (!parsed) {
        toast.error(`Cannot roll unsupported damage expression: ${line.dice}`);
        continue;
      }
      const counts = parsedToCounts(parsed.terms.map(t => ({ ...t, count: critical ? t.count * 2 : t.count })));
      if (Object.keys(counts).length === 0) {
        const { total, breakdown } = rollParsed(parsed);
        results.push(await post({ total, label: text, modifier: parsed.modifier, breakdown, isCrit: false, isFumble: false, isDamage: true }, senderName, silent));
      } else {
        const result = await promptRoll({ counts, modifier: parsed.modifier, label: text, isDamage: true, senderName, silent });
        if (!result) return null;
        results.push(result);
      }
    }
    return results;
  }

  return { rollSpellLines };
}
