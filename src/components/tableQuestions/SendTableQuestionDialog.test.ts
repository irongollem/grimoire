import { mount, flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { RollTable } from "@/types/rollTable.types";

const { send, loading } = vi.hoisted(() => ({ send: vi.fn(), loading: { value: false } }));
const isLoading = ref(false);
const isError = ref(false);

vi.mock("@/composables/dungeon-features/useTableResolver", () => ({
  useTableResolver: () => ({
    resolve: (id: string) => (id === "sub" && !loading.value ? { id: "sub", name: "DM list", dice: null, entries: [{ min: 1, max: 1, label: "a wolf" }] } : null),
    isLoading,
    isError,
  }),
}));
vi.mock("@/composables/tableQuestions/useEntryPictures", () => ({ useEntryPictures: () => ref(new Map()) }));
vi.mock("@/composables/tableQuestions/useTableQuestions", () => ({
  useSendTableQuestion: () => ({ mutateAsync: send, isPending: ref(false) }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), fromError: vi.fn() }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "camp" }) }));

import SendTableQuestionDialog from "./SendTableQuestionDialog.vue";

const entry = (id: string, label: string, over: object = {}) => ({ id, min: 1, max: 1, label, ...over });
const table = (entries: ReturnType<typeof entry>[]) => ({ id: "t", name: "Road", dice: null, entries }) as unknown as RollTable;

function open(t: RollTable) {
  return mount(SendTableQuestionDialog, {
    props: { table: t, open: true },
    global: {
      stubs: {
        AppModal: { template: "<div><slot /></div>" },
        ModalHeader: true,
        FocalImage: true,
      },
    },
  });
}
const sendButton = (w: ReturnType<typeof open>) => w.findAll("button").find((b) => b.text().includes("Send to the table"))!;

describe("SendTableQuestionDialog (#1449)", () => {
  beforeEach(() => {
    send.mockReset().mockResolvedValue({});
    isLoading.value = false;
    isError.value = false;
    loading.value = false;
  });

  // Bug caught: the preview showing one thing and the send carrying a token or the raw die of the table.
  it("sends the labels it previews, on the weighted die", async () => {
    const w = open(table([entry("a", "You meet {{table:sub}}", { weight: 2 }), entry("b", "Quiet")]));
    expect(w.text()).toContain("You meet a wolf");
    await w.findAll("button").find((b) => b.text() === "Each rolls")!.trigger("click");
    await sendButton(w).trigger("click");
    await flushPromises();
    const sent = send.mock.calls[0][0];
    expect(sent.dice).toBe("1d3");
    expect(sent.options.map((o: { label: string }) => o.label)).toEqual(["You meet a wolf", "Quiet"]);
  });

  // Bug caught: entries missing from the question with no word why, or a table of only those called nameless.
  it("says that roll-twice entries are left out", () => {
    expect(open(table([entry("a", "Quiet")])).text()).not.toContain("left out");
    const w = open(table([entry("a", "Again", { roll_twice: true })]));
    expect(w.text()).toContain('"Roll twice" entries are left out');
    expect(w.text()).not.toContain("no entries with a name");
  });

  // Bug caught: a question sent before the named tables arrived, so their results are silently missing.
  it("waits for the named tables before it can send", async () => {
    isLoading.value = true;
    loading.value = true;
    const w = open(table([entry("a", "You meet {{table:sub}}")]));
    expect(sendButton(w).attributes("disabled")).toBeDefined();
  });

  // Bug caught: a question sent after the named tables failed to load, silently missing what they roll.
  it("refuses to send, and says why, when the named tables did not load", () => {
    isError.value = true;
    loading.value = true;
    const w = open(table([entry("a", "You meet {{table:sub}}")]));
    expect(sendButton(w).attributes("disabled")).toBeDefined();
    expect(w.text()).toContain("could not be loaded");
  });

  // Bug caught: a table of only "roll twice" entries sent with no die and nothing to answer.
  it("can't send when nothing is left to ask", () => {
    const w = open(table([entry("a", "Roll twice", { roll_twice: true })]));
    expect(sendButton(w).attributes("disabled")).toBeDefined();
  });
});
