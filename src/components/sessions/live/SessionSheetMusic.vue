<template>
  <section class="flex flex-col gap-1.5">
    <div class="flex items-baseline justify-between gap-3">
      <h3 class="text-label-lg font-semibold">Scene music</h3>
      <AppButton to="/soundboard" variant="link" size="inline-xs" label="Open the soundboard" />
    </div>
    <p v-if="playing.length === 0" class="text-caption text-muted-foreground">Nothing is playing.</p>
    <ul v-else class="flex flex-col gap-1">
      <li v-for="item in playing" :key="item.key" class="truncate text-body">
        {{ item.name }}
        <span v-if="item.paused" class="text-caption text-muted-foreground">(paused)</span>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useSoundboardStore } from "@/stores/soundboard";
import { useSpotifyStore } from "@/stores/spotify";

/** What is playing, by name. Playing and pausing stay on the soundboard. */
const soundboard = useSoundboardStore();
const spotify = useSpotifyStore();

const playing = computed(() => {
  const music = soundboard.activeMusicPlaylist;
  const rows = [
    ...(music ? [{ key: music.playlistId, name: music.playlistName, paused: music.paused }] : []),
    ...soundboard.activeAmbientPlaylists.map((s) => ({ key: s.playlistId, name: s.playlistName, paused: s.paused })),
  ];
  if (spotify.isPlaying) {
    const name = [spotify.trackName, spotify.artistName].filter(Boolean).join(" · ") || "Spotify";
    rows.push({ key: "spotify", name, paused: false });
  }
  return rows;
});
</script>
