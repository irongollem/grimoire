<template>
  <PageHeader :title="offers('item-vault') ? 'Vault' : 'Loot tables'" description="Drop tables for a hoard or a monster">
    <template #title-suffix>
      <ManualHelpLink page="vault-loot-tables" />
    </template>

    <template #actions>
      <ListActionButton
        v-if="rulesAiAvailable"
        :icon="IconGenerate"
        label="Generate"
        @click="openGenerator('loot_table')"
      />
      <ListCreateButton label="New Loot Table" mobile-label="Loot Table" to="/loot-tables/new" />
      <ListLayoutToggle v-model="layout" />
    </template>

    <VaultTabs />
    <LootTablesList />
  </PageHeader>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconGenerate } from "@/lib/icons";
import { useOpenGenerator } from "@/composables/ask/useOpenGenerator";
import { useGameSystem } from "@/composables/rules/useGameSystem";
import { useListLayout } from "@/composables/useListLayout";
import { useCampaignStore } from "@/stores/campaign";
import PageHeader from "@/components/common/list/PageHeader.vue";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import ListActionButton from "@/components/common/list/ListActionButton.vue";
import ListCreateButton from "@/components/common/list/ListCreateButton.vue";
import ManualHelpLink from "@/components/common/ManualHelpLink.vue";
import LootTablesList from "@/components/items/LootTablesList.vue";
import VaultTabs from "@/components/items/VaultTabs.vue";

const { open: openGenerator } = useOpenGenerator();
const { offers } = useGameSystem();
const campaignStore = useCampaignStore();
const rulesAiAvailable = computed(() => campaignStore.isAiEnabled && offers("rules-ai"));
// The same layout key LootTablesList's grid reads.
const layout = useListLayout("loot-tables", "grid");
</script>
