<template>
  <div class="flex shrink-0 items-center gap-3 border-b border-border px-3 py-2">
    <CombatantPortrait :combatant="combatant" :factions="store.factions" size="lg" lightbox ai-badge="right" />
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
    <!-- OverflowMenu renders two roots (trigger and teleported menu), so it cannot take the class itself. -->
    <div v-if="removable" class="self-start">
      <OverflowMenu
        variant="ghost"
        :label="`More actions for ${combatant.name}`"
        :items="MENU"
        size="icon-sm"
        @select="emit('remove')"
      />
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
 * The first row of the runner's side panel (#1437 t4): a round portrait that opens the picture full size, the name, what the
 * creature is, and whether the panel follows the turn. One component for every kind of combatant.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import LookupName from "@/components/common/entity/LookupName.vue";
import CombatantPortrait from "@/components/encounters/CombatantPortrait.vue";
import OverflowMenu, { type OverflowMenuEntry } from "@/components/common/overlays/OverflowMenu.vue";
import type { PanelFollowStatus } from "@/lib/encounters/panelFollow";
import { IconClose, IconPin } from "@/lib/icons";
import type { LookupSubject } from "@/lib/search/lookupSubject";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";

const { combatant, descriptor, status, returnTo, closable } = defineProps<{
  combatant: RunCombatant;
  descriptor: string;
  status: PanelFollowStatus | null;
  /** Whose turn it is, when the panel shows someone else. */
  returnTo?: string | null;
  closable: boolean;
}>();

const emit = defineEmits<{ "toggle-pin": []; "back-to-turn": []; close: []; remove: [] }>();

/** The record behind the name. A hero or a made-up creature has none to read. */
const subject = computed<LookupSubject | null>(() => {
  const { monster_id, npc_id, name } = combatant;
  if (monster_id) return { kind: "monster", id: monster_id, name };
  if (npc_id) return { kind: "npc", id: npc_id, name };
  return null;
});

const store = useEncounterRunStore();

const MENU: OverflowMenuEntry[] = [{ key: "remove", label: "Remove from the fight…", danger: true }];

/** A monster, NPC or companion can be taken out; a party member is the table's, never the DM's to remove from here. */
const removable = computed(() => !combatant.party_member_id || !!combatant.companion_id);
</script>
