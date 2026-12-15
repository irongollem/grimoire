<!-- The full sidebar's list of pages: the DM's own order, or every page with Hide and drag while it is being edited. -->
<template>
  <nav aria-label="Main" class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
    <NavGroupSection
      v-for="group in shownGroups"
      :id="group.id"
      :key="group.id"
      :label="group.label"
      :folded="isFolded(group.id)"
      :editing="editing"
      :count="group.items.length"
      :holds-page="group.items.some((item) => route.path.startsWith(item.to))"
      @toggle="toggleFold(group.id)"
    >
      <SidebarEditList v-if="editing" :group-id="group.id" />
      <template v-else>
        <NavItem v-for="item in group.items" :key="item.to" :item="item" />
      </template>
    </NavGroupSection>

    <!-- App admins only -->
    <template v-if="auth.isAppAdmin">
      <p class="px-2 pt-2 pb-0.5 text-label-lg font-bold text-muted-foreground">System</p>
      <NavItem :item="ADMIN" />
    </template>
  </nav>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import { useRoute } from "vue-router";
import NavGroupSection from "@/components/layout/NavGroupSection.vue";
import NavItem from "@/components/layout/NavItem.vue";
import { ADMIN } from "@/components/layout/adminNavItem";
import { useDmNavPrefs } from "@/composables/nav/useDmNavPrefs";
import { useAuthStore } from "@/stores/auth";

// Only an edit needs the drag list, and the sidebar is in the boot.
const SidebarEditList = defineAsyncComponent(() => import("@/components/layout/SidebarEditList.vue"));

const route = useRoute();
const auth = useAuthStore();
const { groups, editGroups, isFolded, toggleFold, editing } = useDmNavPrefs();

const shownGroups = computed(() => (editing.value ? editGroups.value : groups.value));
</script>
