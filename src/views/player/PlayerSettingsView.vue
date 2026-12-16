<template>
  <div class="max-w-lg space-y-8">
    <PlayerSettingsDisplayName v-if="atTable" />
    <PlayerSettingsInstall />
    <PlayerSettingsSongs />
    <PlayerSettingsCharacterClaim v-if="atTable" />
    <PlayerSettingsSessions v-if="atTable" />
    <PlayerSettingsCalendar v-if="atTable" />
    <PlayerSettingsNavigation v-if="atTable" />
    <PlayerSettingsNotifications />
    <PlayerSettingsAppearance />
    <PicturesSetting />

    <AccountSummarySection link-to="/account" link-label="Manage account &amp; billing →" />

    <!-- Legal -->
    <div class="flex items-center gap-5 pt-2 pb-6">
      <AppButton
        variant="ghost"
        size="inline-touch"
        :href="legalUrl('privacy')"
        target="_blank"
        rel="noopener noreferrer"
        class="text-label"
        label="Privacy Policy"
      />
      <span class="text-border text-xs">·</span>
      <AppButton
        variant="ghost"
        size="inline-touch"
        :href="legalUrl('terms')"
        target="_blank"
        rel="noopener noreferrer"
        class="text-label"
        label="Terms of Service"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useTableUiStore } from "@/aiTable/public/table";
import { useAuthStore } from "@/stores/auth";
import AppButton from "@/components/common/controls/AppButton.vue";
import { legalUrl } from "@/lib/marketing";
import AccountSummarySection from "@/components/account/AccountSummarySection.vue";
import PicturesSetting from "@/components/account/PicturesSetting.vue";
import PlayerSettingsDisplayName from "@/components/player/PlayerSettingsDisplayName.vue";
import PlayerSettingsInstall from "@/components/player/PlayerSettingsInstall.vue";
import PlayerSettingsSongs from "@/components/player/PlayerSettingsSongs.vue";
import PlayerSettingsCharacterClaim from "@/components/player/PlayerSettingsCharacterClaim.vue";
import PlayerSettingsSessions from "@/components/player/PlayerSettingsSessions.vue";
import PlayerSettingsCalendar from "@/components/player/PlayerSettingsCalendar.vue";
import PlayerSettingsNavigation from "@/components/player/PlayerSettingsNavigation.vue";
import PlayerSettingsNotifications from "@/components/player/PlayerSettingsNotifications.vue";
import PlayerSettingsAppearance from "@/components/player/PlayerSettingsAppearance.vue";

const auth = useAuthStore();
const tableUi = useTableUiStore();
// A player with no campaign has no name at a table, no seat to claim for, no sessions and no tabs to order: those
// sections would only offer controls that do nothing (#1437 y6).
const atTable = computed(() => auth.isPlayer || !!tableUi.playingAs);
</script>
