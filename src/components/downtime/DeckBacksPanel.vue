<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import BasePicker from "@/components/items/BasePicker.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useBaseChoice } from "@/composables/items/useBaseChoice";
import { useItemIndex } from "@/composables/items/useItemIndex";
import { useNotes } from "@/composables/notes/useNotes";
import { useDeckBacks, useCreateDeckBack, useDeleteDeckBack } from "@/composables/downtime/useDowntime";
import { useDowntimeRewardName } from "@/composables/downtime/useDowntimeRewardName";
import { isResolvableRewardType } from "@/lib/downtime/downtimeReward";
import { DOWNTIME_ACTIVITIES, getDowntimeActivity } from "@/data/downtimeActivities";
import type { DowntimeDeckBack, DowntimeRewardType } from "@/types/downtime.types";

const { data: backs } = useDeckBacks();
const { data: npcs } = useNpcs();
const { data: items } = useItemIndex();
const { data: notes } = useNotes();
const { rewardName: resolveRewardName } = useDowntimeRewardName(() =>
  (backs.value ?? []).filter((b) => b.reward_type === "item").map((b) => b.reward_id),
);
const createBack = useCreateDeckBack();
const deleteBack = useDeleteDeckBack();

/**
 * The reward types a DM can prep on a card back. Prepped backs can technically
 * carry any `DowntimeRewardType`, but only these three have a campaign-scoped
 * entity list to pick from here — and they mirror what the seed deck mints.
 */
const PREP_TYPES = [
  { value: "npc", label: "NPC" },
  { value: "item", label: "Item" },
  { value: "note", label: "Note" },
] as const satisfies ReadonlyArray<{ value: DowntimeRewardType; label: string }>;

const activityKey = ref(DOWNTIME_ACTIVITIES[0].key);
const rewardType = ref<DowntimeRewardType>("npc");
const rewardId = ref("");
const isRecurring = ref(false);
const errorMessage = ref<string | null>(null);

/** Options for the picker, per selected reward type. Notes key off `title`. */
const rewardOptions = computed<{ id: string; name: string; match_text?: string }[]>(() => {
  switch (rewardType.value) {
    case "item":
      return (items.value ?? []).map((i) => ({ id: i.id, name: i.name, match_text: i.match_text }));
    case "note":
      return (notes.value ?? []).map((n) => ({ id: n.id, name: n.title }));
    case "npc":
    default:
      return (npcs.value ?? []).map((n) => ({ id: n.id, name: n.name }));
  }
});

// reward_id of an item is a whole reference (#1359): the entry on its base.
const { entryId, bases, needsBase, reference, chosen } = useBaseChoice(
  rewardId,
  () => (rewardType.value === "item" ? items.value : []),
);

const rewardTypeLabel = computed(
  () => PREP_TYPES.find((t) => t.value === rewardType.value)?.label ?? "entity",
);

/** Unconsumed, in the order the deck will hand them out. */
const pile = computed<DowntimeDeckBack[]>(() =>
  (backs.value ?? [])
    .filter((b) => b.consumed_at === null)
    .sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at)),
);

const consumed = computed(() => (backs.value ?? []).filter((b) => b.consumed_at !== null));

/**
 * Resolve a back's linked entity name across every reward type. A deleted target
 * must read as absent, not vanish silently.
 */
/**
 * The pile always renders *something*, so absence becomes a marker here rather
 * than a null. Which marker matters: a kind this DM surface resolves and cannot
 * find really is deleted, while spell/quest/faction backs (which other tools can
 * create) were never looked up — calling those deleted would be a guess.
 */
function rewardName(type: DowntimeRewardType, id: string): string {
  const name = resolveRewardName(type, id);
  if (name) return name;
  return isResolvableRewardType(type) ? "??? (deleted)" : "??? (linked)";
}

function activityTitle(key: string): string {
  return getDowntimeActivity(key)?.title ?? "??? (unknown)";
}

function onRewardTypeChange() {
  // The previously-picked id belongs to the previous type's list; clear it.
  rewardId.value = "";
}

async function addBack() {
  errorMessage.value = null;
  if (rewardId.value === "") {
    errorMessage.value = `Pick ${rewardTypeLabel.value === "Item" ? "an" : "a"} ${rewardTypeLabel.value} to sit on the back of the card.`;
    return;
  }
  if (needsBase.value && reference.value === null) {
    errorMessage.value = "Choose what the item is made of.";
    return;
  }
  const nextPosition =
    pile.value.filter((b) => b.activity_key === activityKey.value).length;
  try {
    // reward_id is text: an own item's uuid or a library item's text id, stored
    // as picked. The picked library row is referenced, never cloned.
    if (rewardType.value === "item" && !items.value?.some((i) => i.id === entryId.value)) {
      errorMessage.value = "That item is no longer available. Pick another.";
      return;
    }
    await createBack.mutateAsync({
      activity_key: activityKey.value,
      reward_type: rewardType.value,
      reward_id: reference.value ?? rewardId.value,
      is_recurring: isRecurring.value,
      position: nextPosition,
    });
    rewardId.value = "";
    isRecurring.value = false;
  } catch (e) {
    errorMessage.value = e instanceof Error ? e.message : "Could not prep that card back.";
  }
}
</script>

