// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import NpcStatBlockSections from "./NpcStatBlockSections.vue";

vi.mock("@/components/common/statblock/StatBlockPanel.vue", () => ({
  __esModule: true,
  default: { name: "StatBlockPanel", props: ["sb", "name"], template: '<p data-testid="roller">{{ name }}</p>' },
}));
vi.mock("@/components/common/statblock/StatBlockTacticsSummary.vue", () => ({ __esModule: true, default: { template: "<i />" } }));

const npc = { name: "Johnny Reed", disguise_name: "Old Tam", disguise_portrait_url: null, is_revealed: false, stat_block: {} };
const rollsAs = async (over: object) => {
  const sheet = mount(NpcStatBlockSections, { props: { npc: { ...npc, ...over } as never }, global: { stubs: { TraitList: true, SpellcastingList: true } } });
  await flushPromises();
  return sheet.get('[data-testid="roller"]').text();
};

describe("NpcStatBlockSections", () => {
  // Bug caught: a save rolled from a disguised NPC's sheet names them in the players' chat.
  it("rolls under the cover name while the disguise holds, and the true one after", async () => {
    expect(await rollsAs({})).toBe("Old Tam");
    expect(await rollsAs({ is_revealed: true })).toBe("Johnny Reed");
  });
});
