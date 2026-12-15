<template>
  <div class="space-y-8">
    <!-- ── Your company and New to you ──────────────────────────────────────── -->
    <!-- From lg up they share one row; nobody new, the company has it to itself.
         A system with no party (Generic) has no company; the ledger below stays. -->
    <div
      v-if="hasParty || newToYouItems.length"
      class="space-y-8 lg:grid lg:items-stretch lg:gap-6 lg:space-y-0"
      :class="topRowSplit && 'lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]'"
    >
      <template v-if="!hasParty" />
      <ListSkeleton v-else-if="partyLoading" variant="rows" :count="3" />
      <p v-else-if="!members?.length" class="font-fell italic text-muted-foreground">
        No party members yet.
      </p>
      <PeopleCompanyStrip
        v-else
        :entries="partyEntries"
        :group-portrait-url="groupPortraitUrl"
        :viewer-member-id="viewerMemberId"
        :show-hp="showHp"
        :spread="isLg && !newToYouItems.length"
        :can-add="!!viewerMemberId"
        @open-member="selectedMember = $event"
        @open-companion="selectedCompanionId = $event.id"
        @open-group="lightboxSrc = groupPortraitUrl"
        @add="openCompanionForm(null)"
      />

      <NewToYouStrip v-if="ready" :items="newToYouItems" @turned="turnNewToYou" @open="openPerson" />
    </div>

    <!-- ── People: the ledger ──────────────────────────────────────────────── -->
    <section v-if="npcs.length || npcsLoading">
      <ListSkeleton v-if="npcsLoading" variant="rows" :count="4" />
      <div
        v-else
        ref="peopleRow"
        :class="isLg && 'grid grid-cols-[28rem_minmax(0,1fr)] gap-8'"
        :style="peopleRowStyle"
      >
        <!-- `contain-size` takes the ledger column out of the row's height, so the
             person's page beside it sets the height and the ledger scrolls within it. -->
        <div class="flex min-h-0 flex-col gap-5 lg:contain-size">
          <header class="flex items-baseline gap-2.5 px-1">
            <h2 class="text-heading font-bold text-foreground">People</h2>
            <span class="font-fell text-caption italic text-muted-foreground">Dramatis personae</span>
          </header>

          <PeopleToolbar
            v-model:sort-by="effectiveSortBy"
            :sort-options="sortOptions"
            :places="places"
            :active-filter-count="activeFilterCount"
            @open-filters="filtersOpen = true"
          />

          <p v-if="readMapError || unreadError" class="text-body italic text-muted-foreground">
            Your people could not be loaded. Try again in a moment.
          </p>
          <ListSkeleton v-else-if="!ready || groupsPending" variant="rows" :count="4" />
          <p v-else-if="!people.length" class="text-body italic text-muted-foreground">
            {{ ledger.length ? "No people match your filters." : "No one in the ledger yet." }}
          </p>
          <!-- From lg up the ledger scrolls in its own box, as tall as the person's
               page beside it; the page itself never scrolls inside, it grows the
               whole screen (the maintainer, 13 and 14 Nov 2026). -->
          <div v-else class="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain">
            <PeopleLedger
              :groups="groups"
              :view="playerUi.playerPeopleView"
              :selected-id="isLg ? activeId : null"
              :get-rating="getRating"
              :is-new="isNpcNew"
              :place="place"
              @open="selectPerson"
            />
          </div>
        </div>

        <template v-if="isLg">
          <PeopleDetailPane
            v-if="activeNpc"
            :npc="activeNpc"
            :place="place(activeNpc)?.name ?? null"
          />
          <PeopleWaitingPane v-else :count="newToYouItems.length" />
        </template>
      </div>
    </section>

    <PeopleFilterSheet
      v-model:open="filtersOpen"
      v-model:sort-by="effectiveSortBy"
      :sort-options="sortOptions"
      :places="places"
      :result-count="people.length"
    />

    <!-- ── Party member lightbox ───────────────────────────────────────────── -->
    <PartyMemberLightbox v-if="hasParty" :member="selectedMember" @close="closeMember" />

    <!-- ── NPC lightbox ────────────────────────────────────────────────────── -->
    <PlayerNpcLightbox :npc="isLg ? null : lightboxNpc" :place="lightboxNpc ? (place(lightboxNpc)?.name ?? null) : null" @close="lightboxNpc = null" />

    <!-- ── Companion lightbox ──────────────────────────────────────────────── -->
    <PlayerPartyCompanionLightbox
      v-if="hasParty"
      :companion="selectedCompanion"
      :owner-name="selectedCompanion ? ownerName(selectedCompanion) : ''"
      :viewer-member-id="viewerMemberId"
      @close="closeCompanion"
      @edit="handleEditCompanion"
    />

    <!-- ── Companion form side-sheet ───────────────────────────────────────── -->
    <CompanionForm
      v-if="hasParty && companionFormOpen"
      :companion="editingCompanion ?? undefined"
      :party-members="members ?? []"
      :locked-owner-id="viewerMemberId"
      @saved="closeCompanionForm"
      @cancel="closeCompanionForm"
    />

  </div>

  <ImageLightbox :src="lightboxSrc" alt="Party group portrait" @close="lightboxSrc = null" />
