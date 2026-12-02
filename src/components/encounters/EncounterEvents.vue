<template>
  <div class="rounded-lg border border-border bg-card overflow-hidden">
    <div class="px-3 py-2 border-b border-border bg-muted/20 flex items-center justify-between">
      <span class="text-label-lg font-semibold text-muted-foreground">
        Events
        <span v-if="localEvents.length" class="font-fell font-normal">({{ localEvents.length }})</span>
      </span>
      <AppButton
        variant="link"
        size="inline"
        :icon="IconAdd"
        label="Add"
        @click="showEventForm = !showEventForm; editingEventId = null"
      />
    </div>

    <div class="p-3 flex flex-col gap-2">
      <template v-for="event in localEvents" :key="event.id">

        <!-- Inline edit form -->
        <div v-if="editingEventId === event.id" class="flex flex-col gap-2 rounded-md border border-primary/30 bg-primary/5 p-3">
          <AppInput v-model="editEventData.name" tone="card" size="body" placeholder="Event name…" />
          <div class="flex flex-col gap-1">
            <label class="text-label font-semibold text-muted-foreground">TRIGGER</label>
            <AppSelect v-model="editEventData.triggerType" size="body" block>
              <option value="round_start">Round Start</option>
              <option value="combatant_hp_pct">HP Threshold</option>
              <option value="combatant_dies">On Death</option>
              <option value="manual">Manual Only</option>
            </AppSelect>
            <AppInput v-if="editEventData.triggerType === 'round_start'" v-model.number="editEventData.round" type="number" size="body" tone="card" min="1" placeholder="Round number" />
            <template v-if="editEventData.triggerType === 'combatant_hp_pct' || editEventData.triggerType === 'combatant_dies'">
              <EntityCombobox
                :model-value="editEventData.combatant_def_id"
                :options="monsterCombatantOptions"
                placeholder="Select combatant"
                @update:model-value="editEventData.combatant_def_id = $event"
              />
              <div v-if="editEventData.triggerType === 'combatant_hp_pct'" class="flex items-center gap-2">
                <AppInput v-model.number="editEventData.pct" type="number" size="body" tone="card" :block="false" min="1" max="99" class="w-20" />
                <span class="text-caption text-muted-foreground">% HP or below</span>
              </div>
            </template>
          </div>
          <div class="flex flex-col gap-1">
            <label class="text-label font-semibold text-muted-foreground">ACTION</label>
            <AppSelect v-model="editEventData.actionType" size="body" block>
              <option value="spawn_combatants">Spawn Combatants</option>
              <option value="broadcast_message">Broadcast Message</option>
              <option value="effect">Put rules on creatures</option>
            </AppSelect>
            <template v-if="editEventData.actionType === 'spawn_combatants'">
              <EntityCombobox
                :model-value="editEventData.spawnMonster"
                :options="props.pickableMonsters"
                placeholder="Select monster"
                @update:model-value="editEventData.spawnMonster = $event"
              />
              <div class="flex items-center gap-2">
                <div class="flex items-center gap-1">
                  <AppButton variant="subtle" size="icon-xs" surface="card" :icon="IconMinus" @click="editEventData.spawnCount = Math.max(1, editEventData.spawnCount - 1)" />
                  <span class="text-heading-sm font-bold w-6 text-center">{{ editEventData.spawnCount }}</span>
                  <AppButton variant="subtle" size="icon-xs" surface="card" :icon="IconAdd" @click="editEventData.spawnCount = Math.min(20, editEventData.spawnCount + 1)" />
                </div>
                <EntityCombobox
                  :model-value="editEventData.spawnFaction"
                  :options="props.factions"
                  placeholder="Faction…"
                  @update:model-value="editEventData.spawnFaction = $event"
                />
              </div>
            </template>
            <AppInput v-if="editEventData.actionType === 'broadcast_message'" v-model="editEventData.message" tone="card" size="body" placeholder="Message to broadcast…" />
            <EventEffectFields
              v-if="editEventData.actionType === 'effect'"
              v-model:targets="editEventData.effectTargets"
              v-model:save-ability="editEventData.effectSaveAbility"
              v-model:save-dc="editEventData.effectSaveDc"
              v-model:effects="editEventData.effects"
            />
          </div>
          <div class="flex items-center gap-3">
            <AppCheckbox
              v-model="editEventData.fire_once"
              label="Fire once"
              label-role="label-lg"
              label-weight="normal"
            />
            <AppCheckbox
              v-model="editEventData.is_player_visible"
              label="Show to players"
              label-role="label-lg"
              label-weight="normal"
            />
          </div>
          <p v-if="editEventError" class="text-caption text-destructive">{{ editEventError }}</p>
          <div class="flex gap-2 justify-end pt-1">
            <AppButton variant="ghost" size="sm" label="Cancel" @click="cancelEditEvent" />
            <AppButton variant="primary" size="sm" label="Save" @click="saveEditEvent" />
          </div>
        </div>

        <!-- Summary row -->
        <div v-else class="flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2.5 py-2">
          <div class="flex-1 min-w-0">
            <div class="text-caption font-semibold text-foreground truncate">{{ event.name }}</div>
            <div class="text-caption text-muted-foreground mt-0.5 truncate">{{ eventSummary(event) }}</div>
          </div>
          <span v-if="!event.fire_once" class="shrink-0 text-label px-1 py-0.5 rounded bg-primary/10 text-primary" title="Repeating">∞</span>
          <AppButton
            variant="ghost"
            size="inline-xs"
            class="shrink-0"
            :active="event.is_player_visible"
            :icon="event.is_player_visible ? IconReveal : IconHide"
            :tooltip="event.is_player_visible ? 'Visible to players' : 'Hidden from players'"
            @click="toggleVisibility(event)"
          />
          <AppButton variant="ghost" size="inline-xs" class="shrink-0" :icon="IconEdit" tooltip="Edit" @click="startEditEvent(event)" />
          <AppButton variant="ghost" tone="danger" size="inline-xs" class="shrink-0" :icon="IconClose" @click="removeEvent(event.id)" />
        </div>

      </template>

      <p v-if="!localEvents.length && !showEventForm" class="text-caption text-muted-foreground italic px-1 py-0.5">
        No events configured.
      </p>

      <!-- Add event form -->
      <div v-if="showEventForm" class="flex flex-col gap-2 rounded-md border border-primary/30 bg-primary/5 p-3">
        <AppInput v-model="newEvent.name" tone="card" size="body" placeholder="Event name…" />
        <div class="flex flex-col gap-1">
          <label class="text-label font-semibold text-muted-foreground">TRIGGER</label>
          <AppSelect v-model="newEvent.triggerType" size="body" block>
            <option value="round_start">Round Start</option>
            <option value="combatant_hp_pct">HP Threshold</option>
            <option value="combatant_dies">On Death</option>
            <option value="manual">Manual Only</option>
          </AppSelect>
          <AppInput v-if="newEvent.triggerType === 'round_start'" v-model.number="newEvent.round" type="number" size="body" tone="card" min="1" placeholder="Round number" />
          <template v-if="newEvent.triggerType === 'combatant_hp_pct' || newEvent.triggerType === 'combatant_dies'">
            <EntityCombobox
              :model-value="newEvent.combatant_def_id"
              :options="monsterCombatantOptions"
              placeholder="Select combatant"
              @update:model-value="newEvent.combatant_def_id = $event"
            />
            <div v-if="newEvent.triggerType === 'combatant_hp_pct'" class="flex items-center gap-2">
              <AppInput v-model.number="newEvent.pct" type="number" size="body" tone="card" :block="false" min="1" max="99" class="w-20" />
              <span class="text-caption text-muted-foreground">% HP or below</span>
            </div>
          </template>
        </div>
        <div class="flex flex-col gap-1">
          <label class="text-label font-semibold text-muted-foreground">ACTION</label>
          <AppSelect v-model="newEvent.actionType" size="body" block>
            <option value="spawn_combatants">Spawn Combatants</option>
            <option value="broadcast_message">Broadcast Message</option>
            <option value="effect">Put rules on creatures</option>
          </AppSelect>
          <template v-if="newEvent.actionType === 'spawn_combatants'">
            <EntityCombobox
              :model-value="newEvent.spawnMonster"
              :options="props.pickableMonsters"
              placeholder="Select monster"
              @update:model-value="newEvent.spawnMonster = $event"
            />
            <div class="flex items-center gap-2">
              <div class="flex items-center gap-1">
                <AppButton variant="subtle" size="icon-xs" surface="card" :icon="IconMinus" @click="newEvent.spawnCount = Math.max(1, newEvent.spawnCount - 1)" />
                <span class="text-heading-sm font-bold w-6 text-center">{{ newEvent.spawnCount }}</span>
                <AppButton variant="subtle" size="icon-xs" surface="card" :icon="IconAdd" @click="newEvent.spawnCount = Math.min(20, newEvent.spawnCount + 1)" />
              </div>
              <EntityCombobox
                :model-value="newEvent.spawnFaction"
                :options="props.factions"
                placeholder="Faction…"
                @update:model-value="newEvent.spawnFaction = $event"
              />
            </div>
          </template>
          <AppInput v-if="newEvent.actionType === 'broadcast_message'" v-model="newEvent.message" tone="card" size="body" placeholder="Message to broadcast to players…" />
          <EventEffectFields
            v-if="newEvent.actionType === 'effect'"
            v-model:targets="newEvent.effectTargets"
            v-model:save-ability="newEvent.effectSaveAbility"
            v-model:save-dc="newEvent.effectSaveDc"
            v-model:effects="newEvent.effects"
          />
        </div>
        <div class="flex items-center gap-3">
          <AppCheckbox
            v-model="newEvent.fire_once"
            label="Fire once"
            label-role="label-lg"
            label-weight="normal"
          />
          <AppCheckbox
            v-model="newEvent.is_player_visible"
            label="Show to players"
            label-role="label-lg"
            label-weight="normal"
          />
        </div>
        <p v-if="eventFormError" class="text-caption text-destructive">{{ eventFormError }}</p>
        <div class="flex gap-2 justify-end pt-1">
          <AppButton variant="ghost" size="sm" label="Cancel" @click="showEventForm = false; eventFormError = ''" />
          <AppButton variant="primary" size="sm" label="Add Event" @click="addEvent" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { IconAdd, IconClose, IconEdit, IconHide, IconMinus, IconReveal } from '@/lib/icons';
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import EventEffectFields from "@/components/encounters/EventEffectFields.vue";
import { describeEffectAction, effectActionOf, eventEffectsError } from "@/components/encounters/eventEffects";
import { useToast } from "@/composables/useToast";
import type { AbilityKey, PassiveEffect } from "@/systems/dnd5e/engine/effects.types";
import type {
  CombatantDef,
  FactionDef,
  EncounterEvent,
  EventTrigger,
  EventAction,
  EventTargets,
} from "@/types/encounter.types";
import type { Monster, MonsterIndexEntry } from "@/types/monster.types";
import type { NpcListRow } from "@/types/npc.types";

