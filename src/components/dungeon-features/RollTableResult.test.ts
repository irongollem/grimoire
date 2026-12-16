import { mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import RollTableResult from "./RollTableResult.vue";
import { rollTable } from "@/lib/rollTables/engine";
import type { RolledEntry } from "@/lib/rollTables/rollTableRoll";

const table = (id: string, name: string, entry: Partial<RolledEntry> & { label: string }) => ({
  id,
  name,
  dice: "1d4",
  entries: [{ min: 1, max: 4, ...entry }],
});

describe("RollTableResult", () => {
  it("shows what the named tables rolled, with a nested entry's note and fight under its line", () => {
    const inner = table("inner", "Ambushers", { label: "bandits", notes: "Six of them", encounter_id: "e9" });
    const result = rollTable<RolledEntry>(table("outer", "Road", { label: "An ambush: {{table:inner}}" }), { seed: 1, resolve: () => inner });
    const w = mount(RollTableResult, { props: { result }, global: { stubs: { RouterLink: RouterLinkStub } } });
    expect(w.text()).toContain("An ambush: bandits");
    expect(w.text()).not.toContain("{{table:");
    const line = w.get("li");
    expect(line.text()).toContain("↳ Ambushers: bandits");
    expect(line.text()).toContain("Six of them");
    expect(line.findComponent(RouterLinkStub).props("to")).toBe("/encounters/e9");
  });

  it("says why a table was not rolled", () => {
    const self = table("self", "Echo", { label: "{{table:self}}" });
    const result = rollTable<RolledEntry>(self, { seed: 1, resolve: vi.fn(() => self) });
    const w = mount(RollTableResult, { props: { result } });
    expect(w.get("li").text()).toContain("already being rolled");
  });
});
