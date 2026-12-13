import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PartyXpAward from "./PartyXpAward.vue";
import type { PartyMember } from "@/types/party.types";

const update = vi.hoisted(() => vi.fn());
vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: update }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), fromError: String }) }));

const party = ["Ash", "Bo", "Cy", "Di"].map((id) => ({ id, name: id, experience_points: 10 }) as PartyMember);

async function award(how: "Each" | "Split") {
  const w = mount(PartyXpAward, {
    props: { open: true, party, preset: ["Ash", "Bo", "Cy"] },
    global: { stubs: { AppModal: { template: "<div><slot /></div>" }, ModalHeader: true } },
  });
  await w.find('input[type="number"]').setValue("100");
  await w.findAll("button").find((b) => b.text() === how)?.trigger("click");
  await w.findAll("button").find((b) => b.text() === "Award")?.trigger("click");
  await flushPromises();
  return update.mock.calls.map(([a]) => a as unknown);
}

const each = (xp: number) => ["Ash", "Bo", "Cy"].map((id) => ({ id, update: { experience_points: 10 + xp } }));

beforeEach(() => update.mockReset());

describe("PartyXpAward", () => {
  // Bug caught: the whole award given to every hero when it was meant to be shared, or an unticked hero paid.
  it("splits the total among the ticked heroes, dropping the fraction", async () => {
    expect(await award("Split")).toEqual(each(33));
  });

  // Bug caught: "Each" dividing the number the DM typed.
  it("gives every ticked hero the full number", async () => {
    expect(await award("Each")).toEqual(each(100));
  });
});
