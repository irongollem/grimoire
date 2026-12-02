<template>
  <section v-if="store.pendingEvents.length > 0" class="pending flex flex-col gap-2" aria-label="Events waiting for you" data-testid="pending-events">
    <article v-for="event in store.pendingEvents" :key="event.id" class="torn pending-card flex flex-col gap-2 rounded-lg border border-border bg-card p-3" data-testid="pending-event">
      <header class="flex flex-col">
        <h3 class="text-label-lg font-bold text-foreground">{{ event.label }}</h3>
        <p class="text-caption text-muted-foreground" data-testid="pending-what">{{ whatItDoes(event) }}</p>
      </header>

      <!-- Before the saves are asked for, and for an event with no save: who it is meant for, each one can be left out. -->
      <ul v-if="!event.asked" class="flex flex-col gap-1" data-testid="pending-targets">
        <li v-for="id in event.instance_ids" :key="id">
          <AppCheckbox
            :model-value="!leftOut(event.id).has(id)"
            :label="nameOf(id)"
            label-role="label-lg"
            label-weight="normal"
            @update:model-value="(on) => setLeftOut(event.id, id, !on)"
          />
        </li>
      </ul>

      <ul v-else class="flex flex-col gap-1.5" data-testid="pending-rows">
        <li v-for="id in event.instance_ids" :key="id" class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1" data-testid="pending-row">
          <div class="flex min-w-0 flex-col">
            <span class="truncate text-body font-semibold text-foreground">{{ nameOf(id) }}</span>
            <span class="text-caption" :class="toneOf(event, id)" data-testid="pending-state">{{ stateOf(event, id) }}</span>
          </div>
          <div class="flex items-center gap-1">
            <AppButton
              v-if="canRoll(event, id)"
              variant="tinted"
              tone="arcane"
              emphasis="outline"
              size="xs"
              label="Roll"
              :loading="busy === `${event.id}:${id}`"
              @click="rollFor(event, id)"
            />
            <AppButton variant="tinted" tone="success" emphasis="outline" size="xs" label="Passed" @click="settle(event, id, true)" />
            <AppButton variant="tinted" tone="danger" emphasis="outline" size="xs" label="Failed" @click="settle(event, id, false)" />
          </div>
        </li>
      </ul>

      <p v-if="event.asked && undecided(event) > 0" class="text-caption text-muted-foreground" data-testid="pending-undecided">
        {{ undecided(event) }} without a result will be left out.
      </p>

      <footer class="flex items-center justify-end gap-2">
        <AppButton variant="ghost" size="sm" label="Skip" @click="skip(event)" />
        <AppButton v-if="event.save !== null && !event.asked" variant="primary" size="sm" label="Ask for saves" @click="ask(event)" />
        <AppButton v-else-if="event.save !== null" variant="primary" size="sm" :label="`Apply to ${failedOf(event).length} who failed`" @click="apply(event, failedOf(event))" />
        <AppButton v-else variant="primary" size="sm" label="Apply" @click="apply(event, ticked(event))" />
      </footer>
    </article>
  </section>
</template>

