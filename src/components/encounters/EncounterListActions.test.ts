import { flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import EncounterListActions from "./EncounterListActions.vue";
import { FightRequestError } from "@/lib/encounters/fightWire";

const h = vi.hoisted(() => ({
  answer: true,
  asked: [] as string[],
  sent: [] as Array<{ id: string; command: unknown }>,
  order: [] as string[],
  sendFails: false,
  sendError: null as Error | null,
  toasts: [] as string[],
  sessionId: "sess-1" as string | null,
}));

vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({
    confirm: async (message: string) => {
      h.asked.push(message);
      h.order.push("confirm");
      return h.answer;
    },
  }),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: (m: string) => h.toasts.push(m) }) }));
vi.mock("@/lib/encounters/fightWire", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/encounters/fightWire")>()),
  sendAlone: async (id: string, command: unknown) => {
    h.order.push("send");
    h.sent.push({ id, command });
    if (h.sendError) throw h.sendError;
    if (h.sendFails) throw new Error("refused");
    return {};
  },
}));
vi.mock("@/composables/campaign/useCampaignSession", () => ({
  useCampaignSession: () => ({ session: ref(h.sessionId === null ? null : { id: h.sessionId }) }),
}));
vi.mock("@/components/encounters/StartFightButton.vue", () => ({ default: { template: "<button>Start fight</button>" } }));

beforeEach(() => {
  h.answer = true;
  h.asked.length = 0;
  h.sent.length = 0;
  h.order.length = 0;
  h.sendFails = false;
  h.sendError = null;
  h.toasts.length = 0;
  h.sessionId = "sess-1";
});

async function actions(props: Partial<InstanceType<typeof EncounterListActions>["$props"]> = {}) {
  const stub = { template: "<div />" };
  const router = createRouter({ history: createMemoryHistory(), routes: ["/", "/encounters/:id/run", "/encounters/:id"].map((path) => ({ path, component: stub })) });
  await router.push("/");
  const wrapper = mount(EncounterListActions, {
    props: { encounterId: "enc-b", encounterName: "Old fight", round: 2, live: false, testRun: false, otherLiveName: null, finished: false, ...props },
    global: { plugins: [router] },
  });
  const find = (label: string) => wrapper.findAll("a, button").find((el) => el.text() === label);
  return { router, find };
}

describe("EncounterListActions", () => {
  // Bug caught: the live fight offered Resume, like every paused one.
  it("fails if the live fight does not say Open", async () => {
    const { find } = await actions({ live: true });
    expect(find("Resume")).toBeUndefined();
    expect(find("Open")!.attributes("href")).toBe("/encounters/enc-b/run");
  });

  // Bug caught: declining the question still moved the live flag or opened the runner.
  it("fails if a declined confirm sends anything or navigates", async () => {
    h.answer = false;
    const { find, router } = await actions({ otherLiveName: "Ambush at the ford" });
    await find("Resume")!.trigger("click");
    await flushPromises();
    expect(h.asked).toEqual(["Pause Ambush at the ford and resume this one?"]);
    expect(h.sent).toEqual([]);
    expect(router.currentRoute.value.fullPath).toBe("/");
  });

  // Bug caught: routing into the runner before the live flag moved, or never moving it.
  it("fails if a confirmed resume does not make the fight live before it opens", async () => {
    const { find, router } = await actions({ otherLiveName: "Ambush at the ford" });
    await find("Resume")!.trigger("click");
    await flushPromises();
    expect(h.order).toEqual(["confirm", "send"]);
    expect(h.sent).toEqual([{ id: "enc-b", command: { type: "make_live", sessionId: "sess-1" } }]);
    expect(router.currentRoute.value.fullPath).toBe("/encounters/enc-b/run");
  });

  // Bug caught: asking "pause what?" when no fight is live.
  it("fails if resuming with no other live fight asks", async () => {
    const { find, router } = await actions();
    await find("Resume")!.trigger("click");
    await flushPromises();
    expect(h.asked).toEqual([]);
    expect(router.currentRoute.value.fullPath).toBe("/encounters/enc-b/run");
  });

  // Bug caught: a refused make_live still opening a runner that shows a fight nobody sees.
  it("fails if a refused make_live still opens the runner", async () => {
    h.sendFails = true;
    const { find, router } = await actions({ otherLiveName: "Ford" });
    await find("Resume")!.trigger("click");
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe("/");
  });

  // Bug caught: telling the DM "Pause X and resume this one?" when no session is open, so make_live never runs, X stays live and
  // the DM was told otherwise. With no session nothing can be shared, so the fight just opens and nothing is asked.
  it("fails if resuming with no open session asks to pause another fight or sends make_live", async () => {
    h.sessionId = null;
    const { find, router } = await actions({ otherLiveName: "Ambush at the ford" });
    await find("Resume")!.trigger("click");
    await flushPromises();
    expect(h.asked).toEqual([]);
    expect(h.sent).toEqual([]);
    expect(router.currentRoute.value.fullPath).toBe("/encounters/enc-b/run");
  });

  // Bug caught: two fights going live at once reaching the DM as a generic failure, and the runner opening anyway.
  it("fails if the server's 'another fight just went live' is not toasted in its own words and the runner still opens", async () => {
    h.sendError = new FightRequestError("Another fight just went live. Reload and try again.", 409);
    const { find, router } = await actions({ otherLiveName: "Ford" });
    await find("Resume")!.trigger("click");
    await flushPromises();
    expect(h.toasts).toEqual(["Another fight just went live. Reload and try again."]);
    expect(router.currentRoute.value.fullPath).toBe("/");
  });

  // Bug caught: a rehearsal pausing the real fight or being sent to a server that refuses it.
  it("fails if a test run asks or sends", async () => {
    const { find, router } = await actions({ testRun: true, otherLiveName: "Ford" });
    await find("Resume")!.trigger("click");
    await flushPromises();
    expect(h.asked).toEqual([]);
    expect(h.sent).toEqual([]);
    expect(router.currentRoute.value.fullPath).toBe("/encounters/enc-b/run");
  });

  it("fails if a fight not begun cannot be started, or a finished one can be resumed", async () => {
    expect((await actions({ round: null })).find("Start fight")).toBeDefined();
    const done = await actions({ finished: true, live: true });
    expect(done.find("Open")).toBeUndefined();
    expect(done.find("Resume")).toBeUndefined();
    expect(done.find("Edit")).toBeDefined();
  });
});
