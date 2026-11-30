<template>
  <PageHeader :title="isNew ? 'New Pantheon' : pantheon?.name || 'Loading…'">
    <template #actions>
      <!-- View / Edit toggle (existing pantheons only) -->
      <template v-if="!isNew">
        <PageHeaderAction
          v-if="!isEditing"
          label="Edit"
          :icon="IconEdit"
          @click="startEditing"
        />
        <PageHeaderAction
          v-else
          label="View"
          :icon="IconDocument"
          @click="stopEditing"
        />
      </template>

      <!-- View-mode: instant reveal -->
      <AudienceValueRevealControl
        v-if="!isEditing && pantheon?.id"
        :name="pantheon.name"
        :audience="pantheon.audience"
        :audience-members="pantheon.audience_members"
        :book-entry="{ type: 'pantheon', id: pantheon.id }"
        @change="revealPantheon($event)"
      />

      <!-- Edit-mode actions -->
      <template v-if="isEditing && pantheonEditor">
        <PageHeaderAction
          v-if="pantheon?.id"
          label="Delete"
          :icon="IconDelete"
          variant="destructive"
          @click="pantheonEditor.handleDelete()"
        />
        <PageHeaderAction
          :disabled="pantheonEditor.isSaving"
          :label="pantheonEditor.isSaving ? 'Saving…' : isNew ? 'Create Pantheon' : 'Save Changes'"
          :mobile-label="pantheonEditor.isSaving ? 'Saving…' : isNew ? 'Create' : 'Save'"
          variant="primary"
          :collapse-label-on-mobile="false"
          @click="pantheonEditor.handleSave()"
        />
      </template>
    </template>

    <div v-if="loading" class="flex justify-center py-16">
      <LoadingSpinner />
    </div>

    <template v-else>
      <PantheonEditor
        v-if="isNew || isEditing"
        :key="pantheon?.id ?? 'new'"
        ref="pantheonEditor"
        :pantheon="pantheon ?? null"
        :is-new="isNew"
      />
      <PantheonSheet
        v-else-if="pantheon"
        :key="pantheon.id"
        :pantheon="pantheon"
      />
    </template>
  </PageHeader>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { IconDelete, IconDocument, IconEdit } from '@/lib/icons';
import { usePantheon, useUpdatePantheon } from "@/composables/deities/useDeities";
import PageHeader from "@/components/common/list/PageHeader.vue";
import PageHeaderAction from "@/components/common/list/PageHeaderAction.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import PantheonEditor from "@/components/pantheons/PantheonEditor.vue";
import PantheonSheet from "@/components/pantheons/PantheonSheet.vue";
import AudienceValueRevealControl from "@/components/common/reveal/AudienceValueRevealControl.vue";
import type { AudienceValue } from "@/types/audience.types";

const route     = useRoute();
const router    = useRouter();
const isNew     = computed(() => route.name === "pantheon-new");
const isEditing = computed(() => isNew.value || route.query.edit === "true");
const id        = computed(() => (isNew.value ? "" : (route.params.id as string)));

const { data: pantheon, isLoading: pantheonLoading } = usePantheon(id);
const loading = computed(() => !isNew.value && pantheonLoading.value);

const pantheonEditor = ref<InstanceType<typeof PantheonEditor> | null>(null);
const updatePantheon = useUpdatePantheon();

async function revealPantheon(next: AudienceValue) {
  if (!pantheon.value?.id) return;
  await updatePantheon.mutateAsync({ id: pantheon.value.id, update: next });
}

function startEditing() {
  router.replace({ query: { ...route.query, edit: "true" } });
}
function stopEditing() {
  const q = { ...route.query };
  delete q.edit;
  router.replace({ query: q });
}
</script>
