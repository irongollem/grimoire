<template>
  <!-- #1419: a character knows a party member's name once it has heard it said at the table, or when the DM marks that
       it already does. One row per party member: the name, who knows them, and a small add. Saves as each is picked. -->
  <section v-if="party.length > 0" class="flex flex-col gap-2 border border-border bg-card p-4" aria-labelledby="table-acquaintances" data-testid="acquaintances">
    <h2 id="table-acquaintances" class="text-heading-sm text-foreground">Who already knows your party?</h2>
    <p class="text-caption text-muted-foreground">A character only uses a hero's name once they have heard it said. Mark who knows each one already.</p>
    <ul class="flex flex-col divide-y divide-border">
      <li v-for="member in party" :key="member.id" class="flex flex-col gap-1.5 py-2.5 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:gap-3" :data-testid="`acquaintances-${member.id}`">
        <span class="truncate text-label-lg font-semibold text-foreground sm:w-32 sm:shrink-0">{{ member.name }}</span>
        <ul class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          <li v-for="k in knownBy(member.id)" :key="k.id" class="flex items-center gap-1 border border-border bg-muted/40 pl-2" :data-testid="`acquaintance-${k.id}`">
            <span class="text-caption text-foreground">{{ nameOf(k.npc_id) }}</span>
            <AppButton variant="ghost" size="xs" :icon="IconClose" :aria-label="`${nameOf(k.npc_id)} no longer knows ${member.name}`" @click="remove(k.id)" />
          </li>
          <li v-if="knownBy(member.id).length === 0" class="text-caption italic text-muted-foreground">Nobody yet</li>
        </ul>
        <div class="flex sm:w-44 sm:shrink-0">
          <EntityCombobox :model-value="''" :options="candidates(member.id)" placeholder="Add…" @update:model-value="(npcId: string) => add(npcId, member.id)" />
        </div>
      </li>
    </ul>
    <p v-if="problem" role="alert" class="text-caption text-destructive" data-testid="acquaintances-problem">{{ problem }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { IconClose } from "@/lib/icons";
import { getNpcDisplayName } from "@/lib/npcDisplay";
import { useNpcs } from "@/composables/npcs/useNpcs";
import { useParty } from "@/composables/party/useParty";
import { useAddAcquaintance, useCharacterAcquaintances, useRemoveAcquaintance } from "@/aiTable/composables/useCharacterAcquaintances";

const partyQuery = useParty();
const npcsQuery = useNpcs();
const acquaintances = useCharacterAcquaintances();
const adder = useAddAcquaintance();
const remover = useRemoveAcquaintance();
const problem = ref<string | null>(null);

const party = computed(() => partyQuery.data.value ?? []);
const rows = computed(() => acquaintances.data.value ?? []);
// A disguised character is listed by the name the room knows them by, as everywhere at the table.
const npcNames = computed(() => new Map((npcsQuery.data.value ?? []).map((n) => [n.id, getNpcDisplayName(n) ?? n.name] as const)));

const nameOf = (npcId: string): string => npcNames.value.get(npcId) ?? "Someone";
const knownBy = (memberId: string) => rows.value.filter((r) => r.party_member_id === memberId);
const candidates = (memberId: string) => {
  const known = new Set(knownBy(memberId).map((r) => r.npc_id));
  return [...npcNames.value].filter(([id]) => !known.has(id)).map(([id, name]) => ({ id, name }));
};

async function add(npcId: string, partyMemberId: string): Promise<void> {
  if (npcId === "") return;
  problem.value = null;
  try {
    await adder.mutateAsync({ npcId, partyMemberId });
  } catch {
    problem.value = "That could not be saved. Try again.";
  }
}

async function remove(id: string): Promise<void> {
  problem.value = null;
  try {
    await remover.mutateAsync(id);
  } catch {
    problem.value = "That could not be saved. Try again.";
  }
}
</script>
