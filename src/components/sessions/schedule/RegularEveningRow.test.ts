// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import RegularEveningRow from "./RegularEveningRow.vue";
import type { ScheduledEvening } from "@/lib/sessions/sessionSchedule";

function evening(over: Partial<ScheduledEvening> = {}): ScheduledEvening {
  return {
    key: "regular:2026-11-19",
    date: "2026-11-19",
    time: "19:30:00",
    durationMinutes: 240,
    title: "Game night",
    notes: null,
    status: "regular",
    minAttendance: 1,
    session: null,
    skipped: false,
    ...over,
  };
}

function mountRow(e: ScheduledEvening, props: { canStart?: boolean } = {}) {
  return mount(RegularEveningRow, {
    props: { evening: e, rhythmTitle: "Game night", whenLabel: "Thursday 19 November", absentNames: [], playerCount: 2, ...props },
    global: { stubs: { VueDatePicker: true } },
  });
}

describe("RegularEveningRow", () => {
  // Fails if the rename box is prefilled with the rhythm's own title: saving it would pin a copy against the DM's next change of the rhythm.
  it("opens the rename box empty on an unnamed evening and filled on a named one", async () => {
    const plain = mountRow(evening());
    await plain.find('button[aria-label="Rename this evening"]').trigger("click");
    expect((plain.get('input[aria-label="Evening title"]').element as HTMLInputElement).value).toBe("");

    const named = mountRow(evening({ title: "The Heist", session: { id: "r" } as ScheduledEvening["session"] }));
    await named.find('button[aria-label="Rename this evening"]').trigger("click");
    expect((named.get('input[aria-label="Evening title"]').element as HTMLInputElement).value).toBe("The Heist");
  });

  it("submitting the name says so upward", async () => {
    const w = mountRow(evening());
    await w.find('button[aria-label="Rename this evening"]').trigger("click");
    await w.get('input[aria-label="Evening title"]').setValue("The Heist");
    await w.get("form").trigger("submit");
    await flushPromises();
    expect(w.emitted("rename")).toEqual([["The Heist"]]);
  });

  it("offers Start only when asked to", async () => {
    expect(mountRow(evening()).findAll("button").some((b) => b.text() === "Start")).toBe(false);
    const w = mountRow(evening(), { canStart: true });
    await w.findAll("button").find((b) => b.text() === "Start")!.trigger("click");
    expect(w.emitted("start")).toHaveLength(1);
  });

  it("names who cannot make it", () => {
    const w = mount(RegularEveningRow, {
      props: { evening: evening(), rhythmTitle: "Game night", whenLabel: "x", absentNames: ["Bram"], playerCount: 2 },
      global: { stubs: { VueDatePicker: true } },
    });
    expect(w.text()).toContain("Bram can't make it");
    expect(w.text()).toContain("1/2 available");
  });
});