const events = defineModel<EncounterEvent[]>("events", { required: true });
const props = defineProps<{
  combatants: CombatantDef[];
  monsters: Monster[];
  pickableMonsters: MonsterIndexEntry[];
  /** Needed only to name NPC spawns in an event's summary line. This editor
   *  cannot author one — NPC reinforcements come from the runner's
   *  complication generator (#604) — but it does have to describe them
   *  honestly once they exist on the encounter. */
  npcs: NpcListRow[];
  factions: FactionDef[];
}>();

const toast = useToast();
const localEvents = ref<EncounterEvent[]>(events.value.map((e) => ({ ...e })));

watch(events, (next) => {
  const nextIds = next.map((e) => e.id).join(",");
  const localIds = localEvents.value.map((e) => e.id).join(",");
  if (nextIds !== localIds) {
    localEvents.value = next.map((e) => ({ ...e }));
  }
});

function emitEvents() {
  events.value = localEvents.value.map((e) => ({ ...e }));
}

// Monster map for combatantLabel
const monsterMap = computed(() => new Map(props.monsters.map((m) => [m.id, m])));

function monsterName(monsterId: string | null): string {
  if (!monsterId) return "Unknown";
  return monsterMap.value.get(monsterId)?.name ?? "Unknown";
}

const npcMap = computed(() => new Map(props.npcs.map((n) => [n.id, n])));

