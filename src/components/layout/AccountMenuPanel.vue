<!-- What is in the DM's account menu, the same from the full sidebar and the rail. -->
<template>
  <div class="py-1">
    <!-- Edit name -->
    <div v-if="editingName" class="flex items-center gap-1.5 px-3 py-2">
      <AppInput
        v-model="nameInput"
        size="xs"
        :block="false"
        class="flex-1 min-w-0 text-caption"
        placeholder="Your name"
        @keydown.enter="saveName"
      />
      <AppButton
        variant="ghost"
        size="inline"
        class="shrink-0"
        :icon="IconCheck"
        aria-label="Save display name"
        :disabled="nameSaving"
        @click="saveName"
      />
      <AppButton
        variant="ghost"
        size="inline"
        class="shrink-0"
        :icon="IconClose"
        aria-label="Cancel"
        @click="editingName = false"
      />
    </div>
    <AccountMenuItem v-else :icon="IconEdit" label="Edit display name" @click="startEdit" />

    <!-- Only the rail has this row: the full sidebar has its own button beside the account. -->
    <AccountMenuItem
      v-if="editSidebar"
      :icon="IconDrag"
      label="Edit sidebar"
      @click="emit('edit-sidebar'); emit('close')"
    />

    <div class="border-y border-border py-1">
      <ModeToggle />
    </div>

    <AccountMenuItem :icon="IconUserCircle" label="Account" to="/account" @click="emit('close')" />

    <!-- Billing (DM only) -->
    <AccountMenuItem v-if="auth.isDM" :icon="IconBilling" label="Billing" to="/billing" @click="emit('close')">
      <template #trailing>
        <span v-if="isPro" class="ml-auto text-eyebrow font-semibold text-ink-caution">Pro</span>
      </template>
    </AccountMenuItem>

    <div class="border-t border-border my-1" />

    <AccountMenuItem
      v-if="canInstall"
      :icon="IconDownload"
      label="Install app"
      :tooltip="hasNativePrompt ? 'Add to home screen' : 'Open your browser menu → Add to Home Screen'"
      @click="hasNativePrompt ? (install(), emit('close')) : undefined"
    />

    <AccountMenuItem v-if="showDiscord" :href="discordUrl" label="Join our Discord" @click="emit('close')">
      <template #icon><BrandIcon name="discord" class="h-3.5 w-3.5" /></template>
    </AccountMenuItem>

    <AccountMenuItem :icon="IconBug" label="Report a bug" @click="emit('report-bug'); emit('close')" />

    <AccountMenuItem :icon="IconLogOut" label="Sign out" danger @click="handleSignOut" />

    <!-- Legal -->
    <div class="border-t border-border my-1" />
    <div class="px-3 py-2" @click="emit('close')">
      <LegalFooterLinks />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import BrandIcon from "@/components/brand/BrandIcon.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AccountMenuItem from "@/components/layout/AccountMenuItem.vue";
import LegalFooterLinks from "@/components/layout/LegalFooterLinks.vue";
import ModeToggle from "@/components/layout/ModeToggle.vue";
import { useDiscordInvite } from "@/composables/account/useDiscordInvite";
import { useSubscription } from "@/composables/billing/useSubscription";
import { useUpdateCampaignMember } from "@/composables/campaign/useCampaignMembers";
import { useHotkeys } from "@/composables/useHotkeys";
import { usePwaInstall } from "@/composables/usePwaInstall";
import { IconBilling, IconBug, IconCheck, IconClose, IconDownload, IconDrag, IconEdit, IconLogOut, IconUserCircle } from "@/lib/icons";
import { useAuthStore } from "@/stores/auth";

const { editSidebar = false } = defineProps<{ editSidebar?: boolean }>();
const emit = defineEmits<{ close: []; "report-bug": []; "edit-sidebar": [] }>();

const auth = useAuthStore();
const router = useRouter();
const { isPro } = useSubscription();
const { canInstall, hasNativePrompt, install } = usePwaInstall();
const { url: discordUrl, visible: showDiscord } = useDiscordInvite();
const { mutateAsync: updateMember } = useUpdateCampaignMember();

const displayName = computed(() => auth.membership?.display_name ?? "");
const editingName = ref(false);
const nameInput = ref("");
const nameSaving = ref(false);

// Escape in the name box cancels the edit and nothing more: `dismiss` makes it the newest Escape, so the flyout's own
// Escape (which closes the whole menu) waits for the next press.
useHotkeys(
  () => [{ combo: "escape", description: "Cancel the name edit", hidden: true, dismiss: true, allowInTextEntry: true, handler: () => (editingName.value = false) }],
  { enabled: () => editingName.value },
);

function startEdit() {
  nameInput.value = displayName.value;
  editingName.value = true;
}

async function saveName() {
  const id = auth.membership?.id;
  if (!id) return;
  nameSaving.value = true;
  try {
    await updateMember({ id, update: { display_name: nameInput.value.trim() || null } });
    await auth.refreshMembership();
  } finally {
    nameSaving.value = false;
    editingName.value = false;
  }
}

async function handleSignOut() {
  await auth.signOut();
  router.push({ name: "login" });
}
</script>
