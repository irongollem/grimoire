<template>
  <MobileSheet :open="open" title="All sections" show-until="sidenav" @update:open="emit('update:open', $event)">
    <!-- Active campaign + switcher — the desktop sidebar (hidden sidenav:flex)
         is the only other place this lives, so mobile/PWA DMs get it here.
         Full-bleed to align with the sheet's title divider. -->
    <CampaignSwitcher class="-mx-4 mb-4" />

    <!-- The create path in Play mode, whose center FAB is the dice roller, not
         "+". Quick create stays on the page; the page's own "New …" (from
         useBarCreate) shows beside it only where the sheet does not cover it. -->
    <div v-if="pageCreate || hasCampaign" class="mb-4 flex flex-col gap-2">
      <AppButton
        v-if="pageCreate"
        variant="primary"
        size="lg"
        block
        class="font-bold"
        :icon="IconAdd"
        icon-size="md"
        :label="pageCreate.label"
        @click="onCreate"
      />
      <AppButton
        v-if="hasCampaign"
        :variant="pageCreate ? 'outline' : 'primary'"
        size="lg"
        block
        class="font-bold"
        :icon="IconAdd"
        icon-size="md"
        label="Quick create"
        data-test="quick-create"
        @click="onQuickCreate"
      />
    </div>

    <!-- The campaign session -->
    <div class="mb-4">
      <SessionRail size="md" />
      <p v-if="appUi.dmMode !== 'play'" class="mt-1.5 px-1 text-caption-sm text-muted-foreground">
        The table bar shows while a session runs.
      </p>
    </div>

    <!-- All sections as icon tiles, grouped by area -->
    <div class="flex flex-col gap-4">
      <div v-for="group in groups" :key="group.label">
        <p
          class="px-1 pb-2 text-eyebrow font-bold uppercase text-muted-foreground/60"
        >
          {{ group.label }}
        </p>
        <div class="grid grid-cols-4 gap-2">
          <button
            v-for="item in group.items"
            :key="item.to"
            type="button"
            class="relative flex flex-col items-center gap-1.5 rounded-xl border px-1 py-3 text-center transition-colors"
            :class="[
              navItemClaims(item, route.path)
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'border-border bg-card text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
              item.requiresCampaign && !hasCampaign ? 'pointer-events-none opacity-40' : '',
            ]"
            v-prefetch="item.to"
            @click="navigate(item)"
          >
            <component :is="item.icon" class="h-5 w-5 shrink-0" />
            <span class="text-label leading-tight">{{ item.label }}</span>
            <AppButton v-if="item.beta" as="span" variant="tinted" size="xs" tone="info" emphasis="outline" label="Beta" />
            <!-- Gold dot: on the bar for the active mode -->
            <span
              v-if="barRoutes.includes(item.to)"
              class="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-primary"
              title="On the bar"
            />
          </button>
        </div>
      </div>
    </div>

    <div class="mt-4 flex items-center justify-center gap-3 px-1">
      <p class="text-caption-sm text-muted-foreground/60">
        Dot = on the {{ appUi.dmMode === "play" ? "session" : "prep" }} bar.
      </p>
      <AppButton
        variant="subtle"
        size="xs"
        label="Edit bar"
        data-test="edit-bar"
        @click="emit('update:open', false); emit('edit-bar')"
      />
    </div>

    <AppButton
      v-if="updateAvailable"
      variant="menu"
      size="md"
      block
      class="mt-4 gap-3 text-primary font-bold"
      :icon="IconRefresh"
      icon-size="md"
      label="Reload to update"
      @click="reloadApp"
    />

    <!-- The phone deck's way open now that its empty strip is gone (#1437): only once there is a deck to open. -->
    <AppButton
      v-if="hasDeck"
      variant="menu"
      size="md"
      block
      class="mt-4 gap-3"
      :icon="IconMusic"
      icon-size="md"
      label="Sound deck"
      data-test="sound-deck"
      @click="openDeck"
    />

    <AppButton
      v-if="auth.isDM"
      variant="menu"
      size="md"
      block
      class="mt-2 gap-3"
      :icon="IconNote"
      icon-size="md"
      label="DM notes"
      @click="emit('update:open', false); scratchpad.toggle()"
    />

    <AppButton
      v-if="showDiscord"
      :href="discordUrl"
      target="_blank"
      rel="noopener"
      variant="menu"
      size="md"
      block
      class="mt-2 gap-3"
      label="Join our Discord"
      @click="emit('update:open', false)"
    >
      <template #icon><BrandIcon name="discord" class="h-4 w-4" /></template>
    </AppButton>

    <AppButton
      variant="menu"
      size="md"
      block
      class="mt-2 gap-3"
      :icon="IconBug"
      icon-size="md"
      label="Report a bug"
      @click="emit('update:open', false); bugReportOpen = true"
    />
    <!-- Admin, for app admins only: the desktop sidebar's "System" link had
         no phone equivalent, so reaching Admin on a phone meant typing /admin. -->
    <AppButton
      v-if="auth.isAppAdmin"
      variant="menu"
      size="md"
      block
      class="mt-2 gap-3"
      :icon="IconShieldCheck"
      icon-size="md"
      label="Admin"
      @click="go('/admin')"
    />

    <!-- The account rows. Below `sidenav` the sidebar and its account popover
         are hidden, and this sheet is a phone DM's only menu, so without them
         a DM on a phone had no way to sign out, reach Account or Billing, or
         switch to the Player lens. Same rows as the sidebar popover. -->
    <div class="mt-4 border-t border-border pt-2">
      <ModeToggle class="px-1" />
      <AppButton
        variant="menu"
        size="md"
        block
        class="mt-2 gap-3"
        :icon="IconUserCircle"
        icon-size="md"
        label="Account"
        @click="go('/account')"
      />
      <AppButton
        v-if="auth.isDM"
        variant="menu"
        size="md"
        block
        class="mt-2 gap-3"
        :icon="IconBilling"
        icon-size="md"
        label="Billing"
        @click="go('/billing')"
      >
        <span>Billing</span>
        <span v-if="isPro" class="ml-auto text-eyebrow font-semibold text-ink-caution">Pro</span>
      </AppButton>
      <AppButton
        v-if="canInstall && hasNativePrompt"
        variant="menu"
        size="md"
        block
        class="mt-2 gap-3"
        :icon="IconDownload"
        icon-size="md"
        label="Install app"
        @click="emit('update:open', false); install()"
      />
      <AppButton
        variant="menu"
        tone="danger"
        size="md"
        block
        class="mt-2 gap-3"
        :icon="IconLogOut"
        icon-size="md"
        label="Sign out"
        @click="signOut"
      />
    </div>
    <BugReportModal v-if="bugReportMounted" v-model="bugReportOpen" />
  </MobileSheet>
