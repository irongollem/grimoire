import { computed, defineComponent, h, ref, watch, type Component } from "vue";
import { useRunnerPanelFollow } from "@/composables/encounters/useRunnerPanelFollow";
import { useInjectedRunnerGroupActions } from "@/composables/encounters/useRunnerGroupActions";
import { useEncounterRunStore } from "@/stores/encounterRun";
import type { RunCombatant } from "@/types/encounter.types";

/** Test support for the run screen's layout tests: a monster with a square, and the stand-ins the layout draws around. */
export function monster(id: string, initiative: number): RunCombatant {
  return {
    instance_id: id, type: "monster", name: id, faction_id: "f", initiative, hp: 5, max_hp: 5, ac: "10",
    conditions: [], curses: [], death_saves: { successes: 0, failures: 0 }, dex_mod: 0, position: { x: 1, y: 1 },
  };
}

/** The roster as the layout sees it: a button per row that picks it, and the ids the shared selection holds. */
export const RosterStub = defineComponent({
  name: "PlayRoster",
  props: ["combatants", "selectedId", "activeId"],
  emits: ["select"],
  setup(props, { emit }) {
    const group = useInjectedRunnerGroupActions();
    return () =>
      h("div", { "data-testid": "roster", "data-picked": group.ids.value.join(",") },
        (props.combatants as RunCombatant[]).map((c) =>
          h("button", { "data-testid": `row-${c.instance_id}`, onClick: () => emit("select", c.instance_id) }, c.name)));
  },
});

export const DetailStub = defineComponent({
  name: "RunnerEntityDetail",
  props: ["selectedId", "selectedTrapId", "status", "returnTo", "closable", "hasMap"],
  emits: ["back-to-turn", "toggle-pin", "close", "back-to-start"],
  template: "<div data-testid='card' :data-shown='selectedId' :data-trap='selectedTrapId' :data-status='status' :data-closable='closable'><button data-testid='close' @click=\"$emit('close')\" /><button v-if='returnTo' data-testid='back-to-turn' @click=\"$emit('back-to-turn')\">{{ returnTo }}</button></div>",
});

/** What EncounterRunner does around the layout: it owns the pick, the pin and the trap, and the layout draws them. */
export function hostOf(layout: Component) {
  return defineComponent({
    props: { hasMap: { type: Boolean, default: true }, battleMapReason: { type: String, default: "" } },
    setup(props, { expose }) {
      const store = useEncounterRunStore();
      const follow = useRunnerPanelFollow({
        activeId: () => store.activeCombatant?.instance_id ?? null,
        presentIds: () => store.combatants.map((c) => c.instance_id),
        follow: () => true,
      });
      const trap = ref<string | null>(null);
      const tools = ref(false);
      watch(() => store.activeCombatant?.instance_id, () => { trap.value = null; });
      const returnTo = computed(() => {
        if (follow.status.value !== "picked" && follow.status.value !== "pinned") return null;
        const active = store.activeCombatant;
        return follow.shownId.value === active?.instance_id ? null : (active?.name ?? null);
      });
      expose({ follow, trap, tools });
      return () =>
        h(layout, {
          encounterId: "e1", heroes: [], testRun: false, canGenerate: false, turnTimerSeconds: null, turnResetKey: 0,
          partyMembers: [], pinned: follow.pinned.value, hasMap: props.hasMap, battleMapReason: props.battleMapReason,
          shownId: follow.shownId.value, status: follow.status.value, returnTo: returnTo.value,
          selectedId: follow.selectedId.value, "onUpdate:selectedId": (v: string | null) => { follow.selectedId.value = v; },
          selectedTrapId: trap.value, "onUpdate:selectedTrapId": (v: string | null) => { trap.value = v; },
          toolsOpen: tools.value, "onUpdate:toolsOpen": (v: boolean) => { tools.value = v; },
          onToggleTrap: undefined, onTogglePin: () => follow.togglePin(),
          onBackToTurn: () => { trap.value = null; follow.backToTurn(); },
        });
    },
  });
}
