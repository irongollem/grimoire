import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import PutItOnDialog from "./PutItOnDialog.vue";

const CANDIDATES = [{ id: "a", name: "Ayla" }, { id: "b", name: "Brann" }, { id: "c", name: "Cole" }];
const mountIt = (props: { open?: boolean; busy?: boolean } = {}) =>
  mount(PutItOnDialog, {
    props: { open: true, spellName: "Longstrider", candidates: CANDIDATES, busy: false, ...props },
    global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: { props: ["title"], template: "<h2>{{ title }}</h2>" } } },
  });
const putIt = (w: ReturnType<typeof mountIt>) => w.findAll("button").find((b) => b.text() === "Put it on")!;

describe("PutItOnDialog", () => {
  // Bug caught: "Put it on" enabled with nobody chosen, which sent the cast's effect to no one and read as done.
  it("lists the characters in the order given and puts it on nobody until one is chosen", () => {
    const w = mountIt();
    expect(w.text()).toContain("Put Longstrider on");
    expect(w.findAll("label").map((l) => l.text())).toEqual(["Ayla", "Brann", "Cole"]);
    expect(putIt(w).attributes("disabled")).toBeDefined();
  });

  // Bug caught: only the last ticked character sent, or the ids sent in click order rather than as chosen.
  it("sends every character chosen", async () => {
    const w = mountIt();
    const boxes = w.findAll("input[type=checkbox]");
    await boxes[0].setValue(true);
    await boxes[2].setValue(true);
    await putIt(w).trigger("click");
    expect(w.emitted("confirm")![0]).toEqual([["a", "c"]]);
  });

  // Bug caught: the last cast's targets still ticked when the next one opened, so a second spell went onto people nobody chose.
  it("starts empty each time it opens", async () => {
    const w = mountIt();
    await w.findAll("input[type=checkbox]")[1].setValue(true);
    await w.setProps({ open: false });
    await w.setProps({ open: true });
    expect(putIt(w).attributes("disabled")).toBeDefined();
  });

  // Bug caught: a double click sending the same cast twice while the first was still going.
  it("will not send again while a put is in flight", () => {
    expect(putIt(mountIt({ busy: true })).attributes("disabled")).toBeDefined();
  });

  it("closes on Not now", async () => {
    const w = mountIt();
    await w.findAll("button").find((b) => b.text() === "Not now")!.trigger("click");
    expect(w.emitted("close")).toHaveLength(1);
  });
});
