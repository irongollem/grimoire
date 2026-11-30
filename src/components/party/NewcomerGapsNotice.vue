<template>
  <!--
    A character joined and the rest of the party knows things they do not (#1292 6e). A share kept from one character
    is not handed to their replacement; instead the DM is asked, once, per item or all at once. It is computed on
    demand, so nothing is stored: "Keep" is remembered on this device only (`usePartyUiStore().keepGaps`), and a gap
    that was not kept brings the character back. Sibling of CharacterApprovalQueue: both say what is waiting on the DM.
  -->
  <p v-if="gapsQuery.isError.value" class="mb-0 text-caption text-destructive" role="alert" data-testid="newcomer-error">
    Couldn't check what the newer characters don't know yet. Reload to try again.
  </p>
  <section
    v-else-if="groups.length > 0"
    class="rounded-lg border border-border bg-card p-4 space-y-3"
    aria-labelledby="newcomer-gaps-title"
  >
    <div class="space-y-1">
      <h2 id="newcomer-gaps-title" class="text-heading-sm font-semibold text-foreground">Not everyone knows everything</h2>
      <p class="text-caption text-muted-foreground">
        Sharing makes it the party's, so anyone who joins later sees it too. Keeping hides it from this list on this
        device only; nothing else changes.
      </p>
    </div>

    <div v-for="group in groups" :key="group.id" class="rounded-md border border-border" data-testid="newcomer-group">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2">
        <AppButton
          variant="ghost"
          size="body"
          class="min-w-0 text-left"
          :icon-right="isOpen(group.id) ? IconChevronUp : IconChevronDown"
          :label="group.heading"
          :aria-expanded="isOpen(group.id)"
          :aria-controls="`newcomer-list-${group.id}`"
          data-testid="newcomer-toggle"
          @click="toggle(group.id)"
        />
        <div class="flex flex-wrap items-center gap-2">
          <AppButton
            variant="primary"
            size="sm"
            label="Share all"
            :loading="busyKey === `${group.id}:all`"
            :disabled="busyKey !== null"
            @click="share(group, group.gaps, `${group.id}:all`)"
          />
          <AppButton
            variant="subtle"
            size="sm"
            label="Keep all"
            :disabled="busyKey !== null"
            @click="keep(group, group.gaps)"
          />
        </div>
      </div>

      <Transition v-bind="drawerTransition()">
        <ul v-show="isOpen(group.id)" :id="`newcomer-list-${group.id}`" class="border-t border-border divide-y divide-border">
          <li
            v-for="gap in group.gaps"
            :key="gapKey(gap)"
            class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2"
            data-testid="newcomer-gap"
          >
            <p class="min-w-0 text-body text-foreground">
              <span class="text-caption text-muted-foreground uppercase tracking-wide mr-1.5">{{
                gapKindLabel(gap.kind)
              }}</span>
              <RouterLink v-if="gapRoute(gap)" :to="gapRoute(gap)!" class="font-semibold underline-offset-2 hover:underline">{{
                gap.label
              }}</RouterLink>
              <span v-else class="font-semibold">{{ gap.label }}</span>
            </p>
            <div class="flex items-center gap-2">
              <AppButton
                variant="subtle"
                size="sm"
                label="Share"
                :loading="busyKey === gapKey(gap)"
                :disabled="busyKey !== null"
                @click="share(group, [gap], gapKey(gap))"
              />
              <AppButton
                variant="ghost"
                size="sm"
                label="Keep"
                :disabled="busyKey !== null"
                @click="keep(group, [gap])"
              />
            </div>
          </li>
        </ul>
      </Transition>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useNewcomerGaps, useShareWithNewcomer } from "@/composables/party/useNewcomerGaps";
import { useToast } from "@/composables/useToast";
import { IconChevronDown, IconChevronUp } from "@/lib/icons";
import { drawerTransition } from "@/lib/motion";
import { gapKey, gapKindLabel, gapRoute, type NewcomerGap } from "@/lib/party/newcomerGaps";
import { useAuthStore } from "@/stores/auth";
import { useCampaignStore } from "@/stores/campaign";
import { usePartyUiStore } from "@/stores/ui/party";

const auth = useAuthStore();
const campaign = useCampaignStore();
const partyUi = usePartyUiStore();
const gapsQuery = useNewcomerGaps();
const party = useActiveParty();
const sharing = useShareWithNewcomer();
const toast = useToast();

interface Group {
  id: string;
  name: string;
  heading: string;
  /** Only the gaps not kept on this device. */
  gaps: NewcomerGap[];
}

/** One line per character who has something missing that the DM has not already kept. */
const groups = computed<Group[]>(() => {
  if (!auth.isDM) return [];
  const names = new Map((party.data.value ?? []).map((member) => [member.id, member.name]));
  const result: Group[] = [];
  for (const [id, all] of gapsQuery.data.value ?? []) {
    const kept = partyUi.keptGapKeys(campaign.activeCampaignId, id);
    const gaps = all.filter((gap) => !kept.has(gapKey(gap)));
    if (gaps.length === 0) continue;
    const name = names.get(id) ?? "A character at your table";
    result.push({
      id,
      name,
      heading: `${name} doesn't know ${gaps.length === 1 ? "1 thing" : `${gaps.length} things`} the rest of the party does`,
      gaps,
    });
  }
  return result;
});

// Keep only what is still a gap, so the device's list of kept items does not grow for ever. Only a loaded answer
// prunes: a failed or pending read has no data and must not clear the choices.
watch(
  () => gapsQuery.data.value,
  (data) => {
    if (!data) return;
    partyUi.pruneKeptGaps(campaign.activeCampaignId, new Map([...data].map(([id, gaps]) => [id, gaps.map(gapKey)])));
  },
  { immediate: true },
);

const openIds = ref(new Set<string>());
const isOpen = (id: string) => openIds.value.has(id);
function toggle(id: string) {
  const next = new Set(openIds.value);
  if (!next.delete(id)) next.add(id);
  openIds.value = next;
}

/** What a share is running for: one gap's key, or `<character>:all`. Its button loads and every other one waits. */
const busyKey = ref<string | null>(null);

async function share(group: Group, gaps: readonly NewcomerGap[], key: string) {
  if (busyKey.value !== null) return;
  busyKey.value = key;
  try {
    // The server says how many it actually changed: a row shared or deleted since the list loaded is not counted.
    const changed = await sharing.mutateAsync({
      partyMemberId: group.id,
      items: gaps.map(({ kind, id }) => ({ kind, id })),
    });
    if (changed === 0) toast.success(`Nothing was left to share with ${group.name}.`);
    else
      toast.success(
        gaps.length === 1 && changed === 1
          ? `${gaps[0]!.label} is now shared with ${group.name} and the rest of the party.`
          : `${changed} ${changed === 1 ? "thing is" : "things are"} now shared with ${group.name} and the rest of the party.`,
      );
  } catch (error) {
    toast.error(toast.fromError(error));
  } finally {
    busyKey.value = null;
  }
}

function keep(group: Group, gaps: readonly NewcomerGap[]) {
  partyUi.keepGaps(campaign.activeCampaignId, group.id, gaps.map(gapKey));
}
</script>
