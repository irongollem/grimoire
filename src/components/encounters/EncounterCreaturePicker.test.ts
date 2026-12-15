import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { nextTick } from "vue";
import EncounterCreaturePicker from "./EncounterCreaturePicker.vue";
import type { CombatantDef } from "@/types/encounter.types";
import type { MonsterIndexEntry } from "@/types/monster.types";

// Only the titles read is replaced; `sourceLabel` decides what each row is called.
vi.mock("@/composables/library/useSourceTitles", async () => {
  const { sourceLabel } = await import("@/lib/library/sourceLabel");
  return {
    useSourceTitles: () => ({
      labelFor: (source: string | null, title?: string | null) =>
        sourceLabel(source, title, new Map([["grimoire-bestiary", "Grimoire Bestiary"]])),
    }),
  };
});

function monster(name: string, over: Partial<MonsterIndexEntry> = {}): MonsterIndexEntry {
  return { id: name, name, challenge_rating: "2", source: null, source_title: null, is_shared: false, campaign_id: null, ...over } as MonsterIndexEntry;
}

const monsters = [
  monster("Hobgoblin", { is_shared: true, source: "grimoire-bestiary" }),
  monster("Hobnock Foreman", { source: "Grimoire:AI" }),
];

function mountPicker() {
  const wrapper = mount(EncounterCreaturePicker, {
    props: {
      combatants: [] as CombatantDef[],
      "onUpdate:combatants": (next: CombatantDef[]) => wrapper.setProps({ combatants: next }),
      monsters,
      npcs: [],
      hiddenMonsterIds: new Set<string>(),
    },
    attachTo: document.body,
  });
  return wrapper;
}

async function search(wrapper: ReturnType<typeof mountPicker>, text: string) {
  const input = wrapper.get("input");
  await input.trigger("focus");
  await input.setValue(text);
  return input;
}

const options = (wrapper: ReturnType<typeof mountPicker>) => wrapper.findAll('[role="option"]');
const slots = (wrapper: ReturnType<typeof mountPicker>) =>
  (wrapper.props("combatants") as CombatantDef[]).map((c) => [c.monster_id, c.count]);

describe("EncounterCreaturePicker", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("lists the campaign's own creatures above the library's", async () => {
    const wrapper = mountPicker();
    await search(wrapper, "hob");
    expect(options(wrapper).map((o) => o.text())).toEqual([
      expect.stringContaining("Hobnock Foreman"),
      expect.stringContaining("Hobgoblin"),
    ]);
    wrapper.unmount();
  });

  it("names a library row's book, and gives an own creature no book or raw source key", async () => {
    const wrapper = mountPicker();
    await search(wrapper, "hob");
    const [own, library] = options(wrapper).map((o) => o.text());
    expect(library).toContain("CR 2 · Grimoire Bestiary");
    expect(own).toBe("Hobnock ForemanCR 2");
    wrapper.unmount();
  });

  it("stays open with its query after a pick, and counts every pick", async () => {
    const wrapper = mountPicker();
    const input = await search(wrapper, "hobn");
    await options(wrapper)[0].trigger("click");
    await options(wrapper)[0].trigger("click");
    expect(slots(wrapper)).toEqual([["Hobnock Foreman", 2]]);
    expect(input.element.value).toBe("hobn");
    expect(options(wrapper)[0].text()).toContain("2 added");
    wrapper.unmount();
  });

  it("adds the arrowed-to creature on Enter, and closes on Escape", async () => {
    const wrapper = mountPicker();
    const input = await search(wrapper, "hob");
    await input.trigger("keydown", { key: "ArrowDown" });
    await input.trigger("keydown", { key: "Enter" });
    expect(slots(wrapper)).toEqual([["Hobgoblin", 1]]);
    await input.trigger("keydown", { key: "Escape" });
    await nextTick();
    expect(options(wrapper)).toHaveLength(0);
    // A closed list must not take an Enter meant for nothing.
    await input.trigger("keydown", { key: "Enter" });
    expect(slots(wrapper)).toEqual([["Hobgoblin", 1]]);
    wrapper.unmount();
  });
});