</template>

<script setup lang="ts">
import { computed, ref, defineAsyncComponent } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import MobileSheet from "@/components/common/overlays/MobileSheet.vue";
import CampaignSwitcher from "@/components/layout/CampaignSwitcher.vue";
import { useLazyMount } from "@/composables/useLazyMount";
import BrandIcon from "@/components/brand/BrandIcon.vue";
import { useDiscordInvite } from "@/composables/account/useDiscordInvite";
import SessionRail from "./SessionRail.vue";
import ModeToggle from "./ModeToggle.vue";
import { usePwaInstall } from "@/composables/usePwaInstall";
import { useSubscription } from "@/composables/billing/useSubscription";
import { IconAdd, IconBilling, IconBug, IconDownload, IconLogOut, IconMusic, IconNote, IconRefresh, IconShieldCheck, IconUserCircle } from "@/lib/icons";
import { navItemClaims, type NavItem } from "@/lib/nav";
import { useVisibleNav } from "@/composables/nav/useVisibleNav";
import { updateAvailable, reloadApp } from "@/composables/useAppUpdate";
import { useAppUiStore } from "@/stores/ui/app";
import { useSoundboardUiStore } from "@/stores/ui/soundboard";
import { useDeckPads } from "@/composables/soundboard/useDeckPads";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import { useScratchpadStore } from "@/stores/scratchpad";
import { useAbove } from "@/composables/useBreakpoint";
import { usePrefetchOnIntent } from "@/composables/usePrefetchOnIntent";
import type { BarCreateAction } from "@/composables/useBarCreate";
import { useQuickCreate } from "@/quickCreate/public/useQuickCreate";

