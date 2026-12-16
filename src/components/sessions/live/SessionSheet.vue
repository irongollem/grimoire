<template>
  <AppModal :open="open" align="sheet" panel-class="max-h-[min(85dvh,100%)]" @close="close">
    <ModalHeader :title="title" :subtitle="`Running for ${elapsed}`" closeable @close="close" />

    <StaleSessionNotice v-if="staleSince" class="px-5 pt-3" :started-at="staleSince" @end="emit('end')" />

    <div v-if="session" class="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-4">
      <section class="flex flex-col gap-2">
        <h3 class="text-label-lg font-semibold">Quick note</h3>
        <SessionSheetNote :key="session.id" ref="noteRef" :session="session" />
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="text-label-lg font-semibold">Who is here</h3>
        <p v-if="heroes.length === 0" class="text-caption text-muted-foreground">No heroes in the party yet.</p>
        <template v-else>
          <p class="text-caption text-muted-foreground">{{ summary.label }}</p>
          <WhoIsHereList :rows="rows" />
        </template>
      </section>

      <SessionSheetMusic />
    </div>

    <div class="shrink-0 border-t border-border px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <p v-if="noteUnsaved" role="alert" class="pb-2 text-caption text-destructive">
        The note could not be saved, so the session is still running. Try again in a moment.
      </p>
      <AppButton
        variant="primary"
        size="lg"
        block
        data-test="end-with-recap"
        label="End session with recap"
        :disabled="pending || !session || notesPending"
        :loading="ending"
        @click="endWithRecap"
      />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import WhoIsHereList from "@/components/party/WhoIsHereList.vue";
import StaleSessionNotice from "@/components/sessions/live/StaleSessionNotice.vue";
import SessionSheetMusic from "@/components/sessions/live/SessionSheetMusic.vue";
import SessionSheetNote from "@/components/sessions/live/SessionSheetNote.vue";
import { useNotes } from "@/composables/notes/useNotes";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useWhoIsHereRows } from "@/composables/party/useWhoIsHereRows";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import { sessionRecapRoute } from "@/lib/sessions/sessionRoutes";

/** The running session, behind its chip: a quick note, who is here, what is playing, and the way to end it. */
const { open, title, elapsed, staleSince = null } = defineProps<{
  open: boolean;
  /** The chip's own words and clock, so the two cannot disagree. */
  title: string;
  elapsed: string;
  /** When the session started, if it has been left running past the stale threshold: draws the notice here, where a phone's chip has no room for it. */
  staleSince?: string | null;
}>();

const emit = defineEmits<{ "update:open": [boolean]; end: [] }>();

const route = useRoute();
const router = useRouter();
const { session, pending, endSession } = useSessionActions();
const { isPending: notesPending } = useNotes();
const { data: party } = useActiveParty();
const heroes = computed(() =>
  (party.value ?? []).map((member) => ({
    partyMemberId: member.id,
    name: member.name,
    portraitUrl: member.portrait_url,
    portraitFocalPoint: member.portrait_focal_point ?? null,
  })),
);
const { summary, rows } = useWhoIsHereRows(
  () => heroes.value,
  () => false,
);

const noteRef = ref<InstanceType<typeof SessionSheetNote> | null>(null);
const ending = ref(false);
const noteUnsaved = ref(false);

const close = () => emit("update:open", false);
// A link in the sheet (the note, the soundboard) leads away from it.
watch(() => route.fullPath, close);

async function endWithRecap() {
  const id = session.value?.id;
  if (!id || !noteRef.value) return;
  ending.value = true;
  try {
    // The words still in the box are written first, so the recap opens the note that holds them.
    const note = await noteRef.value.flush();
    noteUnsaved.value = !note.saved;
    if (!note.saved) return;
    if (!(await endSession())) return;
    close();
    await router.push(sessionRecapRoute(id, note.noteId));
  } finally {
    ending.value = false;
  }
}
</script>
