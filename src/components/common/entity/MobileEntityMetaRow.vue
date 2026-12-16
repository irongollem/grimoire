<template>
  <!--
    The count line of an entity list: an italic "M {plural}", or
    "N of M {plural}" when fewer are shown than exist. One of one keeps the
    long form, which needs no singular. The rows/grid toggle lives in the page
    header (`ListLayoutToggle`), not here.
  -->
  <div class="py-2">
    <p class="text-body italic text-muted-foreground">
      {{ shown === total && total !== 1 ? total : `${shown} of ${total}` }} {{ plural }}
    </p>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  shown: number;
  total: number;
  plural: string;
}>();
</script>
