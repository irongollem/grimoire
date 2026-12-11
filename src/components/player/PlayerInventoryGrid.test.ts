import { mount, shallowMount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import PlayerInventoryGrid from "./PlayerInventoryGrid.vue";
import ContainerSection from "@/components/inventory/ContainerSection.vue";
import type { PartyMember } from "@/types/party.types";
import type { PartyInventoryItem } from "@/types/inventory.types";

const member = (id: string, name: string) => ({ id, name }) as unknown as PartyMember;

function mountGrid(partyMembers: PartyMember[], giveRecipients: PartyMember[]) {
  return shallowMount(PlayerInventoryGrid, {
    props: {
      backpackItems: [], backpackWeight: 0, beltItems: [], beltWeight: 0, customContainers: [], storedItems: [],
      partyStash: [], showStash: false, partyMembers, giveRecipients, allContainers: [], allItems: [], catalogue: [],
      resolvedMemberId: "m1", showContainerPicker: false, containerPickerSearch: "", containerCandidates: [],
      itemsInContainer: () => [], containerWeight: () => 0, weightPerUnit: () => 0,
    },
  });
}

describe("PlayerInventoryGrid give targets", () => {
  // #1289: the whole party was offered, so a fallen character could be handed an item.
  it("offers the give recipients it is handed, not the whole party, and never the carrier", () => {
    const vex = member("m1", "Vex");
    const irvine = member("m2", "Irvine");
    const fallen = member("m3", "Old Marn");
    const grid = mountGrid([vex, irvine, fallen], [vex, irvine]);
    expect(grid.findComponent(ContainerSection).props("giveTargets")).toEqual([{ id: "m2", name: "Irvine" }]);
  });
});

function row(id: string, over: Partial<PartyInventoryItem> = {}): PartyInventoryItem {
  return {
    id,
    campaign_id: "c",
    user_id: "u",
    item_id: null,
    library_item_id: null,
    name: id,
    quantity: 1,
    carried_by: "ilse",
    location: "backpack",
    slot: null,
    is_container: false,
    container_id: null,
    is_attuned: false,
    is_equipped: false,
    notes: null,
    current_charges: null,
    updated_at: "",
    is_identified: true,
    quality: "standard",
    sort_order: 0,
    curse_revealed: false,
    ...over,
  } as PartyInventoryItem;
}

const base = {
  backpackItems: [row("Rope")],
  backpackWeight: 10,
  beltItems: [] as PartyInventoryItem[],
  beltWeight: 0,
  customContainers: [] as PartyInventoryItem[],
  storedItems: [] as PartyInventoryItem[],
  partyStash: [] as PartyInventoryItem[],
  showStash: true,
  partyMembers: [],
  giveRecipients: [],
  allContainers: [],
  allItems: [],
  catalogue: [],
  resolvedMemberId: "ilse",
  showContainerPicker: false,
  containerPickerSearch: "",
  containerCandidates: [],
  itemsInContainer: () => [],
  containerWeight: () => 0,
  weightPerUnit: () => 0,
};

// ContainerSection is stubbed with its label, so the test reads which sections the grid chose to draw.
const stubs = { ContainerSection: { props: ["label"], template: "<section>{{ label }}</section>" } };

describe("PlayerInventoryGrid while searching", () => {
  // Bug caught: a search that finds nothing on the belt or in the stash still draws them, reading as "the belt is empty".
  it("hides a section with no match while searching, and keeps every section when not", () => {
    const searching = mount(PlayerInventoryGrid, { props: { ...base, searching: true }, global: { stubs } });
    expect(searching.text()).toContain("Backpack");
    expect(searching.text()).not.toContain("Belt");
    expect(searching.text()).not.toContain("Stored Elsewhere");
    expect(searching.text()).not.toContain("Party Stash");

    const idle = mount(PlayerInventoryGrid, { props: base, global: { stubs } });
    for (const section of ["Backpack", "Belt", "Stored Elsewhere", "Party Stash"]) expect(idle.text()).toContain(section);
  });
});
