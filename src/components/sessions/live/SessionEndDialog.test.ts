// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import SessionEndDialog from "./SessionEndDialog.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";

function mountDialog() {
  return mount(SessionEndDialog, { props: { open: true }, global: { stubs: { teleport: true } } });
}

describe("SessionEndDialog", () => {
  // Bug (#1437): a dismissal (Escape, a click beside the panel) must never end the session.
  it("a dismissal means keep running and nothing else", () => {
    const w = mountDialog();
    w.findComponent(AppModal).vm.$emit("close");
    expect(w.emitted("keep")).toHaveLength(1);
    expect(w.emitted("recap")).toBeUndefined();
    expect(w.emitted("plain")).toBeUndefined();
  });

  it("each button emits its own choice", async () => {
    const w = mountDialog();
    const press = (label: string) => w.findAll("button").find((b) => b.text() === label)?.trigger("click");
    await press("End and write the recap");
    await press("End without notes");
    await press("Keep it running");
    expect(Object.keys(w.emitted()).filter((k) => ["recap", "plain", "keep"].includes(k)).sort()).toEqual(["keep", "plain", "recap"]);
  });
});
