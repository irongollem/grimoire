import { shallowMount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import PlayerInventoryGrid from "./PlayerInventoryGrid.vue";
import ContainerSection from "@/components/inventory/ContainerSection.vue";
import type { PartyMember } from "@/types/party.types";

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