</template>

<script setup lang="ts">
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import { ref, computed, watch } from "vue";
import { useElementSize } from "@vueuse/core";
import { useRoute, useRouter } from "vue-router";
import ImageLightbox from "@/components/common/overlays/ImageLightbox.vue";
import { useAuthStore } from "@/stores/auth";
import { useTableUiStore } from "@/aiTable/public/table";
import { usePlayerUiStore } from "@/stores/ui/player";
import { useCampaignStore } from "@/stores/campaign";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useSharedNpcs } from "@/composables/npcs/useNpcs";
import { useMyNpcRevealMoments } from "@/composables/npcs/useNpcReveals";
import { withRevealMoments } from "@/lib/npcs/peopleLedger";
import { useReadItems, useMarkRead } from "@/composables/player/useReadItems";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { useNewToYou, toNewToYouItem } from "@/composables/player/useNewToYou";
import { useMyUnread, unreadIdsOf } from "@/composables/player/useMyUnread";
import { usePlayerPeople } from "@/composables/player/usePlayerPeople";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { useAbove } from "@/composables/useBreakpoint";
import PartyMemberLightbox from "@/components/player/PartyMemberLightbox.vue";
import PlayerNpcLightbox from "@/components/player/PlayerNpcLightbox.vue";
import PlayerPartyCompanionLightbox from "@/components/player/PlayerPartyCompanionLightbox.vue";
import CompanionForm from "@/components/party/CompanionForm.vue";
import NewToYouStrip from "@/components/player/people/NewToYouStrip.vue";
import PeopleCompanyStrip from "@/components/player/people/PeopleCompanyStrip.vue";
import PeopleDetailPane from "@/components/player/people/PeopleDetailPane.vue";
import PeopleFilterSheet from "@/components/player/people/PeopleFilterSheet.vue";
import PeopleLedger from "@/components/player/people/PeopleLedger.vue";
import PeopleToolbar from "@/components/player/people/PeopleToolbar.vue";
import PeopleWaitingPane from "@/components/player/people/PeopleWaitingPane.vue";
import { buildPartyEntries, type PartyEntry } from "@/components/player/people/peopleParty";
import type { Companion } from "@/types/companion.types";
import type { PartyMember } from "@/types/party.types";
import { healthVisibilityOf } from "@/lib/healthVisibility";

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const tableUi = useTableUiStore();
const playerUi = usePlayerUiStore();
const campaign = useCampaignStore();
const isLg = useAbove("lg");
const { offers } = useGameSystem();
const hasParty = computed(() => offers("party"));
const groupPortraitUrl = computed(() => campaign.activeCampaign?.group_portrait_url ?? null);
const lightboxSrc = ref<string | null>(null);
const viewerMemberId = computed(() =>
  tableUi.playingAsMemberId ?? auth.linkedPartyMemberId,
);

const { data: members, isLoading: partyLoading } = useActiveParty();
const { data: companions } = useCompanions();
const { data: allSharedNpcs, isLoading: npcsLoading } = useSharedNpcs();
const { data: revealMoments, isLoading: revealsLoading } = useMyNpcRevealMoments();
const { data: unreadRows, isError: unreadError } = useMyUnread();
const { readAt: readMap, isError: readMapError } = useReadItems("npc");
const { mutate: markNpcRead } = useMarkRead();

// `useSharedNpcs` reads `get_player_visible_npcs` as this character (play-as for a DM at the AI table), so the rows are
// already exactly the people they meet, including those met through a place's shared NPCs. Nothing is re-tested here.
// A member with no character gets an empty projection from the server.
const npcs = computed(() => {
  const visible = allSharedNpcs.value ?? [];
  const moments = revealMoments.value;
  return moments ? withRevealMoments(visible, moments) : visible;
});

// ── People: new to you, then the ledger ──────────────────────────────────────
const { ready, entries: newToYouEntries, ledger, turn } = useNewToYou(
  npcs,
  // Nothing is classified until the reveal moments are in: without them every
  // NPC would sit in the ledger for a beat and then jump into the strip.
  () => (revealsLoading.value ? undefined : readMap.value),
  // Face down means the same as the People nav dot: revealed to you and not read since.
  () => (unreadRows.value === undefined ? undefined : unreadIdsOf(unreadRows.value, "npc")),
);
const newPeople = computed(() => unreadIdsOf(unreadRows.value, "npc"));
const isNpcNew = (id: string) => newPeople.value.has(id);
const {
  getRating,
  place,
  places,
  sortOptions,
  effectiveSortBy,
  activeFilterCount,
  groups,
  groupsPending,
  people,
} = usePlayerPeople(npcs, ledger);

