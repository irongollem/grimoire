// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import SessionsView from "./SessionsView.vue";
import SessionRunningCard from "@/components/sessions/SessionRunningCard.vue";
import { NO_PLAN } from "@/test/sessionPlan";
import type { CampaignSession } from "@/types/session.types";

const state = vi.hoisted(() => ({ held: [] as unknown[], all: [] as unknown[], push: vi.fn() }));

vi.mock("vue-router", async (orig) => ({ ...(await orig<typeof import("vue-router")>()), useRouter: () => ({ push: state.push }) }));

vi.mock("@/composables/sessions/useCampaignSessions", async () => {
  const { ref: r } = await import("vue");
  const mut = () => ({ mutateAsync: vi.fn(), isPending: r(false) });
  return {
    useCampaignSessions: () => ({ data: r(state.held), isLoading: r(false), error: r(null) }),
    useAllCampaignSessions: () => ({ data: r(state.all), isLoading: r(false), error: r(null) }),
    useCreatePastSession: mut,
    useDeleteCampaignSession: mut,
    useMergeCampaignSessions: mut,
    useUpdateCampaignSession: mut,
  };
});
vi.mock("@/composables/sessions/useSessionActions", async () => {
  const { ref: r } = await import("vue");
  return { useSessionActions: () => ({ pending: r(false), endSession: vi.fn() }) };
});
vi.mock("@/composables/sessions/useSessionFacts", async () => {
  const { ref: r } = await import("vue");
  return { useSessionFacts: () => r(new Map()), useUnsortedCount: () => ({ data: r(0) }) };
});
vi.mock("@/composables/notes/useNotes", async () => {
  const { ref: r } = await import("vue");
  return { useNotes: () => ({ data: r([]) }) };
});
vi.mock("@/composables/useListLayout", async () => {
  const { ref: r } = await import("vue");
  return { useListLayout: () => r("rows") };
});
vi.mock("@/composables/useGridColumns", async () => {
  const { ref: r } = await import("vue");
  return { useBreakpointColumns: () => r(1) };
});
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));

function held(over: Partial<CampaignSession>): CampaignSession {
  return {
    id: "s",
    campaign_id: "c1",
    user_id: "u1",
    number: 1,
    title: null,
    played_on: null,
    started_at: "2026-11-01T19:00:00Z",
    ended_at: "2026-11-01T22:00:00Z",
    created_at: "2026-11-01T19:00:00Z",
    updated_at: "2026-11-01T22:00:00Z",
    ...NO_PLAN,
    ...over,
  };
}

function mountView() {
  return mount(SessionsView, {
    global: {
      stubs: {
        RouterLink: true,
        PageHeader: { template: '<div><slot name="actions" /><slot /></div>' },
        SessionsUpcoming: { template: '<section data-testid="upcoming">upcoming</section>' },
        SessionScheduleDialog: true,
        PastSessionDialog: true,
        ListLayoutToggle: true,
        ListSkeleton: true,
        EntityCollection: {
          props: ["items"],
          template: '<ul data-testid="played"><li v-for="i in items" :key="i.id" data-row>{{ i.id }}<slot name="row" :item="i" /></li></ul>',
        },
        SessionLogRow: { name: "SessionLogRow", emits: ["write", "draft"], template: "<i />" },
      },
    },
  });
}

beforeEach(() => {
  state.held = [];
  state.all = [];
  state.push.mockReset();
});

describe("SessionsView timeline", () => {
  // Fails at any width where the running session still sits in the Played list as well as in Now.
  it("shows the running session in Now and not in Played", () => {
    const running = held({ id: "running", number: 3, ended_at: null });
    state.held = [running, held({ id: "done", number: 2 })];
    const w = mountView();
    expect(w.findAllComponents(SessionRunningCard)).toHaveLength(1);
    expect(w.findAll("[data-row]").map((r) => r.text())).toEqual(["done"]);
    expect(w.text()).toContain("Now");
  });

  it("has no Now band when nothing is running", () => {
    state.held = [held({ id: "done" })];
    const w = mountView();
    expect(w.findComponent(SessionRunningCard).exists()).toBe(false);
    expect(w.findAll("h2").map((h) => h.text())).toEqual(["Played"]);
  });

  // The log hook hands the view held rows only; a planned session reaches the page through Upcoming alone.
  it("lists planned sessions in Upcoming only, never in Played", () => {
    state.held = [held({ id: "done" })];
    state.all = [
      held({ id: "done" }),
      held({ id: "planned", started_at: null, ended_at: null, played_on: null, scheduled_on: "2026-12-20", schedule_status: "confirmed" }),
    ];
    const w = mountView();
    expect(w.find('[data-testid="upcoming"]').exists()).toBe(true);
    expect(w.findAll("[data-row]").map((r) => r.text())).not.toContain("planned");
  });

  it("says what is missing when only the running session exists", () => {
    state.held = [held({ id: "running", ended_at: null })];
    expect(mountView().text()).toContain("Nothing before this one yet.");
  });

  it("offers Schedule a session, the Rhythm page and adding a past session in the header", () => {
    const w = mountView();
    const buttons = w.findAllComponents({ name: "AppButton" });
    expect(buttons.some((b) => b.props("label") === "Schedule a session")).toBe(true);
    expect(buttons.some((b) => b.props("to") === "/sessions/rhythm")).toBe(true);
    expect(buttons.some((b) => b.props("label") === "Add a past session")).toBe(true);
  });
});

describe("writing a session's notes", () => {
  // Bug (#1437): "Write notes" opened the AI card (or a second new note beside an existing recap); only "Draft with the
  // Chronicler" may ask for the card, and a session with a recap opens that note.
  it("Write opens the session's note without the Chronicler, Draft asks for it", () => {
    state.held = [held({ id: "s1", recap_note_id: null })];
    const row = mountView().findComponent({ name: "SessionLogRow" });
    row.vm.$emit("write");
    row.vm.$emit("draft");
    expect(state.push).toHaveBeenNthCalledWith(1, { path: "/notes/new", query: { session: "s1", recap: "1" } });
    expect(state.push).toHaveBeenNthCalledWith(2, { path: "/notes/new", query: { session: "s1", recap: "1", chronicler: "1" } });
  });

  it("Write opens the existing recap note to edit, not a second new note", () => {
    state.held = [held({ id: "s1", recap_note_id: "n9" })];
    mountView().findComponent({ name: "SessionLogRow" }).vm.$emit("write");
    expect(state.push).toHaveBeenCalledWith({ path: "/notes/n9", query: { edit: "true" } });
  });
});
