<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { PartyMember } from "@/types/party.types";
import { useCampaignSpecies, useSpecies } from "@/composables/rules/useSpecies";
import { useSetShapeshifterAppearance, useClearShapeshifterAppearance } from "@/composables/party/useParty";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import AppButton from "@/components/common/controls/AppButton.vue";

const props = defineProps<{ member: PartyMember }>();

// A disguise is still a species pick — the campaign blocklist applies (#566).
// The current disguise is read by its id, not from this list, so a species
// disabled after the fact stays readable even once it leaves the list.
const { data: speciesOptions } = useCampaignSpecies();
const { data: disguiseSpecies } = useSpecies(computed(() => props.member.disguise_species_id ?? ""));

const { mutate: setAppearance, isPending: setting } = useSetShapeshifterAppearance();
const { mutate: clearAppearance, isPending: clearing } = useClearShapeshifterAppearance();

const selectedSpeciesId = ref(props.member.disguise_species_id ?? "");

watch(() => props.member.disguise_species_id, (id) => {
  selectedSpeciesId.value = id ?? "";
});

function onAppearanceSelected(id: string) {
  selectedSpeciesId.value = id;
  if (id) setAppearance({ memberId: props.member.id, speciesId: id });
}
</script>

<template>
  <div class="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
    <div class="flex items-center justify-between">
      <span class="text-label-lg font-semibold text-muted-foreground uppercase">
        Current Appearance
      </span>
      <AppButton
        v-if="member.disguise_species_id"
        variant="ghost"
        tone="danger"
        size="inline-caption"
        class="italic"
        :disabled="clearing"
        :label="clearing ? 'Reverting…' : 'Revert to true form'"
        @click="clearAppearance(member.id)"
      />
    </div>
    <p v-if="!member.disguise_species_id" class="text-body text-muted-foreground/60 italic">
      Showing true form. Pick a species below to take on a disguise.
    </p>
    <p v-else class="text-body text-muted-foreground italic">
      Appearing as
      <span class="text-foreground not-italic font-semibold">{{ disguiseSpecies?.name ?? '…' }}</span>
      <span v-if="setting" class="text-muted-foreground/60"> (saving…)</span>
    </p>
    <EntityCombobox
      :model-value="selectedSpeciesId"
      :options="speciesOptions"
      placeholder="Appear as…"
      @update:model-value="onAppearanceSelected"
    />
  </div>
</template>