const newToYouItems = computed(() =>
  newToYouEntries.value.map((entry) => toNewToYouItem(entry, place(entry.npc)?.name ?? null)),
);

function turnNewToYou(id: string) {
  turn(id);
  markNpcRead({ entityType: "npc", entityId: id });
}

const filtersOpen = ref(false);

// ── Opening a person ─────────────────────────────────────────────────────────
// From lg up the person opens in the side pane; below it, in a lightbox.
// Selection sticks: it is set once to the first ledger person, then only the
// player changes it. A selected person who drops out of view falls back to the
// first visible one.
const selectedId = ref<string | null>(null);
watch(
  () => [isLg.value, people.value[0]?.id ?? null] as const,
  ([lg, first]) => {
    if (lg && selectedId.value === null && first) selectedId.value = first;
  },
  { immediate: true },
);
// A person opened from the "New to you" strip is not in the ledger yet, so
// the strip counts as on view too: without it, opening a card from lg up did
// nothing (no lightbox there, and the pane fell back to the ledger).
const activeId = computed(() => {
  const id = selectedId.value;
  if (id && (people.value.some((p) => p.id === id) || newToYouEntries.value.some((e) => e.npc.id === id))) return id;
  return people.value[0]?.id ?? null;
});
const activeNpc = computed(() => npcs.value.find((n) => n.id === activeId.value) ?? null);

// From lg up the company shares its row with New to you while anyone is new.
const topRowSplit = computed(() => hasParty.value && newToYouItems.value.length > 0);

// From lg up the person's page sets the ledger row's height and the ledger
// scrolls inside it. A short page would leave the ledger a stub, so the row is
// at least as tall as the window it sits in: the player layout's <main>, less
// its padded wrapper's top and bottom padding (py-6, 3rem). Outside that layout
// nothing is measured and the row is the page's height.
const peopleRow = ref<HTMLElement | null>(null);
const { height: scrollerHeight } = useElementSize(() => peopleRow.value?.closest("main") ?? null);
const peopleRowStyle = computed(() =>
  isLg.value && scrollerHeight.value > 0
    ? { minHeight: `max(24rem, calc(${scrollerHeight.value}px - 3rem))` }
    : undefined,
);
const lightboxNpc = ref<(typeof npcs.value)[number] | null>(null);

function selectPerson(id: string) {
  const npc = npcs.value.find((n) => n.id === id);
  if (!npc) return;
  markNpcRead({ entityType: "npc", entityId: id });
  selectedId.value = id;
  lightboxNpc.value = npc;
}
const openPerson = selectPerson;

// Open a person when navigated from a chat "View →" link (?npc=<id>)
watch(
  () => [route.query.npc, allSharedNpcs.value] as const,
  ([npcId]) => {
    if (!npcId || typeof npcId !== "string" || !allSharedNpcs.value) return;
    if (!allSharedNpcs.value.some((n) => n.id === npcId)) return;
    openPerson(npcId);
    const { npc: _npc, ...rest } = route.query;
    router.replace({ query: rest });
  },
  { immediate: true },
);

// ── Party ────────────────────────────────────────────────────────────────────
const partyEntries = computed(() =>
  buildPartyEntries(members.value ?? [], companions.value ?? [], viewerMemberId.value),
);

const healthVis = computed(
  () => healthVisibilityOf(campaign.activeCampaign),
);

function showHp(entry: PartyEntry): boolean {
  if (healthVis.value === "strategic") return true;
  return entry.kind === "member"
    ? entry.data.id === viewerMemberId.value
    : entry.data.owner_party_member_id === viewerMemberId.value;
}

const selectedMember = ref<PartyMember | null>(null);
function closeMember() { selectedMember.value = null; }

// The id, not the row: the card must show what its own controls just wrote.
const selectedCompanionId = ref<string | null>(null);
const selectedCompanion = computed(() => companions.value?.find((c) => c.id === selectedCompanionId.value) ?? null);
function closeCompanion() { selectedCompanionId.value = null; }

function ownerName(c: Companion): string {
  if (!c.owner_party_member_id) return "";
  return members.value?.find((m) => m.id === c.owner_party_member_id)?.name ?? "";
}

// ── Companion form (players manage their own companions, #569) ───────────────
const companionFormOpen = ref(false);
const editingCompanion = ref<Companion | null>(null);

function openCompanionForm(companion: Companion | null) {
  editingCompanion.value = companion;
  companionFormOpen.value = true;
}

function closeCompanionForm() {
  companionFormOpen.value = false;
  editingCompanion.value = null;
}

function handleEditCompanion(companion: Companion) {
  closeCompanion();
  openCompanionForm(companion);
}
</script>
