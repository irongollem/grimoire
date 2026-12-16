<template>
  <PageHeader
    :title="item?.name ?? 'New Item'"
    :description="item ? subtitle : 'Fill in the details to add an item to your vault'"
  >
    <template #actions>
      <!-- SRD/shared items are strictly read-only in the vault; cloning mints
           an owned, editable copy that shadows the shared row afterwards.
           Read-only is about editing, not handing out: every action in the
           "Give to…" menu takes a library id (`itemRefColumns`, the drop's
           `library_item_id`, the base picker of #1359), so a DM hands out an
           iron ingot without cloning it first. -->
      <template v-if="!isNewItem && isShared">
        <ItemSendMenu v-if="item" :item="item" />
        <PageHeaderAction
          variant="primary"
          :label="isCloning ? 'Cloning…' : 'Clone to customize'"
          :disabled="isCloning"
          :icon="IconCopy"
          @click="cloneToCustomize"
        />
      </template>

      <!-- View-mode controls (existing, owned items only) -->
      <template v-if="!isNewItem && !isShared && !isEditing">
        <ItemSendMenu v-if="item" :item="item" />
        <!-- A co-DM's view of the owner's personal item (#590): no Edit, since
             an UPDATE on it matches nothing under RLS. Copying inserts a new
             row under the caller, which is allowed. -->
        <PageHeaderAction
          v-if="isReadOnly"
          label="Copy to campaign…"
          :icon="IconCopy"
          @click="openCopy"
        />
        <PageHeaderAction
          v-else
          label="Edit"
          :icon="IconEdit"
          @click="startEditing"
        />
      </template>

      <!-- Edit-mode actions (owned items only; shared rows never enter edit mode) -->
      <template v-if="isEditing && itemDetail">
        <PageHeaderAction
          v-if="!isNewItem"
          label="View"
          :icon="IconDocument"
          @click="stopEditing"
        />
        <!-- Scriptorium export and Copy to campaign used to stand here as two
             separate buttons; #895 folds this editor's pair into the same
             EntitySendMenu the NPC editor already uses — both are "send this
             record elsewhere" actions sharing one verb, not two different ones. -->
        <EntitySendMenu
          v-if="item"
          :sending-to-scriptorium="itemDetail.isSendingToScriptorium"
          @scriptorium="itemDetail.sendToScriptorium()"
          @copy="openCopy"
        />
        <PageHeaderAction
          v-if="item"
          :label="itemDetail.isCloning ? 'Cloning…' : 'Clone'"
          :disabled="itemDetail.isCloning"
          :icon="IconCopy"
          @click="itemDetail.cloneItem()"
        />
        <PageHeaderAction
          v-if="item"
          variant="destructive"
          :label="itemDetail.isDeleting ? 'Deleting…' : 'Delete'"
          :disabled="itemDetail.isDeleting"
          :icon="IconDelete"
          @click="itemDetail.confirmDelete()"
        />
        <PageHeaderAction
          variant="primary"
          :disabled="itemDetail.isSaving || !itemDetail.canSave"
          :label="itemDetail.isSaving ? 'Saving…' : item ? 'Save' : 'Create'"
          :mobile-label="itemDetail.isSaving ? 'Saving…' : item ? 'Save' : 'Create'"
          :icon="IconSave"
          :collapse-label-on-mobile="false"
          @click="itemDetail.save()"
        />
      </template>
    </template>

    <div v-if="isLoading" class="flex justify-center py-16">
      <LoadingSpinner />
    </div>
    <template v-else>
      <ReadOnlyLibraryNote v-if="isReadOnly" class="mb-4" />
      <ItemSheet v-if="!isEditing && item" :item="item" />
      <ItemDetail
        v-else
        ref="itemDetail"
        :key="id"
        :item="isNewItem ? null : (item ?? null)"
        :prefill-name="isNewItem ? (route.query.name as string | undefined) : undefined"
      />
      <DmNoteBox v-if="item && !isNewItem && !isShared" class="mt-6" type="item" :id="item.id" :label="item.name" :readonly="isReadOnly" />
    </template>

    <CopyToCampaignDialog
      v-if="item"
      :open="copyOpen"
      table="items"
      :ids="copyIds"
      label="item"
      @close="copyOpen = false"
      @copied="onCopied"
    />
  </PageHeader>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { IconCopy, IconDelete, IconDocument, IconEdit, IconSave } from '@/lib/icons';
import { useResolvedItem, useCustomizeLibraryItem } from "@/composables/items/useItems";
import { useToast } from "@/composables/useToast";
import { entryIdOf } from "@/lib/itemRef";
import { ITEM_TYPE_LABELS, ITEM_RARITY_LABELS } from "@/types/item.types";
import PageHeader from "@/components/common/list/PageHeader.vue";
import PageHeaderAction from "@/components/common/list/PageHeaderAction.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import CopyToCampaignDialog from "@/components/common/overlays/CopyToCampaignDialog.vue";
import { useCopyEntityToCampaign } from "@/composables/campaign/useCopyEntityToCampaign";
import ReadOnlyLibraryNote from "@/components/common/entity/ReadOnlyLibraryNote.vue";
import { isReadOnlyLibraryRow } from "@/composables/campaign/campaignLibraryScope";
import { useAuthStore } from "@/stores/auth";
import DmNoteBox from "@/components/notes/DmNoteBox.vue";
import ItemDetail from "@/components/items/ItemDetail.vue";
import ItemSheet from "@/components/items/ItemSheet.vue";
import ItemSendMenu from "@/components/items/ItemSendMenu.vue";
import EntitySendMenu from "@/components/common/entity/EntitySendMenu.vue";

const route = useRoute();
const router = useRouter();
const toast = useToast();

const isNewItem = computed(() => route.name === "item-new");
// A link to a held item (`entry@base`) opens its entry: the page reads and edits the entry, never a composed copy.
const id = computed(() => (isNewItem.value ? "" : entryIdOf(route.params.id as string)));

const { data: resolvedData, isLoading: itemLoading } = useResolvedItem(id);
const item = computed(() => resolvedData.value?.item ?? null);
// Shared/SRD rows are strictly read-only — ?edit=true is never honored for them.
const isShared = computed(() => resolvedData.value?.isShared === true);
// A co-DM reads the owner's personal library rows but never edits them (#590);
// `?edit=true` is not honoured for one either.
const auth = useAuthStore();
const isReadOnly = computed(
  () => !!item.value && !isShared.value && isReadOnlyLibraryRow(item.value, auth.user?.id ?? null),
);
const isEditing = computed(
  () => !isShared.value && !isReadOnly.value && (isNewItem.value || route.query.edit === "true"),
);

const itemDetail = ref<InstanceType<typeof ItemDetail> | null>(null);

function startEditing() {
  router.replace({ query: { ...route.query, edit: "true" } });
}
function stopEditing() {
  const q = { ...route.query };
  delete q.edit;
  router.replace({ query: q });
}

const isLoading = computed(() => !isNewItem.value && itemLoading.value);

const { customizeLibraryItem } = useCustomizeLibraryItem();
const isCloning = ref(false);
async function cloneToCustomize() {
  if (!item.value) return;
  isCloning.value = true;
  try {
    const clone = await customizeLibraryItem(item.value);
    router.replace(`/vault/${clone.id}?edit=true`);
  } catch (e) {
    toast.error(toast.fromError(e, "Failed to clone item. Please try again."));
  } finally {
    isCloning.value = false;
  }
}

// ── Copy to campaign (#598) ───────────────────────────────────────────────────
// "Clone" above stays on this page's own navigation, since that one does
// land in this scope — see useCopyEntityToCampaign's docstring for why a
// copy to another campaign does not.
const { copyOpen, copyIds, openCopy, onCopied } = useCopyEntityToCampaign({
  entity: () => item.value,
  noun: "item",
});

const subtitle = computed(() => {
  if (!item.value) return "";
  const parts: string[] = [];
  if (item.value.item_type) parts.push(ITEM_TYPE_LABELS[item.value.item_type] ?? item.value.item_type);
  if (item.value.rarity) parts.push(ITEM_RARITY_LABELS[item.value.rarity] ?? item.value.rarity);
  return parts.join(" · ");
});
</script>
