<template>
  <!-- "Having them there but mute is just weird" (the maintainer, 2 Dec 2026): the rest of the party now takes a seat
       of the player's choosing before the sitting begins, and the choice is a row per sitting, the seed of a lobby. -->
  <section v-if="rows.length > 0" class="flex flex-col gap-2" aria-labelledby="table-seats" data-testid="table-seats">
    <h2 id="table-seats" class="text-heading-sm text-foreground">Who's at the table</h2>
    <p class="text-caption text-muted-foreground">
      Away is not there this sitting. There means the Narrator tells what they do. Speaking means they speak for themselves.
    </p>
    <ul class="flex flex-col divide-y divide-border border border-border bg-card">
      <li v-for="row in rows" :key="row.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5" data-testid="table-seat">
        <span class="flex size-10 shrink-0 items-center justify-center overflow-hidden border border-border bg-muted font-cinzel font-bold text-muted-foreground" aria-hidden="true">
          <FocalImage v-if="row.portrait" :src="row.portrait" :alt="row.name" format="portrait" :render-width="200" :focal-point="row.focalPoint" class="size-full" />
          <template v-else>{{ row.name.charAt(0).toUpperCase() }}</template>
        </span>
        <div class="flex min-w-0 flex-1 basis-40 flex-col">
          <span :id="`table-seat-${row.id}`" class="truncate text-label-lg font-semibold text-foreground">{{ row.name }}</span>
          <span class="text-caption text-muted-foreground" data-testid="table-seat-note">{{ row.note }}</span>
        </div>
        <SegmentedControl
          :model-value="row.presence"
          :options="row.options"
          size="sm"
          :aria-labelledby="`table-seat-${row.id}`"
          @update:model-value="(p: Presence) => choose(row.id, p)"
        />
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, watch } from "vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import { useCampaignMembers } from "@/composables/campaign/useCampaignMembers";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { usePreviousSeats } from "@/aiTable/composables/usePreviousSeats";
import { useTableSessions } from "@/aiTable/composables/useTableSessions";
import { fillSeats, type SeatMember } from "@/aiTable/lib/seatChoices";
import { aiMaySpeak, allowedPresence, defaultPresence, type Presence, type SpeechConsent } from "@/aiTable/public/seats";
import { useTableUiStore } from "@/aiTable/public/table";
import { useCampaignStore } from "@/stores/campaign";

/** The character the door page is about to sit down as: they take no seat. */
const { playedId = null } = defineProps<{ playedId?: string | null }>();

const campaign = useCampaignStore();
const tableUi = useTableUiStore();
const party = useActiveParty();
const members = useCampaignMembers();
const sessions = useTableSessions(() => campaign.activeCampaignId);

// The seats this account's newest sitting in the campaign gave, where the choice starts from.
const newestSitting = computed(() => sessions.sittings.value[0]?.id ?? null);
const previous = usePreviousSeats(newestSitting);

const claimed = computed(() => new Set((members.data.value ?? []).flatMap((m) => (m.party_member_id ? [m.party_member_id] : []))));
const seatMembers = computed<Array<SeatMember & { name: string; portrait: string | null; focalPoint: { x: number; y: number } | null }>>(() =>
  (party.data.value ?? []).map((m) => {
    const consent: SpeechConsent = { aiSpeaks: m.ai_speaks === true, dmManaged: m.is_dm_managed === true, owned: m.owner_user_id !== null, claimed: claimed.value.has(m.id) };
    return { id: m.id, consent, name: m.name, portrait: m.portrait_url ?? null, focalPoint: m.portrait_focal_point ?? null };
  }),
);

// Nothing is filled in until what the defaults hang on has been read: the party, who holds which character, the
// sittings, and the newest one's seats (or its failure, when the choice starts from the defaults).
const ready = computed(
  () =>
    party.data.value !== undefined &&
    members.data.value !== undefined &&
    sessions.data.value !== undefined &&
    (newestSitting.value === null || previous.isSuccess.value || previous.isError.value),
);

const stored = computed(() => (campaign.activeCampaignId === null ? {} : tableUi.seatsFor(campaign.activeCampaignId)));
const missing = computed(() => ready.value && seatMembers.value.some((m) => stored.value[m.id] === undefined));
watch(
  missing,
  (isMissing) => {
    const id = campaign.activeCampaignId;
    if (!isMissing || id === null) return;
    tableUi.setSeats(id, fillSeats(stored.value, seatMembers.value, previous.data.value ?? {}));
  },
  { immediate: true },
);

const NOTES: Record<Presence, string> = {
  absent: "Not at the table this sitting.",
  present: "At the table. The Narrator tells what they do.",
  speaking: "At the table, and speaks for themselves.",
};
const NOT_ALLOWED = "Their player has not allowed the AI to speak for them. They can on their own sheet.";

const rows = computed(() =>
  seatMembers.value
    .filter((m) => m.id !== playedId)
    .map((m) => {
      const speaks = aiMaySpeak(m.consent);
      const presence = allowedPresence(stored.value[m.id] ?? defaultPresence(m.consent), m.consent);
      const options: SegmentedOption<Presence>[] = [
        { value: "absent", label: "Away" },
        { value: "present", label: "There" },
        { value: "speaking", label: "Speaking", disabled: !speaks },
      ];
      return { id: m.id, name: m.name, portrait: m.portrait, focalPoint: m.focalPoint, presence, options, note: speaks ? NOTES[presence] : `${NOTES[presence]} ${NOT_ALLOWED}` };
    }),
);

function choose(memberId: string, presence: Presence): void {
  // The control reports a deselect as an empty value; a seat is always one of the three.
  if (campaign.activeCampaignId === null || !presence) return;
  tableUi.setSeat(campaign.activeCampaignId, memberId, presence);
}
</script>
