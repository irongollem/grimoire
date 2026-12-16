import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { nextTick } from "vue";
import EntityCombobox from "./EntityCombobox.vue";

const options = [
  { id: "a", name: "Alder" },
  { id: "b", name: "Birch" },
];

function mountBox(props: { modelValue: string; options: typeof options; selectedLabel?: string | null }) {
  return mount(EntityCombobox, {
    props,
    global: { stubs: { Teleport: true }, directives: { "no-pwm": {} } },
  });
}

const placeholderOf = (w: ReturnType<typeof mountBox>) => w.get("input").attributes("placeholder");

describe("EntityCombobox", () => {
  it("shows the selected option's name from options", () => {
    expect(placeholderOf(mountBox({ modelValue: "b", options }))).toBe("Birch");
  });

  it("falls back to the placeholder when nothing is selected", () => {
    expect(placeholderOf(mountBox({ modelValue: "", options, selectedLabel: "Ignored" }))).toBe("Search…");
  });

  it("shows selectedLabel while the selected id is not in options yet", () => {
    expect(placeholderOf(mountBox({ modelValue: "z", options: [], selectedLabel: "Zephyr" }))).toBe("Zephyr");
  });

  it("prefers the option's name over selectedLabel once options hold the id", () => {
    expect(placeholderOf(mountBox({ modelValue: "a", options, selectedLabel: "Stale" }))).toBe("Alder");
  });

  it("matches a query against matchText when given, the name otherwise", async () => {
    const tagged = [{ id: "p", name: "Healing draught", tag: "potion" }, { id: "r", name: "Rope", tag: "gear" }];
    const tagOf = new Map(tagged.map((t) => [t.id, t.tag]));
    const plain = mount(EntityCombobox, {
      props: { modelValue: "", options: tagged },
      global: { stubs: { Teleport: true }, directives: { "no-pwm": {} } },
    });
    await plain.get("input").setValue("potion");
    expect(plain.findAll("li")).toHaveLength(0);

    const byTag = mount(EntityCombobox, {
      // mount() does not carry the component's generic, so the tag is looked up by id.
      props: { modelValue: "", options: tagged, matchText: (o: { id: string; name: string }) => `${o.name} ${tagOf.get(o.id)}` },
      global: { stubs: { Teleport: true }, directives: { "no-pwm": {} } },
    });
    await byTag.get("input").setValue("potion");
    expect(byTag.findAll("li").map((li) => li.text())).toEqual(["Healing draught"]);
  });

  // Bug caught: an option's own match_text ignored, or the plain thing buried under everything made from it.
  it("matches an option's match_text, with the names that say it first", async () => {
    const made = [{ id: "f", name: "Flame Tongue", match_text: "Flame Tongue\nFlame Tongue Longsword" }, { id: "l", name: "Longsword" }];
    const w = mount(EntityCombobox, { props: { modelValue: "", options: made }, global: { stubs: { Teleport: true }, directives: { "no-pwm": {} } } });
    await w.get("input").setValue("longsword");
    expect(w.findAll("li").map((li) => li.text())).toEqual(["Longsword", "Flame Tongue"]);
  });

  it("emits open each time the dropdown opens", async () => {
    const w = mountBox({ modelValue: "", options });
    await w.get("input").trigger("focus");
    expect(w.emitted("open")).toHaveLength(1);
    await w.get("input").trigger("keydown.escape");
    await w.get("input").trigger("focus");
    expect(w.emitted("open")).toHaveLength(2);
  });

  it("renders the hooks Vellum styles its field by", () => {
    const input = mountBox({ modelValue: "", options }).get("input");
    expect(input.attributes("data-field")).toBe("combobox");
    expect(input.attributes("data-field-size")).toBe("body");
    expect(input.attributes("data-field-tone")).toBe("card");
  });

  it("marks its open list as a floating slip", async () => {
    const w = mountBox({ modelValue: "", options });
    await w.get("input").trigger("focus");
    expect(w.find("ul[data-slip]").exists()).toBe(true);
  });

  describe("choosing", () => {
    it("picks an option with the mouse, closes the list and clears what was typed", async () => {
      const w = mountBox({ modelValue: "", options });
      const input = w.get("input");
      await input.setValue("bir");
      await w.findAll("li").find((li) => li.text() === "Birch")!.trigger("mousedown");

      expect(w.emitted("update:modelValue")).toEqual([["b"]]);
      expect(w.find("ul").exists()).toBe(false);
      expect((input.element as HTMLInputElement).value).toBe("");
    });

    it("Enter picks the first match of what was typed, not the first option overall", async () => {
      const w = mountBox({ modelValue: "", options });
      await w.get("input").setValue("bir");
      await w.get("input").trigger("keydown.enter");
      expect(w.emitted("update:modelValue")).toEqual([["b"]]);
    });

    it("Enter with nothing matching picks nothing", async () => {
      const w = mountBox({ modelValue: "", options });
      await w.get("input").setValue("zzz");
      await w.get("input").trigger("keydown.enter");
      expect(w.emitted("update:modelValue")).toBeUndefined();
    });

    it("the clear button empties the selection, and only shows while something is selected", async () => {
      const empty = mountBox({ modelValue: "", options });
      expect(empty.find("button").exists()).toBe(false);

      const w = mountBox({ modelValue: "a", options });
      await w.get("button").trigger("mousedown");
      expect(w.emitted("update:modelValue")).toEqual([[""]]);
    });

    it("Escape closes the list and drops the half-typed query", async () => {
      const w = mountBox({ modelValue: "", options });
      await w.get("input").setValue("bir");
      expect(w.find("ul").exists()).toBe(true);
      await w.get("input").trigger("keydown.escape");
      expect(w.find("ul").exists()).toBe(false);
      expect((w.get("input").element as HTMLInputElement).value).toBe("");
    });

    it("matches regardless of case and surrounding spaces", async () => {
      const w = mountBox({ modelValue: "", options });
      await w.get("input").setValue("  bIR ");
      expect(w.findAll("li").map((li) => li.text())).toEqual(["Birch"]);
    });

    it("lists at most 50 options, so a huge catalogue does not flood the page", async () => {
      const many = Array.from({ length: 80 }, (_, i) => ({ id: `n${i}`, name: `Tree ${i}` }));
      const w = mountBox({ modelValue: "", options: many });
      await w.get("input").trigger("focus");
      expect(w.findAll("li")).toHaveLength(50);
      await w.get("input").setValue("tree");
      expect(w.findAll("li")).toHaveLength(50);
    });
  });

  describe("keys inside a dialog", () => {
    function mountAttached() {
      const w = mount(EntityCombobox, {
        props: { modelValue: "", options, "onUpdate:modelValue": (v: string) => w.setProps({ modelValue: v }) },
        attachTo: document.body,
        global: { stubs: { Teleport: true }, directives: { "no-pwm": {} } },
      });
      return w;
    }
    /** Presses a key in the field and says whether it reached the document, where a dialog listens. */
    async function press(w: ReturnType<typeof mountAttached>, key: string) {
      let reachedDocument = false;
      const listener = () => {
        reachedDocument = true;
      };
      document.addEventListener("keydown", listener);
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      w.get("input").element.dispatchEvent(event);
      document.removeEventListener("keydown", listener);
      await nextTick();
      return { reachedDocument, prevented: event.defaultPrevented };
    }

    // Bug: one Escape closed the list and the dialog around it together.
    it("keeps the Escape that closes the list to itself, and lets the next one through", async () => {
      const w = mountAttached();
      await w.get("input").setValue("bir");
      expect(await press(w, "Escape")).toEqual({ reachedDocument: false, prevented: true });
      expect(w.find("ul").exists()).toBe(false);
      expect(await press(w, "Escape")).toEqual({ reachedDocument: true, prevented: false });
      w.unmount();
    });

    // Bug: a field with no options swallowed the first Escape, with no list on screen to close.
    it("lets Escape through when the open list renders nothing", async () => {
      const w = mountAttached();
      await w.setProps({ options: [] });
      await w.get("input").trigger("focus");
      expect(await press(w, "Escape")).toEqual({ reachedDocument: true, prevented: false });
      w.unmount();
    });

    // Bug: Enter after a pick replaced it with the first option.
    it("leaves the pick alone on Enter once the list has closed, without submitting the form", async () => {
      const w = mountAttached();
      await w.get("input").setValue("bir");
      await press(w, "Enter");
      expect((await press(w, "Enter")).prevented).toBe(true);
      expect(w.emitted("update:modelValue")).toEqual([["b"]]);
      w.unmount();
    });
  });

  describe("keepQuery", () => {
    // Bug: the field showed the new search while the caller still held the earlier pick.
    it("drops the pick when the reader types, and keeps what was typed", async () => {
      const w = mount(EntityCombobox, {
        props: { modelValue: "a", options, keepQuery: true, "onUpdate:modelValue": (v: string) => w.setProps({ modelValue: v }) },
        global: { stubs: { Teleport: true }, directives: { "no-pwm": {} } },
      });
      await w.get("input").setValue("bi");
      expect(w.emitted("update:modelValue")).toEqual([[""]]);
      expect((w.get("input").element as HTMLInputElement).value).toBe("bi");
    });

    // Bug: a picker that drops the query on close lost its pick the moment the reader searched and backed out.
    it("leaves the pick alone without keepQuery", async () => {
      const w = mountBox({ modelValue: "a", options });
      await w.get("input").setValue("bi");
      expect(w.emitted("update:modelValue")).toBeUndefined();
    });
  });

  describe("footer slot", () => {
    function mountWithFooter(withFooter: boolean) {
      return mount(EntityCombobox, {
        props: { modelValue: "", options },
        slots: withFooter
          ? { footer: `<template #footer="{ query }"><button data-test="footer-btn">Create "{{ query }}"</button></template>` }
          : {},
        global: { stubs: { Teleport: true }, directives: { "no-pwm": {} } },
      });
    }

    it("renders below the options with the typed query", async () => {
      const w = mountWithFooter(true);
      await w.get("input").setValue("bir");
      expect(w.get("[data-test=footer-btn]").text()).toBe('Create "bir"');
      expect(w.findAll("li").some((li) => li.text() === "Birch")).toBe(true);
    });

    it("is absent when the caller provides none", async () => {
      const w = mountWithFooter(false);
      await w.get("input").setValue("zzz");
      expect(w.find("[data-test=footer-btn]").exists()).toBe(false);
      expect(w.text()).toContain("No matches");
    });

    it("stays clickable, in place of No matches, when nothing matches", async () => {
      const w = mountWithFooter(true);
      await w.get("input").setValue("zzz");
      expect(w.text()).not.toContain("No matches");
      expect(w.find("ul[data-slip]").exists()).toBe(true);
      expect(w.find("[data-test=footer-btn]").exists()).toBe(true);
    });
  });
});
