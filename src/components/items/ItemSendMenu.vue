<template>
  <div class="relative">
    <!-- Transparent click-outside overlay -->
    <div v-if="open" class="fixed inset-0 z-10" @click="open = false" />

    <!--
      "Hand out…", not "Send to…" (#895). This menu puts the *item* in front of
      the table; `EntitySendMenu` sends the *record* elsewhere (Scriptorium,
      another campaign) and owns "Send to…" app-wide. The item header shows this
      one in view mode and that one in edit mode, so the two never stand side by
      side — but one label meaning two unrelated things depending on which mode
      you are in is the same collision, spread over time instead of space.
    -->
    <AppButton
      variant="subtle"
      size="md"
      :icon="IconHand"
      :icon-right="IconChevronDown"
      label="Hand out…"
      @click="open = !open"
    />

    <div
      v-if="open"
      data-slip class="absolute right-0 top-full mt-1.5 bg-card border border-border rounded-md shadow-lg z-20 py-1 overflow-hidden"
      :class="needsBase ? 'w-72' : 'w-52'"
    >
      <!-- An entry that comes on bases is handed out on one of them (#1359) -->
      <div v-if="needsBase" class="border-b border-border/50 px-3 py-2">
        <BasePicker v-model="chosen" :entry-id="entryId" :bases="bases" />
      </div>

      <!-- Party stash -->
      <AppButton
        variant="menu"
        size="sm"
        block
        class="rounded-none"
        :disabled="isAddingToStash || !handed"
        :label="isAddingToStash ? 'Adding…' : 'Add to Party Stash'"
        @click="addToStash"
      >
        <template #icon>
          <IconArchive class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </template>
      </AppButton>

      <!-- Assign to player -->
      <div>
        <AppButton
          variant="menu"
          size="sm"
          block
          class="rounded-none"
          @click="showPlayerPicker = !showPlayerPicker"
        >
          <template #icon>
            <IconUser class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </template>
          <span class="flex-1 text-left">Assign to Player</span>
          <IconChevronRight
            class="h-3 w-3 text-muted-foreground shrink-0 transition-transform"
            :class="{ 'rotate-90': showPlayerPicker }"
          />
        </AppButton>

        <div v-if="showPlayerPicker" class="border-t border-border/50 bg-muted/40">
          <p v-if="!party?.length" class="px-4 py-2 text-caption text-muted-foreground italic">
            No party members yet.
          </p>
          <AppButton
            v-for="member in party"
            :key="member.id"
            variant="menu"
            size="body"
            block
            class="rounded-none"
            :disabled="assigningTo === member.id || !handed"
            :label="assigningTo === member.id ? 'Adding…' : member.name"
            @click="assignToPlayer(member)"
          />
        </div>
      </div>

      <div class="border-t border-border/50 my-1" />

      <!-- Quality the item arrives at (stash, player or chat drop) -->
      <div class="flex items-center justify-between gap-2 px-3 py-1.5">
        <span class="text-caption text-muted-foreground">Quality</span>
        <AppSelect
          v-model="quality"
          tone="default"
          size="caption"
          weight="normal"
          aria-label="Quality to hand out"
        >
          <option v-for="q in ITEM_QUALITIES" :key="q" :value="q">{{ QUALITY_LABELS[q] }}</option>
        </AppSelect>
      </div>

      <div class="border-t border-border/50 my-1" />

      <!-- Drop in chat -->
      <AppButton
        variant="menu"
        size="sm"
        block
        class="rounded-none"
        :disabled="isDroppingInChat || !handed"
        :label="isDroppingInChat ? 'Dropping…' : 'Drop in Chat'"
        @click="dropInChat"
      >
        <template #icon>
          <IconComment class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </template>
      </AppButton>
    </div>

    <!-- Brief confirmation -->
    <Transition name="fade">
      <span v-if="confirmation" class="absolute right-0 -bottom-6 whitespace-nowrap text-caption text-primary">
        {{ confirmation }}
      </span>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { IconArchive, IconChevronDown, IconChevronRight, IconComment, IconHand, IconUser } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import BasePicker from "@/components/items/BasePicker.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { ITEM_QUALITIES, QUALITY_LABELS } from "@/lib/items/quality";
import type { ItemQuality } from "@/types/inventory.types";
import { useAppUiStore } from "@/stores/ui/app";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useAddInventoryItem } from "@/composables/items/usePartyInventory";
import { useDropItem } from "@/composables/campaign/useLootDropChoice";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { useBaseChoice } from "@/composables/items/useBaseChoice";
import { useItemsByIds } from "@/composables/items/useItemsByIds";
import { itemRefColumns } from "@/lib/itemRef";
import type { Item } from "@/types/item.types";
import type { PartyMember } from "@/types/party.types";

const props = defineProps<{ item: Item }>();

const appUi = useAppUiStore();
const { data: party } = useActiveParty();
const { mutateAsync: addInventoryItem } = useAddInventoryItem();
const { dropItem } = useDropItem();
const { reportChatFailure } = useChatSendFailure();

// The item as it is handed out: an entry with bases only on the base chosen here (#1359), read composed.
const { entryId, bases, needsBase, reference, chosen } = useBaseChoice(
  () => props.item.id,
  () => [props.item],
);
const { data: composed } = useItemsByIds(() => (needsBase.value ? [reference.value] : []));
const handed = computed<Item | null>(() => {
  if (!needsBase.value) return props.item;
  return reference.value === null ? null : (composed.value.get(reference.value) ?? null);
});

const open = ref(false);
const showPlayerPicker = ref(false);
const isAddingToStash = ref(false);
const assigningTo = ref<string | null>(null);
const isDroppingInChat = ref(false);
const confirmation = ref("");
const quality = ref<ItemQuality>("standard");

function showConfirmation(msg: string) {
  confirmation.value = msg;
  setTimeout(() => { confirmation.value = ""; }, 2500);
}

function tiptapToPlainText(content: string): string {
  try {
    const doc = JSON.parse(content) as { type: string; text?: string; content?: unknown[] };
    function extract(node: { type: string; text?: string; content?: unknown[] }): string {
      if (node.type === "text") return node.text ?? "";
      if (node.content) {
        const inner = (node.content as typeof node[]).map(extract).join("");
        return node.type === "paragraph" ? inner + " " : inner;
      }
      return "";
    }
    return extract(doc).trim();
  } catch {
    return typeof content === "string" ? content.slice(0, 200) : "";
  }
}

async function addToStash() {
  const item = handed.value;
  if (!item) return;
  isAddingToStash.value = true;
  try {
    await addInventoryItem({
      ...itemRefColumns(item.id),
      name: item.name,
      quantity: 1,
      carried_by: null,
      location: "backpack",
      slot: null,
      is_container: false,
      container_id: null,
      is_attuned: false,
      is_equipped: false,
      notes: null,
      quality: quality.value,
      is_identified: item.rarity === 'mundane',
    });
    open.value = false;
    showConfirmation("Added to party stash");
  } finally {
    isAddingToStash.value = false;
  }
}

async function assignToPlayer(member: PartyMember) {
  const item = handed.value;
  if (!item) return;
  assigningTo.value = member.id;
  try {
    await addInventoryItem({
      ...itemRefColumns(item.id),
      name: item.name,
      quantity: 1,
      carried_by: member.id,
      location: "backpack",
      slot: null,
      is_container: false,
      container_id: null,
      is_attuned: false,
      is_equipped: false,
      notes: null,
      quality: quality.value,
      is_identified: item.rarity === 'mundane',
    });
    open.value = false;
    showConfirmation(`Assigned to ${member.name}`);
  } finally {
    assigningTo.value = null;
  }
}

async function dropInChat() {
  const item = handed.value;
  if (!item) return;
  isDroppingInChat.value = true;
  try {
    // A non-mundane item arrives unidentified (mirrors `is_identified` above), so
    // the public drop card must show only the mundane appearance — never the
    // identified art/description, which would spoil it in the chat payload.
    const unidentified = item.rarity !== "mundane";
    const imageUrl = unidentified ? item.mundane_image_url : item.image_url;
    const descSource = unidentified ? item.mundane_description : item.description;
    const description = descSource
      ? tiptapToPlainText(descSource).slice(0, 200) || null
      : null;
    // False: the DM cancelled the Need or Greed prompt. Nothing was posted, so the menu stays.
    const dropped = await dropItem(
      item.name,
      item.id,
      1,
      item.rarity,
      {
        imageUrl,
        description,
        isContainer: item.tags?.includes("container") ?? false,
        quality: quality.value,
      },
    );
    if (!dropped) return;
    open.value = false;
    appUi.openChat();
  } catch (e) {
    reportChatFailure(e, "drop the item to the chat");
  } finally {
    isDroppingInChat.value = false;
  }
}
</script>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