<script setup lang="ts">
import { ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import { describePassive } from "@/components/features/mechanics/passiveKinds";
import { useActionResolution } from "@/composables/encounters/useActionResolution";
import { useCompanions } from "@/composables/encounters/useCompanions";
import { useOwnSaveRoll } from "@/composables/encounters/useEventSaves";
import { useParty } from "@/composables/party/useParty";
import { useToast } from "@/composables/useToast";
import { parsePassive } from "@/rules/features/parsePassive";
import { SAVE_STATS } from "@/rules/characterCreation";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { SaveAbility } from "@/types/statBlock.types";
import type { PendingEvent } from "@/types/encounter.types";

/**
 * The events that came up and wait for the DM (#911 wave 7), one card each: what it does, who it is meant for, and then the saves.
 * Firing an event changed nothing; the DM decides here. The players roll their own saves, on their own device, and the total
 * arrives by itself; the DM's Passed and Failed buttons are always there for a player at the table with no device, and the
 * DM rolls for every creature that is not played. Applying lands the rules on exactly the creatures that failed.
 */
const store = useEncounterRunStore();
const { data: companions } = useCompanions();
const { data: partyList } = useParty();
const resolution = useActionResolution({ companions: () => (companions.value ? companions.value : []) });
const rollOwn = useOwnSaveRoll();
const toast = useToast();
const busy = ref<string | null>(null);
/** The creatures the DM unticked, by waiting event. */
const out = ref<Record<string, Set<string>>>({});

const leftOut = (eventId: string): ReadonlySet<string> => out.value[eventId] ?? new Set<string>();
function setLeftOut(eventId: string, instanceId: string, left: boolean) {
  const next = new Set(leftOut(eventId));
  if (left) next.add(instanceId);
  else next.delete(instanceId);
  out.value = { ...out.value, [eventId]: next };
}
const ticked = (event: PendingEvent): string[] => event.instance_ids.filter((id) => !leftOut(event.id).has(id));

const combatantOf = (instanceId: string) => store.combatants.find((c) => c.instance_id === instanceId);
const nameOf = (instanceId: string) => combatantOf(instanceId)?.name ?? "a removed combatant";
const memberOf = (instanceId: string) => {
  const memberId = combatantOf(instanceId)?.party_member_id;
  return memberId === undefined ? undefined : partyList.value?.find((m) => m.id === memberId);
};
/** A character somebody plays rolls on their own device. One nobody plays is the DM's, like any creature. */
function isPlayed(instanceId: string): boolean {
  const member = memberOf(instanceId);
  return member !== undefined && !member.is_dm_managed && member.owner_user_id !== null;
}

function whatItDoes(event: PendingEvent): string {
  // Through the engine's parser: an event can come from an imported file, and one rule it cannot read must not take the card down.
  const parsed = event.effects.flatMap((effect) => parsePassive([effect], []) ?? []);
  const rules = parsed.length > 0 ? parsed.map(describePassive).join("; ") : "Nothing the rules can read";
  if (event.save === null) return rules;
  const stat = SAVE_STATS.find((s) => s.key === event.save?.ability);
  return `${stat === undefined ? event.save.ability : stat.label} save, DC ${event.save.dc}. On a failure: ${rules}`;
}

function resultOf(event: PendingEvent, instanceId: string) {
  return Object.hasOwn(event.results, instanceId) ? event.results[instanceId] : undefined;
}
const failedOf = (event: PendingEvent): string[] => event.instance_ids.filter((id) => resultOf(event, id)?.passed === false);
const undecided = (event: PendingEvent): number => event.instance_ids.filter((id) => resultOf(event, id) === undefined).length;

function stateOf(event: PendingEvent, id: string): string {
  const r = resultOf(event, id);
  if (r === undefined) return isPlayed(id) ? `waiting for ${nameOf(id)}` : "not rolled";
  const verdict = r.passed ? "Passed" : "Failed";
  return r.total === null ? verdict : `${r.total}: ${verdict}`;
}
function toneOf(event: PendingEvent, id: string): string {
  const r = resultOf(event, id);
  if (r === undefined) return "text-muted-foreground";
  return r.passed ? "text-ink-success" : "text-destructive";
}

function canRoll(event: PendingEvent, instanceId: string): boolean {
  if (event.save === null || isPlayed(instanceId)) return false;
  const c = combatantOf(instanceId);
  return c !== undefined && (memberOf(instanceId) !== undefined || resolution.saveBonusFor(c, event.save.ability as SaveAbility) !== null);
}

async function rollFor(event: PendingEvent, instanceId: string) {
  const save = event.save;
  const c = combatantOf(instanceId);
  if (save === null || c === undefined) return;
  busy.value = `${event.id}:${instanceId}`;
  try {
    const member = memberOf(instanceId);
    if (member !== undefined) {
      const total = await rollOwn(member, save.ability, c);
      if (total !== null) store.dispatch({ type: "set_event_result", id: event.id, instanceId, total, passed: total >= save.dc });
      return;
    }
    const rolled = await resolution.rollConditionSave({
      target: c,
      ability: save.ability as SaveAbility,
      dc: save.dc,
      label: `${event.label}: ${save.ability.toUpperCase()} save (DC ${save.dc})`,
      silent: true,
    });
    if (rolled) store.dispatch({ type: "set_event_result", id: event.id, instanceId, total: rolled.total, passed: rolled.success });
  } catch (e) {
    toast.error(toast.fromError(e, "Couldn't roll the save."));
  } finally {
    busy.value = null;
  }
}

function settle(event: PendingEvent, instanceId: string, passed: boolean) {
  store.dispatch({ type: "set_event_result", id: event.id, instanceId, total: null, passed });
}
function ask(event: PendingEvent) {
  store.dispatch({ type: "ask_event_saves", id: event.id, instanceIds: ticked(event) });
}
function apply(event: PendingEvent, instanceIds: string[]) {
  store.dispatch({ type: "apply_event", id: event.id, instanceIds });
}
function skip(event: PendingEvent) {
  store.dispatch({ type: "skip_event", id: event.id });
}
</script>

<style scoped>
@reference "@/assets/main.css";

.pending {
  @apply border-b border-border bg-tone-caution/5 px-3 py-2;
}
</style>
