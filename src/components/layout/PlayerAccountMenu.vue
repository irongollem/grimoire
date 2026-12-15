<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-50" @click="open = false">
      <div
        data-slip class="absolute right-2 top-14 bg-card border border-border rounded-lg shadow-xl overflow-hidden w-44"
        @click.stop
      >
        <ModeToggle class="px-4 py-3" />
        <AppButton
          v-if="offerReload && updateAvailable"
          variant="menu"
          size="sm"
          block
          label="Reload to update"
          :icon="IconRefresh"
          icon-size="md"
          @click="reloadApp"
        />
        <AppButton
          :to="{ name: 'play-settings' }"
          variant="menu"
          size="sm"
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
          size="sm"
          block
          label="Join our Discord"
          @click="open = false"
        >
          <template #icon><BrandIcon name="discord" class="h-4 w-4" /></template>
        </AppButton>
        <AppButton
          variant="menu"
          size="sm"
          block
          label="Report a bug"
          :icon="IconBug"
          icon-size="md"
          @click="open = false; emit('report-bug')"
        />
        <AppButton
          variant="menu"
          tone="danger"
          size="sm"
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
import { IconBug, IconLogOut, IconRefresh, IconSettingsAlt } from "@/lib/icons";
import { useAuthStore } from "@/stores/auth";

const { offerReload = false } = defineProps<{
  /** The layout has no nav to offer a waiting build from, so this menu does. */
  offerReload?: boolean;
}>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ "report-bug": [] }>();

const auth = useAuthStore();
const router = useRouter();
// Players are where child accounts live, so this menu is the one the
// child-account gate in useDiscordInvite matters most for.
const { url: discordUrl, visible: showDiscord } = useDiscordInvite();

async function handleSignOut() {
  await auth.signOut();
  router.push({ name: "login" });
}
</script>
