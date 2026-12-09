import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePendingHandoutReveals, type ShareableHandout } from "../public/composables/useHandoutShare";

const mocks = vi.hoisted(() => ({ preview: vi.fn(), options: { value: null as null | { queryFn: () => unknown; enabled: () => boolean } } }));
vi.mock("@tanstack/vue-query", () => ({
  useQuery: (options: { queryFn: () => unknown; enabled: () => boolean }) => {
    mocks.options.value = options;
    return { data: ref(null) };
  },
}));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([{ id: "p1" }, { id: "p2" }]) }) }));
vi.mock("@/scriptorium/public/composables/useScriptorium", () => ({
  previewHandoutShare: (...args: unknown[]) => mocks.preview(...args),
  useShareHandout: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
}));

const handout = (audience: ShareableHandout["audience"], members: string[]): ShareableHandout => ({
  id: "d1",
  title: "T",
  campaign_id: "c1",
  audience,
  audience_members: members,
  updated_at: "x",
  theme: "letter",
});

describe("usePendingHandoutReveals", () => {
  beforeEach(() => {
    mocks.preview.mockReset();
    mocks.options.value = null;
  });

  // Bug caught: reading the old list, a handout given to the party had no recipients, so the dry run never asked what
  // the links still hide from the party.
  it("dry-runs against every character when the handout is given to the party", () => {
    usePendingHandoutReveals(ref(handout("party", [])));
    expect(mocks.options.value?.enabled()).toBe(true);
    mocks.options.value?.queryFn();
    expect(mocks.preview).toHaveBeenCalledWith("d1", ["p1", "p2"]);
  });

  it("dry-runs against the named members, and not at all for a handout nobody holds", () => {
    usePendingHandoutReveals(ref(handout("members", ["p2"])));
    mocks.options.value?.queryFn();
    expect(mocks.preview).toHaveBeenCalledWith("d1", ["p2"]);
    usePendingHandoutReveals(ref(handout("nobody", [])));
    expect(mocks.options.value?.enabled()).toBe(false);
  });
});
