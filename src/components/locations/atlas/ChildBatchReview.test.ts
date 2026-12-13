import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { computed, ref } from "vue";
import ChildBatchReview from "./ChildBatchReview.vue";
import { planChildren } from "@/lib/locations/childBatch";
import type { LocationSummary } from "@/types/location.types";

const mocks = vi.hoisted(() => ({ add: vi.fn(), remaining: null as number | null }));

vi.mock("@/composables/locations/useLocations", () => ({
  useAddChildLocations: () => ({ mutateAsync: mocks.add, isPending: ref(false) }),
}));
vi.mock("@/composables/billing/useQuota", () => ({
  useQuota: () => ({ remaining: computed(() => mocks.remaining) }),
}));

const places = [
  { id: "bryn", name: "Bryn Shander", parent_id: null },
  { id: "stables", name: "Stables", parent_id: null },
] as unknown as LocationSummary[];

function mountReview(text: string) {
  return mount(ChildBatchReview, {
    props: { placeId: "bryn", plans: planChildren(text, "bryn", places), allLocations: places },
  });
}
const confirm = (w: ReturnType<typeof mountReview>) => w.findAll("button").at(-1)!;

describe("ChildBatchReview", () => {
  beforeEach(() => {
    mocks.add.mockReset().mockResolvedValue([]);
    mocks.remaining = null;
  });

  // Bug caught (11 Dec 2026): Town Hall, Council Hall and Stables under Bryn Shander took three trips through the form;
  // and the DM's existing Stables would have been duplicated rather than moved.
  it("makes the new ones and moves the existing one under the place in one press", async () => {
    const w = mountReview("Town Hall, Council Hall, Stables");
    await confirm(w).trigger("click");
    expect(mocks.add).toHaveBeenCalledExactlyOnceWith({
      parentId: "bryn", create: ["Town Hall", "Council Hall"], move: ["stables"], locationType: "building",
    });
    await flushPromises();
    expect(w.emitted("added")).toHaveLength(1);
  });

  // Bug caught: the DM chose "New place" for a name with a match, and the match was moved anyway.
  it("sends what the DM chose for a row", async () => {
    const w = mountReview("Town Hall, Stables");
    await w.get('select[aria-label="What to do with Stables"]').setValue("new");
    await confirm(w).trigger("click");
    expect(mocks.add.mock.calls[0][0]).toMatchObject({ create: ["Town Hall", "Stables"], move: [] });
  });

  // Bug caught: a batch bigger than the plan's room was sent, and the DM met the limit after pressing.
  it("will not send more new places than the plan has room for, and counts a move as free", async () => {
    mocks.remaining = 1;
    const over = mountReview("Town Hall, Council Hall");
    expect(confirm(over).attributes("disabled")).toBeDefined();
    const fits = mountReview("Town Hall, Stables");
    expect(confirm(fits).attributes("disabled")).toBeUndefined();
  });

  // Bug caught: a refused batch emitted `added`, so the panel cleared the names the DM still had to add.
  it("keeps the names when the save fails", async () => {
    mocks.add.mockRejectedValue(new Error("boom"));
    const w = mountReview("Town Hall, Council Hall");
    await confirm(w).trigger("click");
    await flushPromises();
    expect(w.emitted("added")).toBeUndefined();
  });
});
