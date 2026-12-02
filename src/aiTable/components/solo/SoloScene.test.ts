import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";

// The ambience rules are proven in useTableAmbience.test.ts; here only what the column draws and presses.
const toggle = vi.fn();
const offered = ref(false);
const on = ref(false);
const unanswered = ref<string | null>(null);
vi.mock("@/aiTable/composables/useTableAmbience", () => ({
  useTableAmbience: () => ({ offered, on, unanswered, toggle }),
}));
import SoloScene from "./SoloScene.vue";
import type { SceneNpc } from "@/aiTable/composables/useTableScene";

const npc = (over: Partial<SceneNpc> = {}): SceneNpc => ({
  id: "n1",
  name: "Duchess Vael",
  portrait_url: "https://cdn.example/true.webp",
  portrait_focal_point: null,
  disguise_name: null,
  disguise_portrait_url: null,
  disguise_portrait_focal_point: null,
  is_revealed: false,
  unmasked_at: null,
  ...over,
});

beforeEach(() => {
  offered.value = false;
  on.value = false;
  unanswered.value = null;
  toggle.mockClear();
});

describe("SoloScene ambience", () => {
  // Bug caught: a sound button in a place with no sound.
  it("draws no control when the place has no ambience", () => {
    const w = mount(SoloScene, { props: { placeName: "The Workshop", placeId: "p1", here: [] } });
    expect(w.find('[aria-label="Play the ambience"]').exists()).toBe(false);
  });

  // Bug caught: the button that does not switch it on, or that never offers Stop once it plays.
  it("offers Play, then Stop once it is on, and presses through to the switch", async () => {
    offered.value = true;
    const w = mount(SoloScene, { props: { placeName: "The Workshop", placeId: "p1", here: [] } });
    await w.get('[aria-label="Play the ambience"]').trigger("click");
    expect(toggle).toHaveBeenCalledOnce();
    on.value = true;
    await w.vm.$nextTick();
    expect(w.find('[aria-label="Stop the ambience"]').exists()).toBe(true);
  });

  // Bug caught: a button that silently plays nothing.
  it("says which theme nothing answers", () => {
    offered.value = true;
    unanswered.value = "tavern";
    const w = mount(SoloScene, { props: { placeName: "The Workshop", placeId: "p1", here: [] } });
    expect(w.get('[data-testid="solo-ambience-unanswered"]').text()).toContain("No ambient scene is tagged “tavern” yet");
  });
});

describe("SoloScene", () => {
  // Bug caught: the scene column naming a disguised character by their true name, which the player has not learned.
  it("shows a disguised, unrevealed character under the disguise, never the true name", () => {
    const w = mount(SoloScene, { props: { placeName: "The Workshop", here: [npc({ disguise_name: "Mara the baker", disguise_portrait_url: "https://cdn.example/mask.webp" })] } });
    expect(w.text()).toContain("Mara the baker");
    expect(w.text()).not.toContain("Duchess Vael");
    expect(w.html()).not.toContain("true.webp");
  });

  it("shows the true name once the disguise has fallen", () => {
    const w = mount(SoloScene, { props: { placeName: "The Workshop", here: [npc({ disguise_name: "Mara the baker", is_revealed: true })] } });
    expect(w.text()).toContain("Duchess Vael");
  });

  // Bug caught: an empty column that looks broken instead of saying there is no one.
  it("says where you are and that no one is here, when no one is", () => {
    const w = mount(SoloScene, { props: { placeName: "The Locked Workshop", here: [] } });
    expect(w.text()).toContain("The Locked Workshop");
    expect(w.text()).toContain("No one else is here.");
  });

  // Bug caught (seen on a phone, 24 Nov 2026): a place with a name and no summary also read "Nowhere in particular yet",
  // under its own name. Only a scene with no place says that.
  it("says nowhere in particular only when there is no place", () => {
    expect(mount(SoloScene, { props: { placeName: "The Working Kitchen", here: [] } }).text()).not.toContain("Nowhere in particular");
    expect(mount(SoloScene, { props: { placeName: null, here: [] } }).text()).toContain("Nowhere in particular");
  });

  // Bug caught: what went on record spread across the column (it was taking over the story before), or the newest
  // fact buried at the bottom of the list.
  it("keeps what is on record folded shut behind its count, and lists the newest first when opened", async () => {
    const recorded = [{ id: "f1", text: "Rosie took the keys." }, { id: "f2", text: "Rosie ran for the stairs." }];
    const w = mount(SoloScene, { props: { placeName: "The Workshop", here: [], recorded }, attachTo: document.body });
    const section = w.get('[data-testid="solo-record"]');
    expect(section.text()).toContain("On record · 2");
    expect(section.get("ul").isVisible()).toBe(false);
    await section.get("button").trigger("click");
    expect(section.get("ul").isVisible()).toBe(true);
    expect(section.findAll("li").map((li) => li.text())).toEqual(["Rosie ran for the stairs.", "Rosie took the keys."]);
    w.unmount();
  });

  // Bug caught: an empty "On record · 0" heading on a sitting that has recorded nothing.
  it("shows no record section when nothing is on record", () => {
    const w = mount(SoloScene, { props: { placeName: "The Workshop", here: [] } });
    expect(w.find('[data-testid="solo-record"]').exists()).toBe(false);
  });
});

describe("SoloScene here with you", () => {
  const friend = { id: "m2", name: "Toddy Bellows", portrait_url: "https://cdn.example/toddy.webp", portrait_focal_point: null };

  // Bug caught (2 Dec 2026): the party at the table missing from "Here with you" while an NPC of the place showed.
  it("lists the party at the table before the people of the place", () => {
    const w = mount(SoloScene, { props: { placeName: "Inn", here: [npc({ id: "floss", name: "Floss", disguise_name: null })], party: [friend] } });
    const text = w.get('[data-testid="solo-scene"]').text();
    expect(text.indexOf("Toddy Bellows")).toBeGreaterThan(-1);
    expect(text.indexOf("Toddy Bellows")).toBeLessThan(text.indexOf("Floss"));
  });

  // Bug caught: the "No one else is here" line shown beside a party that is.
  it("says no one is here only when neither party nor place has anyone", () => {
    const alone = mount(SoloScene, { props: { placeName: "Inn", here: [] } });
    expect(alone.text()).toContain("No one else is here.");
    const withParty = mount(SoloScene, { props: { placeName: "Inn", here: [], party: [friend] } });
    expect(withParty.text()).not.toContain("No one else is here.");
  });
});
