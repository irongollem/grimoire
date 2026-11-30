<template>
  <PageHeader
    :title="isNew ? 'New Deity' : deity?.name || 'Loading…'"
    :description="deity?.titles ?? undefined"
  >
    <template #actions>
      <!-- View / Edit toggle (existing deities only) -->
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
        v-if="!isEditing && deity?.id"
        :name="deity.name"
        :audience="deity.audience"
        :audience-members="deity.audience_members"
        :book-entry="{ type: 'deity', id: deity.id }"
        @change="revealDeity($event)"
      />

      <!-- Edit-mode actions -->
      <template v-if="isEditing && deityEditor">
        <PageHeaderAction
          v-if="deity?.id"
          label="Delete"
          :icon="IconDelete"
          variant="destructive"
          @click="deityEditor.handleDelete()"
        />
        <PageHeaderAction
          :disabled="deityEditor.isSaving"
          :label="deityEditor.isSaving ? 'Saving…' : isNew ? 'Create Deity' : 'Save Changes'"
          :mobile-label="deityEditor.isSaving ? 'Saving…' : isNew ? 'Create' : 'Save'"
          variant="primary"
          :collapse-label-on-mobile="false"
          @click="deityEditor.handleSave()"
        />
      </template>
    </template>

    <div v-if="loading" class="flex justify-center py-16">
      <LoadingSpinner />
    </div>

    <template v-else>
      <DeityEditor
        v-if="isNew || isEditing"
        :key="deity?.id ?? 'new'"
        ref="deityEditor"
        :deity="deity ?? null"
        :is-new="isNew"
      />
      <DeitySheet
        v-else-if="deity"
        :key="deity.id"
        :deity="deity"
      />
      <!-- Outside the editor/sheet switch so it stays mounted in both modes. -->
      <div v-if="!isNew && deity" class="mt-8">
        <DmNoteBox type="deity" :id="deity.id" :label="deity.name" />
      </div>
    </template>
  </PageHeader>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { IconDelete, IconDocument, IconEdit } from '@/lib/icons';
import { useDeity, useUpdateDeity } from "@/composables/deities/useDeities";
import PageHeader from "@/components/common/list/PageHeader.vue";
import PageHeaderAction from "@/components/common/list/PageHeaderAction.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import DeityEditor from "@/components/deities/DeityEditor.vue";
import DeitySheet from "@/components/deities/DeitySheet.vue";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import AudienceValueRevealControl from "@/components/common/reveal/AudienceValueRevealControl.vue";
import type { AudienceValue } from "@/types/audience.types";

const route     = useRoute();
const router    = useRouter();
const isNew     = computed(() => route.name === "deity-new");
const isEditing = computed(() => isNew.value || route.query.edit === "true");
const id        = computed(() => (isNew.value ? "" : (route.params.id as string)));

const { data: deity, isLoading: deityLoading } = useDeity(id);
const loading = computed(() => !isNew.value && deityLoading.value);

const deityEditor = ref<InstanceType<typeof DeityEditor> | null>(null);
const updateDeity = useUpdateDeity();

async function revealDeity(next: AudienceValue) {
  if (!deity.value?.id) return;
  await updateDeity.mutateAsync({ id: deity.value.id, update: next });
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
