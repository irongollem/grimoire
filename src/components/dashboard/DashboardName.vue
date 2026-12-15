<template>
  <span v-if="id === null"><slot>{{ name }}</slot></span>
  <LookupName v-else-if="reads" :subject="{ kind, id, name }">{{ name }}</LookupName>
  <AppButton
    v-else
    variant="link"
    size="inline"
    :to="searchRoute(kind, id)"
    class="min-w-0 max-w-full text-left underline decoration-dotted underline-offset-2"
    @click.stop
  >
    <span class="truncate">{{ name }}</span>
  </AppButton>
</template>

<script setup lang="ts">
/**
 * A record's name on a dashboard card (#1437): it peeks in Look up where Look up can read the record, and opens
 * its page where it cannot. With no id there is nothing behind the name, so it is plain text.
 */
import { computed } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import LookupName from "@/components/common/entity/LookupName.vue";
import { LOOKUP_READER_KINDS } from "@/lib/search/lookupSubject";
import { searchRoute, type SearchKind } from "@/lib/search/searchRoute";

const { kind, id, name } = defineProps<{ kind: SearchKind; id: string | null; name: string }>();

const reads = computed(() => (LOOKUP_READER_KINDS as readonly SearchKind[]).includes(kind));
</script>