<template>
  <section class="rounded-lg border border-border bg-card p-4">
    <header>
      <h2 class="text-heading-sm font-semibold">Stack the deck</h2>
      <p class="mt-1 text-caption-sm text-muted-foreground">
        Slot a real NPC, item, or note onto the back of a card. Prepped backs are dealt first,
        in order; when the pile runs dry the deck falls back to a random system seed.
      </p>
    </header>

    <!-- Prep a back.
         Every control matches EntityCombobox's input metrics (rounded-md, px-3
         py-1.5, bg-card, font-fell, text-sm) so the three fields and the button
         share one baseline — the selects used to be shorter and squarer than the
         combobox, and the combobox's label sat higher than the other two. -->
    <div class="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_2fr_auto] sm:items-end">
      <div>
        <label for="deck-back-archetype" class="mb-1 block text-eyebrow font-medium">
          Archetype
        </label>
        <AppSelect
          id="deck-back-archetype"
          v-model="activityKey"
          size="body"
          weight="normal"
          block
          class="px-3"
        >
          <option v-for="a in DOWNTIME_ACTIVITIES" :key="a.key" :value="a.key">
            {{ a.title }}
          </option>
        </AppSelect>
      </div>

      <div>
        <label for="deck-back-type" class="mb-1 block text-eyebrow font-medium">Type</label>
        <AppSelect
          id="deck-back-type"
          v-model="rewardType"
          size="body"
          weight="normal"
          block
          class="px-3"
          @change="onRewardTypeChange"
        >
          <option v-for="t in PREP_TYPES" :key="t.value" :value="t.value">
            {{ t.label }}
          </option>
        </AppSelect>
      </div>

      <div class="min-w-0">
        <span class="mb-1 block text-eyebrow font-medium">{{ rewardTypeLabel }}</span>
        <EntityCombobox
          v-model="rewardId"
          :options="rewardOptions"
          :placeholder="`Search ${rewardTypeLabel.toLowerCase()}s…`"
        />
      </div>
      <!-- An item that comes on bases sits on the card on one of them (#1359) -->
      <BasePicker v-if="needsBase" v-model="chosen" :entry-id="entryId" :bases="bases" class="basis-full" />

      <!-- `py-1.5 leading-5` override AppButton's `xs` size to match the selects'
           box model (py-1.5 + 1.25rem line-height). Without them it is ~8px
           shorter, and bottom-aligning a shorter control is what made it read as
           sitting oddly low next to the fields. -->
      <AppButton
        variant="primary"
        size="xs"
        label="Prep"
        :disabled="createBack.isPending.value"
        class="px-4 py-1.5 leading-5"
        @click="addBack"
      />
    </div>

    <!-- The text is one span, not loose nodes: `gap-2` treats every child as a
         flex item, so an inline <em> here would get spaced on both sides. -->
    <AppCheckbox v-model="isRecurring" class="mt-2 gap-2 text-caption-sm">
      Recurring: this back is <em>always</em> what they find here (never consumed)
    </AppCheckbox>

    <p v-if="errorMessage" class="mt-2 text-caption-sm text-destructive">{{ errorMessage }}</p>

    <!-- The pile -->
    <div class="mt-5">
      <h3 class="text-eyebrow font-medium text-muted-foreground">
        Waiting in the pile
      </h3>
      <p v-if="pile.length === 0" class="mt-1 text-caption-sm text-muted-foreground">
        Nothing prepped. Every draw will surface a random system seed.
      </p>
      <ul v-else class="mt-2 space-y-1">
        <li
          v-for="(back, i) in pile"
          :key="back.id"
          class="flex items-center gap-2 rounded border border-border px-2 py-1 text-caption-sm"
        >
          <span class="w-5 shrink-0 text-muted-foreground">{{ i + 1 }}.</span>
          <span class="font-medium">{{ rewardName(back.reward_type, back.reward_id) }}</span>
          <span
            class="rounded-full border border-border px-1.5 text-caption-sm capitalize text-muted-foreground"
          >
            {{ back.reward_type }}
          </span>
          <span class="text-muted-foreground">→ {{ activityTitle(back.activity_key) }}</span>
          <span
            v-if="back.is_recurring"
            class="rounded-full border border-border px-1.5 text-caption-sm text-muted-foreground"
          >
            recurring
          </span>
          <AppButton
            variant="link"
            tone="danger"
            size="inline-xs"
            label="Remove"
            class="ml-auto hover:underline"
            @click="deleteBack.mutate(back.id)"
          />
        </li>
      </ul>
    </div>

    <div v-if="consumed.length > 0" class="mt-4">
      <h3 class="text-eyebrow font-medium text-muted-foreground">
        Already dealt
      </h3>
      <ul class="mt-2 space-y-1">
        <li
          v-for="back in consumed"
          :key="back.id"
          class="flex items-center gap-2 text-caption-sm text-muted-foreground line-through"
        >
          <span>{{ rewardName(back.reward_type, back.reward_id) }}</span>
          <span>→ {{ activityTitle(back.activity_key) }}</span>
        </li>
      </ul>
    </div>
  </section>
</template>
