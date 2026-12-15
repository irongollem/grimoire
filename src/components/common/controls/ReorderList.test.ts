import { describe, it, expect, afterEach } from "vitest";
import { mount, enableAutoUnmount } from "@vue/test-utils";
import { h, nextTick } from "vue";
import ReorderList from "./ReorderList.vue";

const Icon = { render: () => h("svg", { "data-icon": "" }) };
const items = ["a", "b", "c"].map((id) => ({ id, label: id.toUpperCase(), icon: Icon }));
const ROW = 40;

enableAutoUnmount(afterEach);

function mountList(props: { badgeCount?: number; badgeLabel?: string } = {}) {
  const wrapper = mount(ReorderList, {
    props: { items, ...props },
    slots: { trailing: ({ item, badged }: { item: { id: string }; badged: boolean }) => h("i", `${item.id}:${badged}`) },
    attachTo: document.body,
  });
  // The test DOM lays nothing out: give the rows a height to be dragged over.
  wrapper.findAll("li").forEach((row, i) => {
    row.element.getBoundingClientRect = () => new DOMRect(0, i * ROW, 200, ROW);
  });
  return wrapper;
}

async function press(wrapper: ReturnType<typeof mountList>, row: number) {
  const handle = wrapper.findAll('[data-testid="reorder-handle"]')[row];
  (handle.element as HTMLElement).setPointerCapture = () => {};
  await handle.trigger("pointerdown", { pointerId: 1, clientY: row * ROW + 5 });
}

async function send(type: "pointermove" | "pointerup" | "pointercancel", clientY = 0) {
  window.dispatchEvent(new PointerEvent(type, { clientY }));
  await nextTick();
}

const ghost = () => document.body.querySelector('[data-testid="reorder-ghost"]');

describe("ReorderList", () => {
  // Bug caught: the moved row swapped or inserted at the wrong place, or nothing emitted.
  it("emits the whole id order with the dragged row moved to the row it was dropped on", async () => {
    const wrapper = mountList();
    await press(wrapper, 0);
    expect(ghost()?.textContent).toContain("A");
    await send("pointermove", 2 * ROW + 5);
    await send("pointerup");
    expect(wrapper.emitted("reorder")).toEqual([[["b", "c", "a"]]]);
    expect(ghost()).toBeNull();
  });

  // Bug caught: a tap on a handle saving an order, which pins a user who never reordered to today's tabs.
  it("emits nothing for a press and release on the same row", async () => {
    const wrapper = mountList();
    await press(wrapper, 1);
    await send("pointerup");
    expect(wrapper.emitted("reorder")).toBeUndefined();
  });

  // Bug caught: a cancelled touch leaving the ghost up and the next unrelated release reordering.
  it("drops the drag when the pointer is cancelled", async () => {
    const wrapper = mountList();
    await press(wrapper, 0);
    await send("pointermove", 2 * ROW + 5);
    await send("pointercancel");
    expect(ghost()).toBeNull();
    await send("pointerup");
    expect(wrapper.emitted("reorder")).toBeUndefined();
  });

  // Bug caught: the order can only be changed with a pointer, or focus is left behind after a move.
  it("moves a row with the arrow keys and keeps focus on it", async () => {
    const wrapper = mountList();
    const handle = (id: string) => wrapper.get(`[data-handle="${id}"]`);
    await handle("b").trigger("keydown", { key: "ArrowUp" });
    await handle("b").trigger("keydown", { key: "ArrowDown" });
    expect(wrapper.emitted("reorder")).toEqual([[["b", "a", "c"]], [["a", "c", "b"]]]);
    expect(document.activeElement).toBe(handle("b").element);
  });

  // Bug caught: the first row moved "up" (or the last "down") wraps around or saves an order.
  it("does nothing past either end", async () => {
    const wrapper = mountList();
    await wrapper.get('[data-handle="a"]').trigger("keydown", { key: "ArrowUp" });
    await wrapper.get('[data-handle="c"]').trigger("keydown", { key: "ArrowDown" });
    expect(wrapper.emitted("reorder")).toBeUndefined();
  });

  // Bug caught: the second line not drawn, or a hidden row looking like a shown one (or taking the whole list's fade).
  it("draws a row's second line and fades only the dimmed row's name", async () => {
    const wrapper = mountList();
    await wrapper.setProps({ items: [{ ...items[0], sub: "rules" }, { ...items[1], dimmed: true }] });
    const [plain, hidden] = wrapper.findAll("li");
    expect(plain.get('[data-testid="reorder-sub"]').text()).toBe("rules");
    expect(hidden.find('[data-testid="reorder-sub"]').exists()).toBe(false);
    expect(plain.findAll(".opacity-50")).toHaveLength(0);
    const faded = (row: typeof hidden, selector: string) => row.get(selector).element.closest(".opacity-50") !== null;
    expect([faded(hidden, "[data-icon]"), faded(hidden, ".text-label-lg")]).toEqual([true, true]);
    expect(hidden.get("i").element.closest(".opacity-50")).toBeNull();
  });

  // Bug caught: the badge off by one, or the slot told a different row is badged.
  it("badges exactly the first badgeCount rows and tells the trailing slot which they are", () => {
    const rows = mountList({ badgeCount: 2, badgeLabel: "bar" }).findAll("li");
    expect(rows.map((r) => r.find('[data-testid="reorder-badge"]').exists())).toEqual([true, true, false]);
    expect(rows[0].find('[data-testid="reorder-badge"]').text()).toBe("bar");
    expect(rows.map((r) => r.find("i").text())).toEqual(["a:true", "b:true", "c:false"]);
  });
});
