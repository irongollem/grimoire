import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import RestButtons from "./RestButtons.vue";
import type { PartyMember } from "@/types/party.types";

const calls = vi.hoisted(() => ({ log: [] as unknown[], restFails: false, errors: [] as unknown[] }));

vi.mock("@/composables/party/useParty", () => ({
  useUpdatePartyMember: () => ({ mutateAsync: async (arg: unknown) => { calls.log.push({ update: arg }); } }),
  useTakeSpellcastingRest: () => ({
    mutateAsync: async (arg: unknown) => {
      if (calls.restFails) throw new Error("Not that many hit dice left");
      calls.log.push({ rest: arg });
    },
  }),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ error: (m: unknown) => calls.errors.push(m), fromError: (e: Error) => e.message }),
}));

// The dialog is not under test: it confirms a short rest that rolled one die of class row c1 and healed 5.
const Dialog = defineComponent({
  emits: ["confirm", "close"],
  setup(_p, { emit }) {
    return () => h("button", { class: "confirm", onClick: () => emit("confirm", { current_hp: 15 }, { c1: 1 }) }, "confirm");
  },
});

function mountButtons() {
  return mount(RestButtons, {
    props: { member: { id: "pm1" } as unknown as PartyMember },
    global: { stubs: { RestDialog: Dialog } },
  });
}

beforeEach(() => { calls.log = []; calls.errors = []; calls.restFails = false; });

describe("RestButtons confirming a rest", () => {
  async function shortRest(w: ReturnType<typeof mountButtons>) {
    await w.find('button[aria-label="Rest"]').trigger("click");
    await w.find(".confirm").trigger("click");
    await new Promise((r) => setTimeout(r));
  }

  // Bug caught: the member was healed first, so a rest the server refused (a die not there) still healed.
  it("takes the rest first, with the dice rolled, then writes the healing", async () => {
    await shortRest(mountButtons());
    expect(calls.log).toEqual([
      { rest: { partyMemberId: "pm1", rest: "short", hitDice: { c1: 1 } } },
      { update: { id: "pm1", update: { current_hp: 15 } } },
    ]);
  });

  it("writes no healing, and says so, when the rest is refused", async () => {
    calls.restFails = true;
    await shortRest(mountButtons());
    expect(calls.log).toEqual([]);
    expect(calls.errors).toEqual(["Not that many hit dice left"]);
  });
});
