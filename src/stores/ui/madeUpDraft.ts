import { defineStore } from "pinia";
import { ref } from "vue";
import type { MadeUpDraft } from "@/rules/fight/madeUpCreature";

/** The creature the spawn panel asked the Familiar to write: the form asks, the Reinforcements dialog delivers. */
export const useMadeUpDraftStore = defineStore("madeUpDraft", () => {
  const request = ref<{ name: string; cr: string } | null>(null);
  const result = ref<MadeUpDraft | null>(null);

  function ask(name: string, cr: string) {
    result.value = null;
    request.value = { name, cr };
  }

  function deliver(draft: MadeUpDraft) {
    result.value = draft;
    request.value = null;
  }

  function clear() {
    request.value = null;
    result.value = null;
  }

  return { request, result, ask, deliver, clear };
});
