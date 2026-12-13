<template>
  <PageHeader title="Sessions" description="Every evening at the table, and what was written about it.">
    <template #actions>
      <AppButton variant="primary" size="sm" :icon="IconAddEvent" label="Schedule a session" @click="scheduleOpen = true" />
      <AppButton
        to="/sessions/rhythm"
        variant="outline"
        size="sm"
        :icon="IconRepeat"
        label="Rhythm"
        tooltip="The regular evenings and the calendar feed"
        collapse-label-on-mobile
        collapse-below="header"
      />
      <AppButton
        variant="outline"
        size="sm"
        :icon="IconScrollText"
        label="Add a past session"
        collapse-label-on-mobile
        collapse-below="header"
        @click="pastOpen = true"
      />
      <ListLayoutToggle v-model="layout" />
    </template>

    <div class="space-y-6">
      <SessionsUpcoming @schedule="scheduleOpen = true" />

      <SessionsSection v-if="running" title="Now">
        <SessionRunningCard :session="running" :pending="pending" @end="endSession" />
      </SessionsSection>

      <SessionsSection title="Played">
        <p v-if="log && log.length > 0" class="text-caption text-muted-foreground">
          <template v-for="(part, index) in summary" :key="part">
            <span v-if="index > 0" aria-hidden="true"> · </span>
            <span :class="index > 0 && 'text-tone-caution'">{{ index > 0 ? "◆ " : "" }}{{ part }}</span>
          </template>
          <template v-if="(unsorted ?? 0) > 0">
            <span aria-hidden="true"> · </span>
            <RouterLink to="/sessions/unsorted" class="font-semibold text-primary hover:underline">Sort them</RouterLink>
          </template>
        </p>

        <p v-for="group in shared" :key="group.number" class="text-caption text-muted-foreground">
          <span class="text-tone-caution">◆ Session {{ group.number }} is in the log {{ timesWord(group) }}</span>
          <span aria-hidden="true"> · </span>
          <AppButton
            variant="link"
            size="inline-caption"
            class="font-semibold"
            :label="group.absorb.length === 1 ? 'Merge them' : 'Merge them into one'"
            :disabled="merging.isPending.value"
            @click="mergeShared(group)"
          />
        </p>

        <ListSkeleton v-if="isLoading" :variant="layout === 'grid' ? 'text' : 'stack'" :columns="3" :count="6" />
        <p v-else-if="error" role="alert" class="text-body text-destructive">
          The session log could not be read: {{ error.message }}
        </p>
        <div v-else-if="listed.length === 0" class="rounded-lg border bg-card px-4 py-10 text-center">
          <p class="text-body italic text-muted-foreground">
            {{
              running
                ? "Nothing before this one yet."
                : "No sessions played yet. Start one from the top bar, or add one you played before the log began."
            }}
          </p>
        </div>
        <EntityCollection
          v-else
          :items="listed"
          :item-key="sessionKey"
          :layout="layout"
          :grid-columns="columns"
          :grid-row-estimate="GRID_ROW_PX"
          :row-estimate="ROW_PX"
        >
          <template #card="{ item: row }">
            <SessionLogCard
              :session="row"
              :facts="factsFor(row.id)"
              :note="noteBySession.get(row.id) ?? null"
              @write="writeNotes(row)"
              @draft="writeNotes(row, true)"
              @end="endSession"
              @number="(value) => numberIt(row, value)"
              @delete="remove(row)"
            />
          </template>
          <template #row="{ item: row }">
            <SessionLogRow
              :session="row"
              :facts="factsFor(row.id)"
              :note="noteBySession.get(row.id) ?? null"
              @write="writeNotes(row)"
              @draft="writeNotes(row, true)"
              @end="endSession"
              @number="(value) => numberIt(row, value)"
              @delete="remove(row)"
            />
          </template>
        </EntityCollection>
      </SessionsSection>
    </div>
  </PageHeader>

  <SessionScheduleDialog v-model:open="scheduleOpen" />

  <PastSessionDialog
    v-model:open="pastOpen"
    :suggested-number="nextSessionNumber(everyRow ?? [])"
    :pending="adding.isPending.value"
    @confirm="addPast"
  />
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import PageHeader from "@/components/common/list/PageHeader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import EntityCollection from "@/components/common/list/EntityCollection.vue";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import { useListLayout } from "@/composables/useListLayout";
import { useBreakpointColumns } from "@/composables/useGridColumns";
import SessionLogCard from "@/components/sessions/SessionLogCard.vue";
import SessionLogRow from "@/components/sessions/SessionLogRow.vue";
import SessionRunningCard from "@/components/sessions/SessionRunningCard.vue";
import SessionScheduleDialog from "@/components/sessions/SessionScheduleDialog.vue";
import SessionsSection from "@/components/sessions/SessionsSection.vue";
import SessionsUpcoming from "@/components/sessions/SessionsUpcoming.vue";
import { IconAddEvent, IconRepeat, IconScrollText } from "@/lib/icons";
import PastSessionDialog from "@/components/sessions/PastSessionDialog.vue";
import {
  useAllCampaignSessions,
  useCampaignSessions,
  useCreatePastSession,
  useDeleteCampaignSession,
  useMergeCampaignSessions,
  useUpdateCampaignSession,
  type PastSessionInput,
} from "@/composables/sessions/useCampaignSessions";
import { useSessionActions } from "@/composables/sessions/useSessionActions";
import { useSessionFacts, useUnsortedCount } from "@/composables/sessions/useSessionFacts";
import { useNotes } from "@/composables/notes/useNotes";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { sessionLabel } from "@/lib/sessions/sessionLabel";
import { nextSessionNumber } from "@/lib/sessions/sessionPrefill";
import {
  isRunningSession,
  logSummaryParts,
  sessionsSharingANumber,
  sessionsWithoutNotes,
  type SessionFacts,
  type SharedNumber,
} from "@/lib/sessions/sessionLog";
import { sessionWriteRoute } from "@/lib/sessions/sessionRoutes";
import type { Note } from "@/types/notes.types";
import type { CampaignSession } from "@/types/session.types";

