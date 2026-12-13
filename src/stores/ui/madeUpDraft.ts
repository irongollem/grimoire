import { defineStore } from "pinia";
import { ref } from "vue";
import type { AiProvenance } from "@/ai/provenance";
import type { MadeUpDraft } from "@/rules/fight/madeUpCreature";

/** A creature the campaign or its books already hold: the spawn picker selects it, so it joins as itself. */
export interface MadeUpPick {
  kind: "monster" | "npc";
  id: string;
  name: string;
}

/**
 * What the spawn panel asked the Familiar for: the form asks, the Reinforcements dialog delivers. A new creature goes to
 * the form (`result`), an existing one to the panel's picker (`pick`).
 */
export const useMadeUpDraftStore = defineStore("madeUpDraft", () => {
  const request = ref<{ name: string; cr: string } | null>(null);
  const result = ref<(MadeUpDraft & { provenance: AiProvenance | null }) | null>(null);
  const pick = ref<MadeUpPick | null>(null);

  function ask(name: string, cr: string) {
    result.value = null;
    pick.value = null;
    request.value = { name, cr };
  }

  function deliver(draft: MadeUpDraft, provenance: AiProvenance | null) {
    result.value = { ...draft, provenance };
    request.value = null;
  }

  function deliverPick(existing: MadeUpPick) {
    pick.value = existing;
    request.value = null;
  }

  function clear() {
    request.value = null;
    result.value = null;
    pick.value = null;
  }

  return { request, result, pick, ask, deliver, deliverPick, clear };
});
