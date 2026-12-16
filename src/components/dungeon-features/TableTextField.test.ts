import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import TableTextField from "./TableTextField.vue";
import type { TableRefContext } from "@/lib/rollTables/tableField";

const NAMES: Record<string, string> = { streets: "Street names", trinkets: "Trinkets" };

function context(over: Partial<TableRefContext> = {}): TableRefContext {
  return {
    options: [
      { id: "streets", name: "Street names", book: null },
      { id: "trinkets", name: "Trinkets", book: "Grimoire Dungeon Craft" },
    ],
    nameOf: (id) => NAMES[id] ?? null,
    selfId: "scene",
    ...over,
  };
}

let mounted: ReturnType<typeof mountField> | null = null;

function mountField(model: string, tables = context()) {
  const wrapper = mount(TableTextField, {
    attachTo: document.body,
    props: {
      modelValue: model,
      tables,
      "onUpdate:modelValue": (value: string) => wrapper.setProps({ modelValue: value }),
    },
  });
  mounted = wrapper;
  return wrapper;
}

afterEach(() => {
  mounted?.unmount();
  mounted = null;
});

const box = (w: ReturnType<typeof mountField>) => w.get('[role="textbox"]').element as HTMLElement;
const value = (w: ReturnType<typeof mountField>) => w.props("modelValue");
const options = () => [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];