function npcName(npcId: string | null): string {
  if (!npcId) return "Unknown";
  return npcMap.value.get(npcId)?.name ?? "Unknown";
}

function combatantLabel(entry: CombatantDef): string {
  return entry.custom_name || monsterName(entry.monster_id);
}

// Only monster combatants are relevant for triggers
const monsterCombatants = computed(() =>
  props.combatants.filter((c) => c.monster_id),
);

const monsterCombatantOptions = computed(() =>
  monsterCombatants.value.map((c) => ({ id: c.id, name: combatantLabel(c) })),
);

function combatantLabelById(defId: string): string {
  const entry = props.combatants.find((c) => c.id === defId);
  if (!entry) return "?";
  return combatantLabel(entry);
}

function eventSummary(event: EncounterEvent): string {
  const t = event.trigger;
  let trigStr = "";
  if (t.type === "round_start") trigStr = `Round ${t.round} start`;
  else if (t.type === "combatant_hp_pct") {
    const name = combatantLabelById(t.combatant_def_id);
    trigStr = `${name} HP ≤ ${t.pct}%`;
  } else if (t.type === "combatant_dies") {
    const name = combatantLabelById(t.combatant_def_id);
    trigStr = `${name} dies`;
  } else trigStr = "Manual";

  const acts = event.actions
    .map((a) => {
      if (a.type === "spawn_combatants") {
        return a.spawns
          .map((s) => `Spawn ${s.count}× ${s.kind === "npc" ? npcName(s.monster_id) : monsterName(s.monster_id)}`)
          .join(", ");
      }
      if (a.type === "environment_effect") return `Hazard: ${a.label}`;
      if (a.type === "effect") return `${event.name}: ${describeEffectAction(a)}`;
      return `Broadcast: "${a.message}"`;
    })
    .join("; ");

  return `${trigStr} → ${acts}`;
}

