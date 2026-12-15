<template>
  <SegmentedControl
    v-if="offers('item-vault')"
    :model-value="active"
    :options="OPTIONS"
    size="sm"
    class="mb-4"
    @update:model-value="go"
  />
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import SegmentedControl, { type SegmentedOption } from "@/components/common/controls/SegmentedControl.vue";
import { useGameSystem } from "@/composables/rules/useGameSystem";

// The Vault is two pages with one tab strip: Items (/vault) and Loot tables (/loot-tables).
// The tab is the route, so it survives a reload. Where the system has no Vault (Generic) the
// strip is not drawn: Loot tables is then a page of its own, reached from the nav.
type VaultTab = "items" | "loot-tables";
const OPTIONS: SegmentedOption<VaultTab>[] = [
  { value: "items", label: "Items" },
  { value: "loot-tables", label: "Loot tables" },
];
const TARGET: Record<VaultTab, string> = { items: "/vault", "loot-tables": "/loot-tables" };

const { offers } = useGameSystem();
const route = useRoute();
const router = useRouter();
const active = computed<VaultTab>(() => (route.path.startsWith("/loot-tables") ? "loot-tables" : "items"));
function go(tab: VaultTab) {
  if (tab !== active.value) void router.push(TARGET[tab]);
}
</script>
