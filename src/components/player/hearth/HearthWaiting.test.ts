import { flushPromises, mount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HearthWaiting from "./HearthWaiting.vue";
import type { WaitingRow } from "@/composables/player/useHearthWaiting";

const state = vi.hoisted(() => ({
  rest: null as "short" | "long" | null,
  rows: [] as unknown[],
  openChatAt: vi.fn(),
  report: vi.fn(),
  options: null as { memberId?: () => string | null } | null,
  loot: {
    claimItem: vi.fn(),
    grabItem: vi.fn(),
    chooseRoll: vi.fn(),
    claimCurrency: vi.fn(),
    ackSplit: vi.fn(),
    watchRollClock: vi.fn(),
  },
  messages: null as unknown,
  lootFailed: false,
  retryLoot: vi.fn(),
}));

vi.mock("@/composables/player/useHearthWaiting", () => ({
  useHearthWaiting: () => ({
    rows: computed(() => state.rows),
    rest: computed(() => state.rest),
    count: computed(() => state.rows.length + (state.rest ? 1 : 0)),
    messages: state.messages,
    lootFailed: computed(() => state.lootFailed),
    retryLoot: state.retryLoot,
  }),
}));
vi.mock("@/composables/campaign/useLootClaims", () => ({
  useLootClaims: (options: { memberId?: () => string | null }) => {
    state.options = options;
    return state.loot;
  },
}));
vi.mock("@/composables/player/usePlayerNavPrefs", () => ({ useSeatMember: () => ({ memberId: ref("pm1") }) }));
vi.mock("@/composables/campaign/chatSendErrors", () => ({ useChatSendFailure: () => ({ reportChatFailure: state.report }) }));
vi.mock("@/stores/ui/app", () => ({ useAppUiStore: () => ({ openChatAt: state.openChatAt }) }));
// The card's own drawing is HearthWaitingCard.test.ts's.
vi.mock("./HearthWaitingCard.vue", () => ({
  default: {
    props: ["row", "busy", "memberId"],
    emits: ["take", "claim-coins", "ack", "choose", "open-chat"],
    template: `<li :data-busy="busy">
      <button data-a="take" @click="$emit('take')" />
      <button data-a="coins" @click="$emit('claim-coins')" />
      <button data-a="ack" @click="$emit('ack')" />
      <button data-a="need" @click="$emit('choose', 'need')" />
      <button data-a="open" @click="$emit('open-chat')" />
    </li>`,
  },
}));

const message = (metadata: Record<string, unknown>) => ({ id: "m1", metadata });
const waiting = (metadata: Record<string, unknown> = {}): WaitingRow =>
  ({ key: "msg-m1", messageId: "m1", drop: { kind: "item", message: message(metadata) } }) as unknown as WaitingRow;

const render = () => mount(HearthWaiting, { slots: { cards: '<div data-testid="card">Rest</div>' } });
const press = (w: ReturnType<typeof render>, action: string) => w.find(`[data-a="${action}"]`).trigger("click");

beforeEach(() => {
  state.rest = null;
  state.rows = [];
  state.messages = ref([]);
  state.lootFailed = false;
  vi.clearAllMocks();
});

describe("HearthWaiting", () => {
  // Bug caught: the empty notice taking a phone's first screen from the attacks, or the section hidden with something in it.
  it("says nothing is waiting when nothing is, and only a wider screen shows that", () => {
    const empty = render();
    expect(empty.text()).toContain("Nothing waiting for you.");
    expect(empty.find("section").classes()).toContain("max-md:hidden");
    state.rest = "short";
    expect(render().find("section").classes()).not.toContain("max-md:hidden");
  });

  // Bug caught: a failed loot read telling the player nothing is waiting, on a phone by hiding the section.
  it("says the loot could not be read, and offers to try again", async () => {
    state.lootFailed = true;
    const wrapper = render();
    expect(wrapper.text()).toContain("Couldn't read the loot on the table.");
    expect(wrapper.text()).not.toContain("Nothing waiting for you.");
    expect(wrapper.find("section").classes()).not.toContain("max-md:hidden");
    await wrapper.findAll("button").find((b) => b.text() === "Try again")?.trigger("click");
    expect(state.retryLoot).toHaveBeenCalledOnce();
  });

  // Bug caught: "Nothing waiting" printed under a rest card, or the card's slot dropped.
  it("shows the card and its count, not the empty line, when a rest is called", () => {
    state.rest = "long";
    const wrapper = render();
    expect(wrapper.find('[data-testid="card"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Nothing waiting for you.");
    expect(wrapper.find("header").text()).toContain("1");
  });

  // Bug caught: the loot going to the linked character while a DM plays another, or a Need/Greed roll never resolving.
  it("claims for the seated character and watches the roll clock", () => {
    render();
    expect(state.options?.memberId?.()).toBe("pm1");
    expect(state.loot.watchRollClock).toHaveBeenCalledWith(state.messages);
  });

  // Bug caught: the Hearth's claim differing from the chat card's: a whole stack taken for "one", or the wrong claim.
  it.each([
    ["a stack", { quantity: 3, claims: [] }, "grabItem", [1, false]],
    ["a single item", { quantity: 1, claims: [] }, "grabItem", [-1, false]],
    ["a drop with no list of takers", { quantity: 1 }, "claimItem", [false]],
  ] as const)("takes %s as the chat card does", async (_, metadata, claim, args) => {
    state.rows = [waiting(metadata)];
    await press(render(), "take");
    expect(state.loot[claim]).toHaveBeenCalledWith(message(metadata), ...args);
  });

  // Bug caught: a second tap on the roll panel, which has no disabled state, entering twice while the first is in flight.
  it("ignores a second claim on a card while the first is in flight", async () => {
    let finish = () => {};
    state.loot.chooseRoll.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    state.rows = [waiting()];
    const wrapper = render();
    await press(wrapper, "need");
    await press(wrapper, "need");
    expect(state.loot.chooseRoll).toHaveBeenCalledTimes(1);
    expect(wrapper.find("li").attributes("data-busy")).toBe("true");
    finish();
    await flushPromises();
    expect(wrapper.find("li").attributes("data-busy")).toBe("false");
  });

  // Bug caught: a failed "Got it" swallowed, or the card stuck busy after it.
  it("reports a failed acknowledgement and lets it be tried again", async () => {
    const failure = new Error("offline");
    state.loot.ackSplit.mockRejectedValueOnce(failure);
    state.rows = [waiting()];
    const wrapper = render();
    await press(wrapper, "ack");
    await flushPromises();
    expect(state.report).toHaveBeenCalledWith(failure, expect.any(String));
    await press(wrapper, "ack");
    expect(state.loot.ackSplit).toHaveBeenCalledTimes(2);
  });

  // Bug caught: the coins claim or the link to the chat wired to the wrong message.
  it("adds coins to the purse and opens the chat at the card's message", async () => {
    state.rows = [waiting()];
    const wrapper = render();
    await press(wrapper, "coins");
    await press(wrapper, "open");
    expect(state.loot.claimCurrency).toHaveBeenCalledWith(message({}));
    expect(state.openChatAt).toHaveBeenCalledWith("m1");
  });
});
