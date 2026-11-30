import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import type { AudienceValue } from "@/types/audience.types";
import type { NpcListRow } from "@/types/npc.types";

const mocks = vi.hoisted(() => ({ audience: { value: null as unknown as AudienceValue } }));

vi.mock("@/composables/party/useParty", () => ({
  useParty: () => ({ data: ref([{ id: "pc-1", name: "Aela" }, { id: "pc-2", name: "Brom" }, { id: "pc-3", name: "Cass" }]) }),
}));
vi.mock("@/composables/party/useMemberClassLabels", () => ({ useMemberClassLabels: () => ({ labelOf: () => "" }) }));
vi.mock("@/composables/connections/useConnections", () => ({ useConnections: () => ({ data: ref([]) }) }));
vi.mock("@/composables/npcs/useNpcReveals", () => ({ useNpcReveals: () => ({ data: ref(new Map()) }) }));
vi.mock("@/composables/npcs/useNpcReveal", () => ({
  useNpcReveal: () => ({
    audience: ref(mocks.audience.value),
    fields: ref([]),
    isRevealed: ref(false),
    hasDisguise: ref(false),
    adapter: { isMemberVisible: () => true, toggleMember: vi.fn() },
    setFields: vi.fn(),
    setRevealed: vi.fn(),
  }),
}));

import NpcPartyTab from "./NpcPartyTab.vue";

function shownTo(audience: AudienceValue): string {
  mocks.audience.value = audience;
  const w = mount(NpcPartyTab, {
    props: { npc: { id: "npc-1" } as NpcListRow },
    global: { stubs: { NpcPartyRow: true, NpcDisguisePanel: true, RevealedFieldsPanel: true } },
  });
  return w.get("[data-testid='npc-party-tab'] span").text();
}

describe("NpcPartyTab header", () => {
  // Bug caught: the header counted ticked characters from the stored list, so a party row (empty audience_members) read "0 of 3".
  it("says Whole party for a party row whose member list is empty", () => {
    expect(shownTo({ audience: "party", audience_members: [] })).toBe("Shown to: Whole party");
  });

  it("names the members of a members row and says No one for nobody", () => {
    expect(shownTo({ audience: "members", audience_members: ["pc-1"] })).toBe("Shown to: Aela");
    expect(shownTo({ audience: "nobody", audience_members: [] })).toBe("Shown to: No one");
  });
});
