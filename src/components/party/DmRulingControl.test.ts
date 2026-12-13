// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const m = vi.hoisted(() => ({ grant: vi.fn(), end: vi.fn(), error: vi.fn() }));
vi.mock("@/composables/party/useRollRulings", () => ({ useGrantRollRuling: () => ({ mutateAsync: m.grant, isPending: ref(false) }) }));
vi.mock("@/composables/party/useParty", () => ({ useEndActiveEffect: () => ({ mutateAsync: m.end, isPending: ref(false) }) }));
vi.mock("@/composables/rules/useRuleset", () => ({ useRuleset: () => ({ ruleset: ref("2024") }) }));
vi.mock("@/composables/useBreakpoint", async (orig) => ({ ...(await orig<object>()), useBelow: () => ref(false) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: m.error, fromError: (e: unknown) => String(e) }) }));

import { underTestRun } from "@/test/testRunProvide";
import type { PartyMember } from "@/types/party.types";
import DmRulingControl from "./DmRulingControl.vue";

const DM_RULING = [{ kind: "d20_mode", test: { roll: "any" }, mode: "advantage" }];
function member(overrides: Partial<PartyMember> = {}): PartyMember {
  return { id: "pm1", name: "Bram", conditions: [], active_effects: [], rule_effects: [], ...overrides } as unknown as PartyMember;
}
async function open(props: { member: PartyMember }) {
  const w = mount(DmRulingControl, { props, global: { stubs: { teleport: true } } });
  await w.find("button[aria-label='Ruling for Bram']").trigger("click");
  // The body is loaded on first open.
  await vi.dynamicImportSettled();
  await flushPromises();
  return w;
}
const pick = (w: Awaited<ReturnType<typeof open>>, label: string) => w.findAll("button").find((b) => b.text() === label)!;

describe("DmRulingControl", () => {
  beforeEach(() => { m.grant.mockReset(); m.end.mockReset(); m.error.mockReset(); });

  // Bug caught: Grant sending the defaults regardless of the choice, or the reason untrimmed.
  it("grants the chosen mode and clock with the typed reason, then closes", async () => {
    m.grant.mockResolvedValue(undefined);
    const w = await open({ member: member() });
    expect(w.text()).toContain("Give Bram");
    await pick(w, "Disadvantage").trigger("click");
    await pick(w, "Until I remove it").trigger("click");
    await w.find("input").setValue("High ground");
    await pick(w, "Grant").trigger("click");
    await flushPromises();
    expect(m.grant).toHaveBeenCalledWith({ memberId: "pm1", mode: "disadvantage", until: "dismissed", reason: "High ground" });
    expect(w.find("[role='dialog']").exists()).toBe(false);
  });

  // Bug caught: the preview ignoring the chosen mode (it must be re-judged by the engine when the DM flips the choice).
  it("words the preview from the engine for the chosen mode", async () => {
    const w = await open({ member: member() });
    expect(w.get("[data-testid='ruling-preview']").text()).toContain("rolls with advantage");
    await pick(w, "Disadvantage").trigger("click");
    expect(w.get("[data-testid='ruling-preview']").text()).toContain("rolls with disadvantage");
  });

  // Bug caught: a ruling already in place invisible to the DM, with no way to take it back.
  it("shows the ruling in place and Remove ends it by id", async () => {
    const w = await open({
      member: member({ active_effects: [{ id: "r1", label: "DM's ruling", spell_id: null, by_member: null, ends: "next_roll", source: "dm", reason: "High ground on the cart", effects: DM_RULING }] as never }),
    });
    expect(w.text()).toContain("Advantage on the next d20 roll (High ground on the cart)");
    await pick(w, "Remove").trigger("click");
    expect(m.end).toHaveBeenCalledWith({ memberId: "pm1", effectId: "r1" });
  });

  // Bug caught (#1437): a rehearsal writing a ruling onto the real character's sheet.
  it("is not offered in a test run", () => {
    const w = mount(DmRulingControl, { props: { member: member() }, global: { provide: underTestRun() } });
    expect(w.find("button").exists()).toBe(false);
  });

  // Bug caught: a refused grant closing the panel as if it worked.
  it("keeps the panel open and tells a refused grant", async () => {
    m.grant.mockRejectedValue(new Error("Not authorized"));
    const w = await open({ member: member() });
    await pick(w, "Grant").trigger("click");
    await flushPromises();
    expect(m.error).toHaveBeenCalledWith("Error: Not authorized");
    expect(w.find("[role='dialog']").exists()).toBe(true);
  });
});
