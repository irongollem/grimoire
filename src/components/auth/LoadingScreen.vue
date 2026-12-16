<template>
  <!-- Drawn identically by the static boot splash in index.html, which shows
       until Vue mounts; keep the two in step, escape hatch included. -->
  <div class="loading-screen">
    <BrandLogo class="loading-logo" />
    <BannerLoader class="h-26" />
    <div v-if="stuck" class="loading-stuck">
      <p class="text-body text-muted-foreground">Taking longer than it should.</p>
      <p v-if="cannotLoad" class="text-body text-muted-foreground">
        Your campaigns could not be loaded. This screen keeps trying; if it stays, sign in again.
      </p>
      <AppButton variant="outline" :loading="reloading" @click="reload">Reload</AppButton>
      <AppButton v-if="cannotLoad" variant="ghost" :loading="signingOut" @click="signOut">Sign out</AppButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import BrandLogo from "@/components/brand/BrandLogo.vue";
import { reloadApp } from "@/composables/useAppUpdate";
import { lensReadFailed } from "@/router/lens";
import { useAuthStore } from "@/stores/auth";

/**
 * The way out of a boot that never finishes, after the static splash has
 * handed over to this screen. An installed app has no reload button of its
 * own, so without this a hung boot (an auth refresh that never answers, a
 * campaign read that never settles) could only be escaped by killing the app.
 */
const STUCK_AFTER_MS = 12_000;

const stuck = ref(false);
const reloading = ref(false);
const timer = setTimeout(() => (stuck.value = true), STUCK_AFTER_MS);
onBeforeUnmount(() => clearTimeout(timer));

/**
 * Reload boots into the same stored state, so a lens read that keeps failing gets a second way out
 * (#1448). Offered, never done on its own: the usual cause is a network that comes back, and the
 * session is good. Signing out of this device drops the session and the identity kept with it, and
 * works offline; the full page load to /login then starts from nothing.
 */
const auth = useAuthStore();
const cannotLoad = computed(() => lensReadFailed.value && auth.isAuthenticated);
const signingOut = ref(false);

async function signOut() {
  signingOut.value = true;
  try {
    await auth.signOut({ scope: "local" });
  } finally {
    window.location.assign("/login");
  }
}

/** Shows the button busy while reloadApp waits out a worker install in progress. */
function reload() {
  reloading.value = true;
  void reloadApp();
}
</script>

<style scoped>
.loading-screen {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2.5rem;
  background-color: var(--background);
  z-index: 9999;
}

.loading-logo {
  width: min(26rem, 80vw);
}

.loading-stuck {
  position: absolute;
  bottom: max(3rem, env(safe-area-inset-bottom));
  padding-inline: 1.5rem;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
}
</style>