const { open = false, barRoutes = [], create = null } = defineProps<{
  open?: boolean;
  /** Routes on the bottom bar for the current mode (gets a gold dot). */
  barRoutes?: string[];
  /** Context-aware create action for the current section, or null if none. */
  create?: BarCreateAction | null;
}>();

const emit = defineEmits<{ "update:open": [boolean]; "edit-bar": [] }>();

// Deferred — a dialog most sessions never open should not be entry-chunk
// weight. Latched rather than mirrored so a half-typed report survives a
// close/reopen, exactly as the always-mounted version did.
const BugReportModal = defineAsyncComponent(
  () => import("@/components/common/overlays/BugReportModal.vue"),
);

const bugReportOpen = ref(false);
const { url: discordUrl, visible: showDiscord } = useDiscordInvite();
const bugReportMounted = useLazyMount(bugReportOpen);

const vPrefetch = usePrefetchOnIntent();
const route = useRoute();
const router = useRouter();
const appUi = useAppUiStore();
const soundboardUi = useSoundboardUiStore();
const deckPads = useDeckPads();
const campaignStore = useCampaignStore();
const auth = useAuthStore();
const scratchpad = useScratchpadStore();
const { isPro } = useSubscription();
const { canInstall, hasNativePrompt, install } = usePwaInstall();

const hasCampaign = computed(() => !!campaignStore.activeCampaignId);
const quickCreate = useQuickCreate();
/** The page's own create, where Quick create does not stand in for it. */
const pageCreate = computed(() => (create?.quick ? null : create));

// Drive the grid off the real nav registry. `desktopOnly` items (A4/letter
// output tools) are impractical on phone-sized viewports but a tablet has the
// room — and in bar mode this sheet is a tablet's ONLY path to them (no
// sidebar) — so they're included at md+. What the campaign hides is
// `useVisibleNav`'s call.
//
// Filtered per item rather than per group: Publish is no longer uniformly
// A4-bound now that Gallery lives there, and Gallery is a list of images that a
// phone handles fine. A group left with nothing after filtering drops out
// entirely, so a heading never appears over an empty grid.
const { groups: visibleGroups } = useVisibleNav();
const wideEnough = useAbove("md");
const groups = computed(() =>
  visibleGroups.value
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.desktopOnly || wideEnough.value) }))
    .filter((group) => group.items.length > 0),
);

function navigate(item: NavItem) {
  emit("update:open", false);
  router.push(item.to);
}

function go(to: string) {
  emit("update:open", false);
  router.push(to);
}

async function signOut() {
  emit("update:open", false);
  await auth.signOut();
  router.push({ name: "login" });
}

const hasDeck = computed(() => (deckPads.data.value ?? []).length > 0);

// The deck only grows from here: a "full" deck stays full, and on /soundboard the deck is the page, so the row
// just closes the sheet.
function openDeck() {
  emit("update:open", false);
  if (route.path === "/soundboard" || soundboardUi.deckSize === "full" || soundboardUi.deckSize === "deck") return;
  soundboardUi.deckSize = "deck";
}

function onCreate() {
  emit("update:open", false);
  pageCreate.value?.run();
}

function onQuickCreate() {
  emit("update:open", false);
  quickCreate.open(create?.quick, create?.run);
}
</script>
