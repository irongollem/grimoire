<template>
  <AppButton
    v-if="shown"
    variant="outline"
    size="icon-sm"
    class="shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
    :icon="IconDiceRoll"
    aria-label="Roll a name"
    tooltip="Roll a name"
    data-testid="character-name-die"
    @click="ask.openNames()"
  />
</template>

<script setup lang="ts">
/**
 * The die beside a character's Name field (#1449, design frame 10): opens the player's Familiar on its Name card, which
 * writes the name picked there into the field. A character with no table has no campaign's books to build names from,
 * so it has no die.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useCanOpenPlayerFamiliar } from "@/composables/ask/useFamiliarAccess";
import { useContentScope } from "@/composables/rules/useRuleset";
import { IconDiceRoll } from "@/lib/icons";
import { useAskUiStore } from "@/stores/ui/ask";

const ask = useAskUiStore();
const canOpen = useCanOpenPlayerFamiliar();
const { standalone } = useContentScope();
const shown = computed(() => canOpen.value && !standalone.value);
</script>
