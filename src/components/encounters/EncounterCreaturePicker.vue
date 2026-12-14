<template>
  <div ref="root" class="flex flex-col gap-2" @focusout="onFocusOut">
    <label class="flex flex-col gap-1.5">
      <span class="text-eyebrow text-muted-foreground">Add creatures</span>
      <AppInput
        v-model="query"
        size="body"
        tone="card"
        placeholder="Name a creature…"
        role="combobox"
        aria-label="Find a creature"
        aria-autocomplete="list"
        :aria-expanded="open"
        :aria-controls="listId"
        :aria-activedescendant="open && flat[active] ? optionId(active) : undefined"
        @focus="open = true"
        @click="open = true"
        @input="open = true; active = 0"
        @keydown="onKeydown"
      />
    </label>

    <div v-if="open" class="flex flex-col rounded-md border border-border bg-card">
      <div :id="listId" role="listbox" aria-label="Creatures" class="max-h-96 overflow-y-auto">
        <div v-if="!monsters" class="flex flex-col gap-2 p-3" role="status">
          <span class="sr-only">Loading creatures…</span>
          <SkeletonBlock v-for="i in 3" :key="i" class="h-4" />
        </div>
        <template v-for="section in sections" :key="section.label">
          <div
            v-if="section.rows.length"
            role="group"
            :aria-label="section.label"
            class="border-t border-border first:border-t-0"
          >
            <p class="px-3 pt-2 pb-1 text-eyebrow text-muted-foreground" aria-hidden="true">{{ section.label }}</p>
            <div
              v-for="row in section.rows"
              :key="`${row.option.kind}:${row.option.id}`"
              role="presentation"
              class="group flex items-center gap-1"
            >
              <AppButton
                :id="optionId(row.index)"
                variant="menu"
                size="body"
                role="option"
                tabindex="-1"
                :aria-selected="row.index === active"
                :class="['min-w-0 flex-1 rounded-none', row.index === active ? 'bg-muted' : '']"
                @mousedown.prevent
                @mousemove="active = row.index"
                @click="pick(row.option)"
              >
                <span class="min-w-0 flex-1 truncate">{{ row.option.name }}</span>
                <span v-if="row.option.kind === 'npc'" class="rounded bg-muted px-1.5 text-label text-muted-foreground">
                  NPC
                </span>
                <span class="shrink-0 text-caption text-muted-foreground">{{ metaOf(row.option) }}</span>
                <span v-if="addedCount(combatants, row.option)" class="shrink-0 text-label font-bold text-ink-success">
                  {{ addedCount(combatants, row.option) }} added
                </span>
              </AppButton>
              <AppButton
                v-if="row.option.kind === 'monster'"
                variant="ghost"
                tone="danger"
                size="icon-xs"
                :icon="IconClose"
                class="mr-1 shrink-0 transition-opacity [@media(hover:hover)]:opacity-0 group-hover:opacity-100"
                tooltip="Hide from search"
                @mousedown.prevent
                @click="emit('hideMonster', row.option.id)"
              />
            </div>
            <p v-if="section.more" class="px-3 py-1.5 text-caption text-muted-foreground italic">
              {{ section.more }} more. Type to narrow.
            </p>
          </div>
        </template>
        <p v-if="monsters && !flat.length" class="px-3 py-2 text-caption text-muted-foreground italic">
          {{ query.trim() ? "No creatures match." : "Type to search the library books." }}
        </p>
      </div>
      <p class="border-t border-border px-3 py-2 text-caption text-muted-foreground">
        Enter adds one more · the list stays open · Esc closes
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * One field that finds a creature among the campaign's own, its NPCs and the enabled library books (#1437).
 * A pick adds one and leaves the list open, so a whole ambush is named in one go.
 */
import { crText } from "@/lib/monsterDisplay";
import { computed, nextTick, ref, useId, useTemplateRef } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import { useSourceTitles } from "@/composables/library/useSourceTitles";
import { addCreature, addedCount, pickerGroups, type CreatureOption } from "@/lib/encounters/creaturePicker";
import { IconClose } from "@/lib/icons";
import { revealInScrollParent } from "@/lib/motion";
import { useCampaignStore } from "@/stores/campaign";
import type { CombatantDef } from "@/types/encounter.types";
import type { MonsterIndexEntry } from "@/types/monster.types";
import type { NpcListRow } from "@/types/npc.types";

const combatants = defineModel<CombatantDef[]>("combatants", { required: true });
const { monsters, npcs, hiddenMonsterIds } = defineProps<{
  /** Undefined while the index is loading. */
  monsters: MonsterIndexEntry[] | undefined;
  npcs: NpcListRow[];
  hiddenMonsterIds: Set<string>;
}>();

const emit = defineEmits<{ hideMonster: [monsterId: string] }>();

const campaign = useCampaignStore();
const { labelFor } = useSourceTitles();
const listId = useId();
const root = useTemplateRef<HTMLElement>("root");

const query = ref("");
const open = ref(false);
const active = ref(0);

const groups = computed(() =>
  pickerGroups({
    monsters: monsters ?? [],
    npcs,
    campaignId: campaign.activeCampaignId,
    hiddenMonsterIds,
    query: query.value,
  }),
);
const flat = computed(() => [...groups.value.campaign, ...groups.value.library]);
const sections = computed(() => {
  const { campaign: own, library, campaignMore, libraryMore } = groups.value;
  return [
    { label: "This campaign", more: campaignMore, rows: own.map((option, i) => ({ option, index: i })) },
    {
      label: "Library books on in this campaign",
      more: libraryMore,
      rows: library.map((option, i) => ({ option, index: own.length + i })),
    },
  ];
});

const optionId = (index: number) => `${listId}-option-${index}`;

function metaOf(option: CreatureOption): string {
  return [option.cr === null ? null : `CR ${crText(option.cr)}`, labelFor(option.source, option.sourceTitle)]
    .filter(Boolean)
    .join(" · ");
}

function pick(option: CreatureOption) {
  combatants.value = addCreature(combatants.value, option, crypto.randomUUID());
}

async function move(step: number) {
  const count = flat.value.length;
  if (!count) return;
  active.value = (active.value + step + count) % count;
  await nextTick();
  const el = document.getElementById(optionId(active.value));
  if (el) revealInScrollParent(el);
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!open.value) open.value = true;
    else void move(event.key === "ArrowDown" ? 1 : -1);
  } else if (event.key === "Enter") {
    event.preventDefault();
    const option = flat.value[active.value];
    if (open.value && option) pick(option);
  } else if (event.key === "Escape" && open.value) {
    event.preventDefault();
    event.stopPropagation();
    open.value = false;
  }
}

function onFocusOut(event: FocusEvent) {
  const next = event.relatedTarget as Node | null;
  if (!next || !root.value?.contains(next)) open.value = false;
}
</script>
