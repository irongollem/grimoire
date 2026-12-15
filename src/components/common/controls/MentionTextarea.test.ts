// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, describe, expect, it } from "vitest";
import MentionTextarea from "./MentionTextarea.vue";

describe("MentionTextarea", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  // Bug caught: the mention list left where the field was when the page scrolled under it.
  it("keeps its list beside the field as the page moves", async () => {
    const w = mount(MentionTextarea, { props: { modelValue: "", items: [{ id: "n1", label: "Mara" }] }, attachTo: document.body });
    const field = w.get("textarea").element as HTMLTextAreaElement;
    const at = (bottom: number) => { field.getBoundingClientRect = () => ({ left: 10, top: bottom - 40, bottom }) as DOMRect; };
    at(100);
    field.value = "@M";
    field.setSelectionRange(2, 2);
    await w.get("textarea").trigger("input");
    const list = () => document.body.querySelector<HTMLElement>("[data-slip]")!;
    expect(list().style.top).toBe("104px");
    at(60);
    window.dispatchEvent(new Event("scroll"));
    await nextTick();
    expect(list().style.top).toBe("64px");
  });
});
