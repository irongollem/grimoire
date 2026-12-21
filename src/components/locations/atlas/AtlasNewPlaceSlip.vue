<template>
  <!-- A new place inside the one on the table (#1460, frame 25). Aim: "Click where it stands, then name it." Name: the small slip at
       the spot, "New place inside Redbrook, here" (or "New place inside Redbrook" with no pin). -->
  <section v-if="step === 'aim'" data-slip class="flex max-w-full flex-col gap-2 bg-card px-4 py-3" aria-label="New place">
    <div class="flex items-start justify-between gap-3">
      <p class="text-body text-foreground"><strong>Click where it stands, then name it.</strong> Not on a map? Skip the click.</p>
      <AppButton variant="ghost" size="icon-sm" :icon="IconClose" aria-label="Cancel the new place" @click="emit('cancel')" />
    </div>
    <div class="flex flex-wrap gap-2">
      <AppButton variant="subtle" size="sm" label="No pin" @click="emit('skip')" />
      <AppButton variant="subtle" size="sm" :icon="IconEdit" label="Full form" @click="emit('full-form')" />
    </div>
  </section>

  <form v-else data-slip class="flex w-72 max-w-full flex-col gap-2 bg-card p-3" aria-label="New place" @submit.prevent="submit">
    <p class="text-caption font-semibold text-muted-foreground">New place inside {{ parentName }}{{ pinned ? ", here" : "" }}</p>
    <AppInput v-model.trim="name" size="md" block ref="nameField" placeholder="Name" aria-label="Name" />
    <div class="flex items-center gap-2">
      <AppSelect v-model="type" size="sm" aria-label="Type">
        <option v-for="(label, value) in LOCATION_TYPE_LABELS" :key="value" :value="value">{{ label }}</option>
      </AppSelect>
      <AppButton type="submit" variant="primary" size="sm" label="Create" :disabled="!name" :loading="busy" />
      <AppButton variant="subtle" size="sm" label="Cancel" @click="emit('cancel')" />
    </div>
  </form>
</template>

<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import { IconClose, IconEdit } from "@/lib/icons";
import { LOCATION_TYPE_LABELS, type LocationType } from "@/types/location.types";

const { startType } = defineProps<{
  step: "aim" | "name";
  parentName: string;
  /** A spot on the map was picked. */
  pinned: boolean;
  startType: LocationType;
  busy?: boolean;
}>();
const emit = defineEmits<{ create: [name: string, type: LocationType]; cancel: []; skip: []; "full-form": [] }>();

const nameField = useTemplateRef<{ focus: () => void }>("nameField");
const name = ref("");
onMounted(() => nameField.value?.focus());
const type = ref<LocationType>(startType);

function submit(): void {
  if (name.value.trim()) emit("create", name.value, type.value);
}
</script>
