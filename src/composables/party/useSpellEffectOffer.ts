import { computed, onScopeDispose, ref } from "vue";
import { useParty, usePutSpellEffect } from "@/composables/party/useParty";
import { useToast } from "@/composables/useToast";
import { putsOnCasterOnly, putsSomethingOn } from "@/rules/activeEffects";
import type { Spell } from "@/types/spell.types";

/**
 * What a cast leaves on somebody (#911 wave 10). A spell whose data says what it does while it lasts (`while_active`) is put on a
 * character once it has been cast: on the caster alone, without asking, when its range is Self; otherwise the caster is asked whom it
 * goes on, from the characters of the table, the caster first. Call `afterCast` once the cast has gone through, so a concentration
 * spell finds the caster already concentrating (the database refuses it otherwise); mount `PutItOnDialog` beside it with `dialog`.
 * `afterCast` returns once the asking is settled.
 */
export function useSpellEffectOffer() {
  const { data: party } = useParty();
  const { mutateAsync: put, isPending: busy } = usePutSpellEffect();
  const toast = useToast();
  const asked = ref<{ spell: Spell; casterId: string; settled: () => void } | null>(null);

  const candidates = computed(() => {
    const everyone = (party.value ?? []).map((m) => ({ id: m.id, name: m.name }));
    if (asked.value === null) return everyone;
    const casterId = asked.value.casterId;
    return [...everyone.filter((c) => c.id === casterId), ...everyone.filter((c) => c.id !== casterId)];
  });

  async function putOn(spell: Spell, casterId: string, targetIds: readonly string[]): Promise<void> {
    if (spell.id === undefined || targetIds.length === 0) return;
    try {
      for (const targetId of targetIds) await put({ casterId, spellId: spell.id, targetId });
      const names = candidates.value.filter((c) => targetIds.includes(c.id)).map((c) => c.name);
      toast.success(`${spell.name} is on ${names.length > 0 ? names.join(", ") : "its target"}.`);
    } catch (error) {
      toast.error(toast.fromError(error));
    }
  }

  async function afterCast(spell: Spell, casterId: string): Promise<void> {
    if (!putsSomethingOn(spell)) return;
    if (putsOnCasterOnly(spell)) {
      await putOn(spell, casterId, [casterId]);
      return;
    }
    // Settled once the asking is: whoever casts waits for the answer, so a scroll is not used up (and its panel closed) under the question.
    await new Promise<void>((settled) => {
      asked.value = { spell, casterId, settled };
    });
  }

  function close(): void {
    const current = asked.value;
    asked.value = null;
    if (current !== null) current.settled();
  }

  // A screen closed while it asks (the item panel, a route change) settles the question, so the cast that waits on it finishes.
  onScopeDispose(close);

  async function confirm(targetIds: string[]): Promise<void> {
    const current = asked.value;
    if (current === null) return;
    await putOn(current.spell, current.casterId, targetIds);
    close();
  }

  return {
    afterCast,
    confirm,
    dismiss: close,
    /** What `PutItOnDialog` takes. */
    dialog: computed(() => ({ open: asked.value !== null, spellName: asked.value === null ? "" : asked.value.spell.name, candidates: candidates.value, busy: busy.value })),
  };
}
