// Look up (#1437): app-shell state of the side dock's third tab. It holds no query: what is typed lives in the panel.
import { defineStore } from "pinia";
import { ref, shallowRef, watch } from "vue";
import { useCampaignStore } from "@/stores/campaign";
import type { LookupSubject } from "@/lib/search/lookupSubject";

export const useLookupUiStore = defineStore("lookup-ui", () => {
  const open = ref(false);
  /** Rises each time the search box should take focus (the hotkey, the button). */
  const focusRequest = ref(0);
  /** The record or condition being read, or null for the search itself. */
  const subject = shallowRef<LookupSubject | null>(null);

  // What was read belongs to the campaign it was found in.
  const campaign = useCampaignStore();
  watch(
    () => campaign.activeCampaignId,
    () => {
      subject.value = null;
    },
  );

  function openPanel() {
    open.value = true;
    focusRequest.value += 1;
  }

  /** Opens on one thing to read, without taking focus from where the reader is. */
  function show(next: LookupSubject) {
    open.value = true;
    subject.value = next;
  }

  function clearSubject() {
    subject.value = null;
  }

  function closePanel() {
    open.value = false;
  }

  return { open, focusRequest, subject, openPanel, show, clearSubject, closePanel };
});
