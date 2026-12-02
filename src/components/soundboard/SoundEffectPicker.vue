<template>
  <div ref="anchorEl" class="inline-flex">
    <!-- Trigger: wand icon, lit gold while an effect is on. -->
    <AppButton
      :variant="modelValue !== 'none' ? 'tinted' : 'outline'"
      tone="primary"
      emphasis="soft"
      size="icon-sm"
      :icon="IconWand"
      :tooltip="triggerTitle"
      @click="toggle"
    />

    <!-- Picker panel — teleported to avoid widget overflow clipping -->
    <Teleport to="body">
      <Transition
        enter-active-class="transition-all duration-100 ease-out"
        leave-active-class="transition-all duration-75 ease-in"
        enter-from-class="opacity-0 scale-95"
        leave-to-class="opacity-0 scale-95"
      >
        <div
          v-if="open"
          ref="floatingRef"
          :style="floatingStyle"
          data-slip
          data-nested-popover
          class="z-9999 flex flex-wrap max-w-[calc(100vw-1rem)] gap-1 bg-card border border-border rounded-lg p-1.5 shadow-xl origin-right"
        >
          <AppButton
            v-for="opt in OPTIONS"
            :key="opt.value"
            :variant="modelValue === opt.value ? 'tinted' : 'ghost'"
            tone="primary"
            emphasis="strong"
            size="xs"
            :label="opt.label"
            class="whitespace-nowrap"
            @click.stop="pick(opt.value)"
          />
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { IconWand } from "@/lib/icons";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useAnchoredPopover } from "@/composables/useAnchoredPopover";
import type { AudioEffectPreset } from "@/types/sound.types";

const modelValue = defineModel<AudioEffectPreset>({ default: "none" });
/** What the effect applies to ("Master", "Music"), so a stack of pickers can be told apart. */
const { target } = defineProps<{ target?: string }>();

const OPTIONS = [
  { value: "none"         as AudioEffectPreset, label: "Off"     },
  { value: "through_door" as AudioEffectPreset, label: "Door"    },
  { value: "through_wall" as AudioEffectPreset, label: "Wall"    },
  { value: "distant"      as AudioEffectPreset, label: "Distant" },
  { value: "underwater"   as AudioEffectPreset, label: "Water"   },
  { value: "cave"         as AudioEffectPreset, label: "Cave"    },
  { value: "sewer"        as AudioEffectPreset, label: "Sewer"   },
  { value: "kettle"       as AudioEffectPreset, label: "Kettle"  },
] as const;

const anchorEl = ref<HTMLElement | null>(null);
const open = ref(false);

const currentLabel = computed(
  () => OPTIONS.find((o) => o.value === modelValue.value)?.label ?? "Off",
);

const triggerTitle = computed(() => {
  const on = target === undefined ? "" : ` on ${target}`;
  return modelValue.value !== "none" ? `Effect${on}: ${currentLabel.value}. Click to change` : `Add audio effect${on === "" ? "" : ` to ${target}`}`;
});

function closePicker() {
  open.value = false;
}

// Measured and kept on screen by the shared popover; this one guessed its own width, and an eighth button pushed it off
// the left edge of a phone.
const { floatingRef, floatingStyle } = useAnchoredPopover(anchorEl, open, closePicker);

function toggle() {
  open.value = !open.value;
}

function pick(preset: AudioEffectPreset) {
  modelValue.value = preset;
  closePicker();
}

</script>
