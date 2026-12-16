<template>
  <div class="space-y-2">
    <form class="flex gap-2" @submit.prevent="handleJoin">
      <AppInput
        v-model="input"
        size="md"
        placeholder="Invite link or code"
        aria-label="Invite link or code"
        class="flex-1 min-w-0 pointer-coarse:min-h-11"
        :data-tour="tour"
      />
      <AppButton type="submit" :variant="variant" size="md" class="pointer-coarse:min-h-11" label="Join" />
    </form>
    <p v-if="error" class="text-caption text-destructive" role="alert">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import { parseInvite } from "@/lib/inviteToken";

/**
 * The paste box that takes an invite link or token to its join page, on the player's Home and in the campaigns sheet.
 * Its text is transient on purpose (not a list filter): a box reopening with a stale code would be a bug.
 */
const { variant = "outline", tour } = defineProps<{
  variant?: "primary" | "outline";
  /** The first-run tour's anchor on the input. */
  tour?: string;
}>();
const emit = defineEmits<{ joined: [] }>();

const router = useRouter();
const input = ref("");
const error = ref("");

function handleJoin() {
  error.value = "";
  const invite = parseInvite(input.value);
  if ("error" in invite) {
    error.value = invite.error;
    return;
  }
  emit("joined");
  void router.push("/join/" + invite.token);
}
</script>
