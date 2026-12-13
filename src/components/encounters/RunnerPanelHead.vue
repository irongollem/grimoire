<template>
  <div class="flex shrink-0 items-center gap-3 border-b border-border px-3 py-2">
    <div class="h-16 w-16 shrink-0 overflow-hidden rounded-md">
      <FocalImage
        :src="portrait.src"
        :placeholder="placeholder"
        :alt="portrait.alt"
        :focal-point="portrait.focalPoint"
        format="square"
        lightbox
        ai-badge="right"
      />
    </div>
    <div class="min-w-0 flex-1">
      <h2 class="truncate text-heading-sm font-bold text-foreground">
        <LookupName v-if="subject" :subject="subject" class="text-heading-sm font-bold text-foreground">{{ combatant.name }}</LookupName>
        <template v-else>{{ combatant.name }}</template>
      </h2>
      <p v-if="descriptor" class="text-caption italic text-muted-foreground" data-testid="panel-descriptor">{{ descriptor }}</p>
      <div v-if="status !== null || returnTo" class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <template v-if="status !== null">
          <AppButton
            variant="outline"
            size="xs"
            :icon="IconPin"
            :active="status === 'pinned'"
            :aria-pressed="status === 'pinned'"
            label="Pin"
            data-testid="panel-pin"
            @click="emit('toggle-pin')"
          />
          <span v-if="status !== 'picked'" class="text-eyebrow text-muted-foreground" data-testid="panel-status">
            {{ status === "pinned" ? "Pinned" : "Follows the turn" }}
          </span>
        </template>
        <AppButton
          v-if="returnTo"
          variant="link"
          size="inline"
          :label="`Back to ${returnTo}'s turn`"
          data-testid="back-to-turn"
          @click="emit('back-to-turn')"
        />
      </div>
    </div>
    <AppButton
      v-if="closable"
      variant="ghost"
      size="icon-sm"
      class="self-start"
      :icon="IconClose"
      aria-label="Close"
      @click="emit('close')"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * The first row of the runner's side panel (#1437 t4): a thumbnail that opens the picture full size, the name, what the
 * creature is, and whether the panel follows the turn. One component for every kind of combatant.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import LookupName from "@/components/common/entity/LookupName.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import { useFormPortraits } from "@/composables/party/useFormPortraits";
import type { PanelFollowStatus } from "@/lib/encounters/panelFollow";
import { IconClose, IconPin } from "@/lib/icons";
import { placeholderUrl } from "@/lib/placeholderFocalPoints";
import type { LookupSubject } from "@/lib/search/lookupSubject";
import { placeholderKind } from "@/lib/wildshapePortrait";
import type { RunCombatant } from "@/types/encounter.types";

const { combatant, descriptor, status, returnTo, closable } = defineProps<{
  combatant: RunCombatant;
  descriptor: string;
  status: PanelFollowStatus | null;
  /** Whose turn it is, when the panel shows someone else. */
  returnTo?: string | null;
  closable: boolean;
}>();

const emit = defineEmits<{ "toggle-pin": []; "back-to-turn": []; close: [] }>();

/** The record behind the name. A hero or a made-up creature has none to read. */
const subject = computed<LookupSubject | null>(() => {
  const { monster_id, npc_id, name } = combatant;
  if (monster_id) return { kind: "monster", id: monster_id, name };
  if (npc_id) return { kind: "npc", id: npc_id, name };
  return null;
});

const portraitOf = useFormPortraits(() => [combatant.wildshape]);
const portrait = computed(() => portraitOf(combatant, combatant.wildshape));
const placeholder = computed(() => placeholderUrl(placeholderKind(combatant, portrait.value)));
</script>