function toggleVisibility(event: EncounterEvent) {
  const idx = localEvents.value.findIndex((e) => e.id === event.id);
  if (idx >= 0) {
    localEvents.value[idx] = {
      ...localEvents.value[idx],
      is_player_visible: !localEvents.value[idx].is_player_visible,
    };
    emitEvents();
  }
}

function removeEvent(id: string) {
  const idx = localEvents.value.findIndex((e) => e.id === id);
  if (idx >= 0) {
    localEvents.value.splice(idx, 1);
    emitEvents();
  }
}

// Add event form
const showEventForm = ref(false);
const eventFormError = ref("");
const newEvent = ref({
  name: "",
  triggerType: "round_start" as "round_start" | "combatant_hp_pct" | "combatant_dies" | "manual",
  round: 2,
  combatant_def_id: "",
  pct: 50,
  actionType: "spawn_combatants" as "spawn_combatants" | "broadcast_message" | "effect",
  message: "",
  effectTargets: "everyone" as EventTargets,
  effectSaveAbility: "" as AbilityKey | "",
  effectSaveDc: 13,
  effects: [] as PassiveEffect[],
  spawnMonster: "",
  spawnCount: 1,
  spawnFaction: "enemy",
  fire_once: true,
  is_player_visible: false,
});

function buildTrigger(
  data: typeof newEvent.value,
  errorRef: { value: string },
): EventTrigger | null {
  if (data.triggerType === "round_start") {
    return { type: "round_start", round: data.round };
  } else if (data.triggerType === "combatant_hp_pct") {
    if (!data.combatant_def_id) {
      errorRef.value = "Select a combatant for the HP trigger.";
      return null;
    }
    return { type: "combatant_hp_pct", combatant_def_id: data.combatant_def_id, pct: data.pct };
  } else if (data.triggerType === "combatant_dies") {
    if (!data.combatant_def_id) {
      errorRef.value = "Select a combatant for the On Death trigger.";
      return null;
    }
    return { type: "combatant_dies", combatant_def_id: data.combatant_def_id };
  } else {
    return { type: "manual" };
  }
}

function buildActions(
  data: typeof newEvent.value,
  errorRef: { value: string },
): EventAction[] | null {
  if (data.actionType === "spawn_combatants") {
    if (!data.spawnMonster) {
      errorRef.value = "Select a monster to spawn.";
      return null;
    }
    return [
      {
        type: "spawn_combatants",
        spawns: [{ monster_id: data.spawnMonster, count: data.spawnCount, faction_id: data.spawnFaction }],
      },
    ];
  } else if (data.actionType === "effect") {
    const problem = eventEffectsError(data.name, { effects: data.effects, saveAbility: data.effectSaveAbility, saveDc: data.effectSaveDc });
    if (problem !== null) {
      errorRef.value = problem;
      toast.error(problem);
      return null;
    }
    return [effectActionOf({ targets: data.effectTargets, saveAbility: data.effectSaveAbility, saveDc: data.effectSaveDc, effects: data.effects })];
  } else {
    if (!data.message.trim()) {
      errorRef.value = "Broadcast message cannot be empty.";
      return null;
    }
    return [{ type: "broadcast_message", message: data.message }];
  }
}

