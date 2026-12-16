<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-50" @click="open = false">
      <div
        data-slip class="absolute right-2 top-14 bg-card border border-border rounded-lg shadow-xl overflow-hidden w-52"
        @click.stop
      >
        <ModeToggle size="md" class="px-4 py-2" />
        <AppButton
          v-if="noCampaign && updateAvailable"
          variant="menu"
          size="md"
          block
          label="Reload to update"
          :icon="IconRefresh"
          icon-size="md"
          @click="reloadApp"
        />
        <!-- The sheet the header's campaign switcher opens: a player with no campaign has no switcher to open it. -->
        <AppButton
          v-if="noCampaign"
          variant="menu"
          size="md"
          block
          label="New campaign"
          :icon="IconAdd"
          icon-size="md"
          @click="open = false; appUi.playerCampaignsOpen = true"
        />
        <AppButton
          :to="{ name: 'play-settings' }"
          variant="menu"
          size="md"
          block
          label="Settings"
          :icon="IconSettingsAlt"
          icon-size="md"
          @click="open = false"
        />
        <AppButton
          v-if="showDiscord"
          :href="discordUrl"
          target="_blank"
          rel="noopener"
          variant="menu"
          size="md"
          block
          label="Join our Discord"
          @click="open = false"
        >
          <template #icon><BrandIcon name="discord" class="h-4 w-4" /></template>
        </AppButton>
        <AppButton
          variant="menu"
          size="md"
          block
          label="Report a bug"
          :icon="IconBug"
          icon-size="md"
          @click="open = false; emit('report-bug')"
        />
        <AppButton
          variant="menu"
          tone="danger"
          size="md"
          block
          label="Sign Out"
          :icon="IconLogOut"
          icon-size="md"
          @click="open = false; handleSignOut()"
        />
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
/** The player's account menu (the hamburger's dropdown). The bug report it asks for is the layout's to show. */
import { useRouter } from "vue-router";
import BrandIcon from "@/components/brand/BrandIcon.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import ModeToggle from "@/components/layout/ModeToggle.vue";
import { useDiscordInvite } from "@/composables/account/useDiscordInvite";
import { reloadApp, updateAvailable } from "@/composables/useAppUpdate";
import { IconAdd, IconBug, IconLogOut, IconRefresh, IconSettingsAlt } from "@/lib/icons";
import { useAuthStore } from "@/stores/auth";
import { useAppUiStore } from "@/stores/ui/app";

const { noCampaign = false } = defineProps<{
  /** There is no nav and no campaign switcher, so this menu offers a waiting build and a new campaign. */
  noCampaign?: boolean;
}>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ "report-bug": [] }>();

const auth = useAuthStore();
const appUi = useAppUiStore();
const router = useRouter();
// Players are where child accounts live, so this menu is the one the
// child-account gate in useDiscordInvite matters most for.
const { url: discordUrl, visible: showDiscord } = useDiscordInvite();

async function handleSignOut() {
  await auth.signOut();
  router.push({ name: "login" });
}
</script>