function caret(node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

/** Type at the end of the field, as a browser does: the DOM changes, then `input`. */
async function type(w: ReturnType<typeof mountField>, text: string) {
  const el = box(w);
  let last = el.lastChild;
  if (!(last instanceof Text)) last = el.appendChild(document.createTextNode(""));
  (last as Text).data += text;
  caret(last, (last as Text).data.length);
  await w.get('[role="textbox"]').trigger("input");
}

describe("TableTextField", () => {
  it("shows each token as its table's @Name, never the token", () => {
    const w = mountField("A {{table:streets}} hawker selling {{table:trinkets}}");
    expect(box(w).textContent?.replaceAll("​", "")).toBe("A @Street names hawker selling @Trinkets");
  });

  it("says a table that no longer exists is missing", () => {
    const w = mountField("{{table:gone}}");
    expect(box(w).textContent).toContain("@missing table");
  });

  it("keeps the tokens of the chips when text is typed beside them", async () => {
    const w = mountField("A {{table:streets}}");
    await type(w, " hawker");
    expect(value(w)).toBe("A {{table:streets}} hawker");
  });

  it("offers the tables matching what follows @ and writes the picked one as a token", async () => {
    const w = mountField("");
    await type(w, "A @trin");
    expect(options().map((o) => o.textContent)).toEqual([expect.stringContaining("Trinkets")]);
    expect(options()[0].textContent).toContain("Grimoire Dungeon Craft");
    options()[0].click();
    await w.vm.$nextTick();
    expect(value(w)).toBe("A {{table:trinkets}} ");
    expect(options()).toHaveLength(0);
  });

  it("picks with the arrow keys and Enter", async () => {
    const w = mountField("");
    await type(w, "@");
    await w.get('[role="textbox"]').trigger("keydown", { key: "ArrowDown" });
    await w.get('[role="textbox"]').trigger("keydown", { key: "Enter" });
    expect(value(w)).toBe("{{table:trinkets}} ");
  });

  it("closes the list on Escape without the surrounding dialog seeing the key", async () => {
    const w = mountField("");
    await type(w, "@");
    let heard = false;
    const listen = () => { heard = true; };
    document.body.addEventListener("keydown", listen);
    await w.get('[role="textbox"]').trigger("keydown", { key: "Escape" });
    document.body.removeEventListener("keydown", listen);
    expect(options()).toHaveLength(0);
    expect(heard).toBe(false);
  });

  it("never lets Enter start a second line", () => {
    const w = mountField("Fog");
    const enter = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
    box(w).dispatchEvent(enter);
    const phoneEnter = new InputEvent("beforeinput", { inputType: "insertParagraph", cancelable: true });
    box(w).dispatchEvent(phoneEnter);
    expect(enter.defaultPrevented).toBe(true);
    expect(phoneEnter.defaultPrevented).toBe(true);
  });

  it("removes a whole chip on Backspace right after it", async () => {
    const w = mountField("A {{table:streets}}");
    caret(box(w).lastChild as Node, 1);
    await w.get('[role="textbox"]').trigger("keydown", { key: "Backspace" });
    expect(value(w)).toBe("A ");
  });

  it("leaves a chip alone when Backspace has text to delete first", async () => {
    const w = mountField("{{table:streets}} by night");
    const last = box(w).lastChild as Text;
    caret(last, last.data.length);
    const back = new KeyboardEvent("keydown", { key: "Backspace", cancelable: true });
    box(w).dispatchEvent(back);
    expect(back.defaultPrevented).toBe(false);
    expect(value(w)).toBe("{{table:streets}} by night");
  });

  it("pastes plain text on one line", async () => {
    const w = mountField("A ");
    caret(box(w).firstChild as Node, 2);
    await w.get('[role="textbox"]').trigger("paste", {
      clipboardData: { getData: () => "cold\r\nwind" },
    });
    expect(value(w)).toBe("A cold wind");
    // The box itself too: a kept newline would draw a second line.
    expect(box(w).textContent).toBe("A cold wind");
  });

  // Bug: a chip moved with cut and paste comes back as dead "@Name" text that never rolls and that players read.
  it("carries a chip through cut and paste as a chip", async () => {
    const w = mountField("A {{table:streets}} hawker");
    const el = box(w);
    const range = document.createRange();
    range.selectNode(el.querySelector("[data-table-id]") as Element);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    let held = "";
    const clipboardData = { setData: (_: string, data: string) => (held = data), getData: () => held };

    await w.get('[role="textbox"]').trigger("cut", { clipboardData });
    expect(held).toBe("{{table:streets}}");
    expect(value(w)).toBe("A  hawker");

    const end = el.lastChild as Text;
    caret(end, end.data.length);
    await w.get('[role="textbox"]').trigger("paste", { clipboardData });
    expect(value(w)).toBe("A  hawker{{table:streets}}");
    expect(el.querySelector("[data-table-id]")?.textContent).toBe("@Street names");
    // The caret stays after what was pasted, where the next words belong.
    const at = window.getSelection()?.anchorNode as Node;
    expect(el.querySelector("[data-table-id]")?.nextSibling).toBe(at);
  });

  it("copies a selection with its chips and leaves the field as it was", async () => {
    const w = mountField("A {{table:streets}} hawker");
    const range = document.createRange();
    range.selectNodeContents(box(w));
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    const setData = vi.fn();
    await w.get('[role="textbox"]').trigger("copy", { clipboardData: { setData } });
    expect(setData).toHaveBeenCalledWith("text/plain", "A {{table:streets}} hawker");
    expect(value(w)).toBe("A {{table:streets}} hawker");
  });

  it("renames its chips when the table is renamed", async () => {
    const w = mountField("{{table:streets}}");
    await w.setProps({ tables: context({ nameOf: () => "Lanes" }) });
    expect(box(w).textContent).toContain("@Lanes");
  });

  it("keeps the @ list under the field when the page scrolls", async () => {
    const w = mountField("");
    await type(w, "@trin");
    box(w).getBoundingClientRect = () => new DOMRect(20, 70, 200, 30);
    window.dispatchEvent(new Event("scroll"));
    await w.vm.$nextTick();
    expect(document.body.querySelector<HTMLElement>('[role="listbox"]')?.style.top).toBe("104px");
  });

  it("redraws when the model is changed from outside", async () => {
    const w = mountField("Fog");
    await w.setProps({ modelValue: "Rain" });
    expect(box(w).textContent).toBe("Rain");
  });
});
