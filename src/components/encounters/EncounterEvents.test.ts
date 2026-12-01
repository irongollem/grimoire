// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { EncounterEvent } from "@/types/encounter.types";
import type { PassiveEffect } from "@/systems/dnd5e/engine/effects.types";

const toastError = vi.fn();
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: toastError, fromError: vi.fn() }) }));

import EncounterEvents from "./EncounterEvents.vue";
import EventEffectFields from "./EventEffectFields.vue";

const prone = { kind: "condition", name: "Prone" } as PassiveEffect;

function mountEditor() {
  return mount(EncounterEvents, {
    props: { events: [], combatants: [], monsters: [], pickableMonsters: [], npcs: [], factions: [] },
    global: { stubs: { EntityCombobox: true } },
  });
}

async function openForm(w: ReturnType<typeof mountEditor>, name: string) {
  await w.findAll("button").find((b) => b.text().includes("Add"))!.trigger("click");
  await w.find("input").setValue(name);
  const action = w.findAll("select")[1];
  await action.setValue("effect");
}

describe("EncounterEvents: put rules on creatures", () => {
  // Bug caught: the third action type was offered but the saved event carried no effect action, so firing it did nothing.
  it("emits an effect action with the chosen targets, save and rules", async () => {
    const w = mountEditor();
    await openForm(w, "Cave-in");
    const fields = w.findComponent(EventEffectFields);
    fields.vm.$emit("update:targets", "party");
    fields.vm.$emit("update:saveAbility", "dex");
    fields.vm.$emit("update:saveDc", 13);
    fields.vm.$emit("update:effects", [prone]);
    await w.vm.$nextTick();
    await w.findAll("button").find((b) => b.text() === "Add Event")!.trigger("click");
    const events = w.emitted("update:events")![0][0] as EncounterEvent[];
    expect(events[0].actions).toEqual([{ type: "effect", targets: "party", save: { ability: "dex", dc: 13 }, effects: [prone] }]);
    expect(w.text()).toContain("Cave-in: the party, DC 13 Dexterity save, Prone");
  });

  // Bug caught: an event with an unfinished effect was saved, then left out on read, and the DM never saw why.
  it("refuses an effect event with no rules and says so in a toast", async () => {
    toastError.mockClear();
    const w = mountEditor();
    await openForm(w, "Cave-in");
    await w.findAll("button").find((b) => b.text() === "Add Event")!.trigger("click");
    expect(w.emitted("update:events")).toBeUndefined();
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/at least one rule/i));
  });
});
