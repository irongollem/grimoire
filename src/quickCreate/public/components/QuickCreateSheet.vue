<template>
  <!-- A stray tap beside the sheet must not throw typed text away; Escape and the close button still dismiss. -->
  <AppModal
    :open="mounted && request !== null"
    align="sheet"
    size="sm"
    :backdrop-dismiss="!name.trim() && !line.trim()"
    @close="close"
  >
    <ModalHeader title="Quick create" closeable @close="close" />

    <form
      class="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      @submit.prevent="save"
    >
      <SegmentedControl
        :model-value="type"
        :options="TYPE_OPTIONS"
        variant="tool"
        size="tile"
        block
        @update:model-value="chooseType"
      />

      <label class="flex flex-col gap-1">
        <span class="text-label-lg text-muted-foreground">Name</span>
        <AppInput v-model="name" name="name" size="body" autofocus />
      </label>

      <label class="flex flex-col gap-1">
        <span class="text-label-lg text-muted-foreground">One line</span>
        <AppInput v-model="line" name="line" size="body" :placeholder="QUICK_CREATE_KINDS[type].linePlaceholder" />
      </label>

      <div v-if="type !== 'note'" class="flex flex-col gap-1">
        <span class="text-label-lg text-muted-foreground">{{ type === "location" ? "Inside" : "Place" }}</span>
        <EntityCombobox v-model="placeId" :options="locationOptions" placeholder="None">
          <template #option="{ opt }">
            <span :style="{ paddingLeft: `${(opt as PlaceOption).depth * 0.75}rem` }">{{ opt.name }}</span>
          </template>
        </EntityCombobox>
      </div>

      <div class="flex items-center justify-between gap-3 pt-1">
        <AppButton variant="ghost" size="md" label="Full form" :disabled="pending" @click="openFullForm" />
        <AppButton
          type="submit"
          variant="primary"
          size="md"
          label="Save"
          :loading="pending"
          :disabled="pending || !name.trim()"
        />
      </div>
    </form>
  </AppModal>

  <!-- One per cap: the paywall reads its resource once, when it is set up. -->
  <PaywallModal
    v-for="kind in QUICK_CREATE_KINDS"
    :key="kind.resource"
    :resource="kind.resource"
    :model-value="paywall === kind.resource"
    @update:model-value="paywall = null"
  />
</template>

<script setup lang="ts">
/**
 * The DM's quick create: a name, one line and maybe a place, filed for later without leaving the page.
 * Mounted by the DM layout the first time it is asked for and kept, so a save outlives the sheet being shut.
 */
import { onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import PaywallModal from "@/components/common/overlays/PaywallModal.vue";
import { useLocationTree } from "@/composables/locations/useLocations";
import { IconNavAtlas, IconNavEncounters, IconNavNotes, IconNavNpcs, IconNavQuests } from "@/lib/icons";
import type { LocationSummary } from "@/types/location.types";
import { useQuickCreateSubmit } from "../../composables/useQuickCreateSubmit";
import { QUICK_CREATE_KINDS } from "../../lib/quickCreateKinds";
import { useQuickCreate, type QuickCreateType } from "../useQuickCreate";

type PlaceOption = LocationSummary & { depth: number };

const TYPE_OPTIONS: SegmentedOption<QuickCreateType>[] = [
  { value: "npc", label: QUICK_CREATE_KINDS.npc.label, icon: IconNavNpcs },
  { value: "quest", label: QUICK_CREATE_KINDS.quest.label, icon: IconNavQuests },
  { value: "note", label: QUICK_CREATE_KINDS.note.label, icon: IconNavNotes },
  { value: "encounter", label: QUICK_CREATE_KINDS.encounter.label, icon: IconNavEncounters },
  { value: "location", label: QUICK_CREATE_KINDS.location.label, icon: IconNavAtlas },
];

const { request, close, remember } = useQuickCreate();
const { submit, pending, paywall, hasRoom } = useQuickCreateSubmit();
const { locationOptions } = useLocationTree(() => request.value !== null);
const router = useRouter();
const route = useRoute();

const type = ref<QuickCreateType>("npc");
const name = ref("");
const line = ref("");
const placeId = ref("");

watch(
  request,
  (asked) => {
    if (!asked) return;
    // Each opening starts empty.
    name.value = "";
    line.value = "";
    placeId.value = "";
    type.value = asked.type;
  },
  { immediate: true },
);

// Anything that moves the page under the sheet (Back, the paywall's way to billing) shuts it.
watch(() => route.path, close);

// Opened a tick after mounting, so the modal's enter runs the first time too: that is what focuses the name.
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});

function chooseType(next: QuickCreateType) {
  type.value = next;
  remember(next);
}

/** Files what is typed. The new record's id, unless it was not filed or this sheet has since been shut or reopened. */
async function file(): Promise<string | null> {
  const asked = request.value;
  const id = await submit({ type: type.value, name: name.value, line: line.value, placeId: placeId.value });
  // A sheet shut and opened again while this saved is a new one, and stays.
  return request.value === asked ? id : null;
}

async function save() {
  if (await file()) close();
}

async function openFullForm() {
  const asked = request.value;
  if (!asked) return;
  // Typed work is filed first and its own editor opened, so none of it is lost to a blank form.
  if (name.value.trim()) {
    const { route: list } = QUICK_CREATE_KINDS[type.value];
    const id = await file();
    if (!id) return;
    close();
    router.push(`${list}/${id}`);
    return;
  }
  // The page's own create is for the type it asked for, not for one switched to since.
  if (type.value === asked.type && asked.fullForm) {
    close();
    asked.fullForm();
    return;
  }
  if (!hasRoom(type.value)) return;
  close();
  router.push(`${QUICK_CREATE_KINDS[type.value].route}/new`);
}
</script>
