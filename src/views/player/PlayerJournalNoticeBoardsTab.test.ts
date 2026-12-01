import { mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import PlayerJournalNoticeBoardsTab from "./PlayerJournalNoticeBoardsTab.vue";
import { computed } from "vue";
import { board } from "@/components/player/noticeBoard/fixtures";

// Which board the campaign presents is the campaign row's (#1299); the first board is the one on the table.
vi.mock("@/composables/campaign/usePresentation", () => ({
  useIsPresented: (_kind: string, id: () => string) => computed(() => id() === "board-1"),
}));

function mountTab(props: { isLoading?: boolean; boards: ReturnType<typeof board>[]; isNew?: (id: string) => boolean }) {
  return mount(PlayerJournalNoticeBoardsTab, {
    props: { isLoading: props.isLoading ?? false, boards: props.boards, isNew: props.isNew ?? (() => false) },
    global: {
      stubs: {
        RouterLink: RouterLinkStub,
        NoticeBoardSurface: { template: "<div><slot /></div>" },
        NoticeBoardPin: true,
        EntityNewDot: { props: ["isNew"], template: '<i v-if="isNew" data-testid="new-dot" />' },
      },
    },
  });
}

describe("PlayerJournalNoticeBoardsTab", () => {
  it("lists each board by name, linked to its page, flagging Presenting now and new", () => {
    const w = mountTab({
      boards: [board(), board({ id: "board-2", name: "Chapel door" })],
      isNew: (id) => id === "board-2",
    });
    expect(w.text()).toContain("The Notice Board at The Pulled Sugar Inn");
    expect(w.text()).toContain("Chapel door");
    expect(w.findAll('[data-board-state="presenting"]')).toHaveLength(1);
    expect(w.findAll('[data-testid="new-dot"]')).toHaveLength(1);
    expect(w.findAllComponents(RouterLinkStub)[0].props("to")).toEqual({ name: "play-notice-board", params: { id: "board-1" } });
  });

  it("says what to expect when there are none", () => {
    expect(mountTab({ boards: [] }).text()).toContain("No notice boards yet. When your DM puts one up, it will appear here.");
  });
});
