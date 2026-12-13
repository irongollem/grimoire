<template>
  <div class="flex flex-col gap-2 border-t border-border pt-4">
    <p class="text-balance break-words text-label-lg text-foreground">{{ line }}</p>
    <AppCheckbox v-if="!running" v-model="testRun" label="Just me, a test run" />
  </div>
</template>

<script setup lang="ts">
/**
 * What starting this fight does to the table (#1437): with a session running the players see it; without one the
 * start also starts the session, unless the DM asks for a test run. Its own component so the session log is only
 * read while the sheet is open, not by every "Start fight" button on a list.
 */
import { computed } from "vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { useSessionStartTarget } from "@/composables/sessions/useSessionStartTarget";

const { running } = defineProps<{ running: boolean }>();
const testRun = defineModel<boolean>("testRun", { required: true });

const target = useSessionStartTarget();

const line = computed(() => {
  if (running) return "Your players see this fight.";
  if (testRun.value) return "No session starts. Only you see this fight.";
  // Naming a session from a half-read log could name the wrong one.
  if (!target.ready) return "This also starts your session.";
  return `This also starts your session: ${sessionName(target.number, target.title)}`;
});

function sessionName(number: number | null, title: string | null): string {
  const name = title?.trim();
  if (name) return number === null ? name : `${name} (Session ${number})`;
  return number === null ? "a new session" : `Session ${number}`;
}
</script>