function addEvent() {
  const t = newEvent.value;
  eventFormError.value = "";
  if (!t.name.trim()) {
    eventFormError.value = "Event name is required.";
    return;
  }
  const trigger = buildTrigger(t, eventFormError);
  if (!trigger) return;
  const actions = buildActions(t, eventFormError);
  if (!actions) return;

  localEvents.value.push({
    id: crypto.randomUUID(),
    name: t.name.trim(),
    trigger,
    actions,
    fire_once: t.fire_once,
    is_player_visible: t.is_player_visible,
  });
  emitEvents();

  Object.assign(newEvent.value, {
    name: "",
    triggerType: "round_start",
    round: 2,
    combatant_def_id: "",
    pct: 50,
    actionType: "spawn_combatants",
    message: "",
    effectTargets: "everyone",
    effectSaveAbility: "",
    effectSaveDc: 13,
    effects: [],
    spawnMonster: "",
    spawnCount: 1,
    spawnFaction: "enemy",
    fire_once: true,
    is_player_visible: false,
  });
  showEventForm.value = false;
}

// Edit event
const editingEventId = ref<string | null>(null);
const editEventError = ref("");
const editEventData = ref({
  name: "",
  triggerType: "round_start" as "round_start" | "combatant_hp_pct" | "combatant_dies" | "manual",
  round: 2,
  combatant_def_id: "",
  pct: 50,
  actionType: "spawn_combatants" as "spawn_combatants" | "broadcast_message" | "effect",
  message: "",
  effectTargets: "everyone" as EventTargets,
  effectSaveAbility: "" as AbilityKey | "",
  effectSaveDc: 13,
  effects: [] as PassiveEffect[],
  spawnMonster: "",
  spawnCount: 1,
  spawnFaction: "enemy",
  fire_once: true,
  is_player_visible: false,
});

function startEditEvent(event: EncounterEvent) {
  const t = event.trigger;
  const a = event.actions[0];
  editEventData.value = {
    name: event.name,
    triggerType: t.type as typeof editEventData.value.triggerType,
    round: t.type === "round_start" ? t.round : 2,
    combatant_def_id: (t as { combatant_def_id?: string }).combatant_def_id ?? "",
    pct: t.type === "combatant_hp_pct" ? t.pct : 50,
    actionType: (a?.type ?? "spawn_combatants") as typeof editEventData.value.actionType,
    message: a?.type === "broadcast_message" ? a.message : "",
    effectTargets: a?.type === "effect" ? a.targets : "everyone",
    effectSaveAbility: a?.type === "effect" && a.save !== null ? a.save.ability : "",
    effectSaveDc: a?.type === "effect" && a.save !== null ? a.save.dc : 13,
    effects: a?.type === "effect" ? [...a.effects] : [],
    spawnMonster: a?.type === "spawn_combatants" ? (a.spawns[0]?.monster_id ?? "") : "",
    spawnCount: a?.type === "spawn_combatants" ? (a.spawns[0]?.count ?? 1) : 1,
    spawnFaction: a?.type === "spawn_combatants" ? (a.spawns[0]?.faction_id ?? "enemy") : "enemy",
    fire_once: event.fire_once,
    is_player_visible: event.is_player_visible ?? false,
  };
  editingEventId.value = event.id;
  editEventError.value = "";
  showEventForm.value = false;
}

function cancelEditEvent() {
  editingEventId.value = null;
  editEventError.value = "";
}

function saveEditEvent() {
  const t = editEventData.value;
  editEventError.value = "";
  if (!t.name.trim()) {
    editEventError.value = "Event name is required.";
    return;
  }
  const trigger = buildTrigger(t, editEventError);
  if (!trigger) return;
  const actions = buildActions(t, editEventError);
  if (!actions) return;

  const idx = localEvents.value.findIndex((e) => e.id === editingEventId.value);
  if (idx >= 0) {
    localEvents.value[idx] = {
      id: editingEventId.value!,
      name: t.name.trim(),
      trigger,
      actions,
      fire_once: t.fire_once,
      is_player_visible: t.is_player_visible,
    };
    emitEvents();
  }
  editingEventId.value = null;
}
</script>