const router = useRouter();
const toast = useToast();
const { confirm } = useConfirm();

const { data: log, isLoading, error } = useCampaignSessions();
// A planned session may already carry a number, so the next one counts every row.
const { data: everyRow } = useAllCampaignSessions();
const { data: notes } = useNotes();
const { data: unsorted } = useUnsortedCount();
const facts = useSessionFacts();
const { pending, endSession } = useSessionActions();
const update = useUpdateCampaignSession();
const remove_ = useDeleteCampaignSession();
const adding = useCreatePastSession();
const merging = useMergeCampaignSessions();

const pastOpen = ref(false);
const scheduleOpen = ref(false);

// The page header's toggle writes the same key. Rows is today's look.
const layout = useListLayout("sessions", "rows");
const columns = useBreakpointColumns({ base: 1, sm: 2, lg: 3 });
const sessionKey = (row: CampaignSession) => row.id;
// Heights in px before a row or card is measured: a row is 2 border + 24
// padding (py-3) + title 24 + meta 17 = 67; a card is 2 + 32 (p-4) + rubric 20
// + title/meta 41 + controls 32 + gaps 16 = 143.
const ROW_PX = 67;
const GRID_ROW_PX = 143;

const running = computed(() => (log.value ?? []).find(isRunningSession) ?? null);
// The running session has its own band above the log, at every width, so the log leaves it out rather than
// showing it twice.
const listed = computed(() => {
  const all = log.value ?? [];
  const current = running.value;
  return current ? all.filter((row) => row.id !== current.id) : all;
});
// Each session's recap note, by session id.
const noteBySession = computed(() => {
  const byId = new Map((notes.value ?? []).map((n) => [n.id, n]));
  const bySession = new Map<string, Note>();
  for (const row of log.value ?? []) {
    const note = row.recap_note_id === null ? undefined : byId.get(row.recap_note_id);
    if (note) bySession.set(row.id, note);
  }
  return bySession;
});
const summary = computed(() =>
  logSummaryParts(log.value?.length ?? 0, sessionsWithoutNotes(log.value ?? []).length, unsorted.value ?? 0),
);

const shared = computed(() => sessionsSharingANumber(log.value ?? []));

/** "twice", "3 times": how often one number appears in the log. */
function timesWord(group: SharedNumber): string {
  const n = group.absorb.length + 1;
  return n === 2 ? "twice" : `${n} times`;
}

/**
 * Merges every row sharing a number into the one that was run, after a confirm.
 * One evening logged twice (run, and written up from its note) is the usual
 * reason; the confirm says what happens so a DM with two genuinely different
 * sessions under one number can decline and renumber instead.
 */
async function mergeShared(group: SharedNumber) {
  const ok = await confirm(
    "They become one session: the time it ran, its encounters, the title, the notes and everything the party learned. " +
      "If they are different evenings, cancel and give one of them another number.",
    { title: `Merge the Session ${group.number} entries?`, confirmLabel: "Merge" },
  );
  if (!ok) return;
  try {
    for (const row of group.absorb) {
      await merging.mutateAsync({ keepId: group.keep.id, absorbId: row.id });
    }
    toast.success(`Session ${group.number} is one entry again.`);
  } catch (cause) {
    toast.error(toast.fromError(cause));
  }
}

const NO_FACTS: SessionFacts = { people: 0, encounters: 0 };
function factsFor(id: string): SessionFacts {
  return facts.value.get(id) ?? NO_FACTS;
}

function writeNotes(row: CampaignSession, chronicler = false) {
  void router.push(sessionWriteRoute(row.id, row.recap_note_id, { chronicler }));
}

async function numberIt(row: CampaignSession, value: number) {
  try {
    await update.mutateAsync({ id: row.id, update: { number: value } });
  } catch (cause) {
    toast.error(toast.fromError(cause));
  }
}

async function remove(row: CampaignSession) {
  const ok = await confirm(
    "Its notes stay, without a session. What the party learned stays learned.",
    { title: `Delete ${sessionLabel(row)}?`, confirmLabel: "Delete session" },
  );
  if (!ok) return;
  try {
    await remove_.mutateAsync(row.id);
  } catch (cause) {
    toast.error(toast.fromError(cause));
  }
}

async function addPast(input: PastSessionInput) {
  try {
    await adding.mutateAsync(input);
    pastOpen.value = false;
  } catch (cause) {
    toast.error(toast.fromError(cause));
  }
}
</script>
