<template>
  <!-- Compact (the Hearth): name and caption beside the buttons, wrapping under them when the phone is too narrow. -->
  <div v-if="density === 'compact'" class="px-3 py-2">
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      <div class="min-w-0 flex-1 basis-28">
        <p class="text-body text-foreground font-semibold">{{ name }}</p>
        <p v-if="caption" class="text-label text-muted-foreground">{{ caption }}</p>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-1.5 pointer-coarse:[&>button]:min-h-11">
        <slot />
      </div>
    </div>
    <div class="pointer-coarse:[&_button]:min-h-11">
      <slot name="panel" />
    </div>
  </div>
  <!-- Full (the Combat tab): the buttons sit under whatever heads them. -->
  <div v-else>
    <slot name="header">
      <div v-if="tag" class="flex items-center justify-between mb-2">
        <span class="text-body text-foreground font-semibold">{{ name }}</span>
        <span class="text-label text-muted-foreground">{{ tag }}</span>
      </div>
    </slot>
    <p v-if="note" class="mb-1 text-label text-muted-foreground">{{ note }}</p>
    <div class="flex flex-wrap gap-2 items-center">
      <slot />
    </div>
    <slot name="panel" />
  </div>
</template>

<script setup lang="ts">
export type AttackDensity = "full" | "compact";

const { density, name, caption, tag, note } = defineProps<{
  density: AttackDensity;
  /** The attack's name: the compact row's left side, and the full layout's header when it has a `tag`. */
  name?: string;
  /** Compact only: what kind of attack this is. */
  caption?: string;
  /** Full only: the header's right side. */
  tag?: string;
  /** Full only: which of a weapon's attacks these buttons are. */
  note?: string;
}>();
</script>
