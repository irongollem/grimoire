<template>
  <LookupShell
    :kind-line="LOOKUP_KIND_LABELS.party_member"
    :title="member?.name ?? subject.name ?? LOOKUP_KIND_LABELS.party_member"
    :to="lookupPageRoute(subject)"
    :loading="!data && !isError"
    :missing="isError ? 'This character could not be loaded.' : null"
    @back="emit('back')"
    @navigate="emit('navigate')"
  >
    <LookupPartyMemberSheet v-if="member" :member="member" />
    <!-- Not the shell's missing state: a fallen or retired hero still has a page to open. -->
    <p v-else class="text-body italic text-muted-foreground">This character is not in the active party.</p>
  </LookupShell>
</template>

<script setup lang="ts">
/** A hero's numbers at a glance. Read only: the party tracker and the sheet change them. */
import { computed, defineAsyncComponent } from "vue";
import LookupShell from "@/components/lookup/LookupShell.vue";
import { lookupSheetLoading } from "@/components/lookup/lookupSheetLoading";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { LOOKUP_KIND_LABELS, lookupPageRoute, type LookupSubject } from "@/lib/search/lookupSubject";

const LookupPartyMemberSheet = defineAsyncComponent({
  loader: () => import("@/components/lookup/LookupPartyMemberSheet.vue"),
  loadingComponent: lookupSheetLoading,
});

const { subject } = defineProps<{ subject: Extract<LookupSubject, { id: string }> }>();
const emit = defineEmits<{ back: []; navigate: [] }>();

const { data, isError } = useActiveParty();
const member = computed(() => data.value?.find((m) => m.id === subject.id));
</script>
