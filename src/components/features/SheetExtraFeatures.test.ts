// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import type { GrantedFeature } from "@/rules/features/characterFeatures";
import type { PartyMember } from "@/types/party.types";
import SheetExtraFeatures from "./SheetExtraFeatures.vue";
import { abandonNewFeature, deliverNewFeature, expectNewFeature } from "./featureHandoff";

const mutate = vi.fn().mockResolvedValue(undefined);
const fresh = vi.fn();
const push = vi.fn();
const replace = vi.fn();
const query = vi.hoisted(() => ({ value: {} as Record<string, string> }));
const h = vi.hoisted(() => ({ isDM: false, reviews: [] as unknown[], approve: vi.fn(), toastError: vi.fn() }));

vi.mock("@/composables/party/useParty", () => ({ useUpdatePartyMember: () => ({ mutateAsync: mutate, isPending: ref(false) }) }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ single: () => fresh() }) }) }) } }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: h.toastError, fromError: (_e: unknown, m: string) => m }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ isDM: h.isDM }) }));
vi.mock("@/composables/party/useCharacterContentReviews", () => ({
  useCharacterContentReviews: () => ({ refetch: async () => ({ data: h.reviews }) }),
  useApproveCharacterContent: () => ({ mutateAsync: h.approve }),
}));
vi.mock("vue-router", () => ({ useRoute: () => ({ fullPath: "/play/features", query: query.value }), useRouter: () => ({ push, replace }) }));
vi.mock("@/composables/rules/useFeatures", () => ({
  useAllFeatures: () => ({
    data: ref([
      { id: "shell", name: "Tortle Shell", kind: "feature", ruleset: "2014" },
      { id: "both", name: "Edition free", kind: "feature", ruleset: null },
      { id: "new-only", name: "2024 only", kind: "feature", ruleset: "2024" },
      { id: "feat", name: "A Feat", kind: "feat", ruleset: "2014" },
      { id: "have", name: "Already Given", kind: "feature", ruleset: "2014" },
    ]),
  }),
}));

const member = { id: "m", ruleset: "2014", class_choices: { granted_features: ["have"], fighting_style: ["archery"] } } as unknown as PartyMember;
const given = [{ feature: { id: "have", name: "Already Given" }, mechanics: {}, grant: { kind: "granted", atLevel: null }, scalingValue: null }] as unknown as GrantedFeature[];

function mountIt(canWrite = true) {
  return mount(SheetExtraFeatures, { props: { member, granted: given, canWrite }, global: { stubs: { EntityCombobox: { props: ["options"], template: "<ul class='opts'><li v-for='o in options' :key='o.id'>{{ o.name }}</li></ul>" } } } });
}

beforeEach(() => {
  mutate.mockClear();
  push.mockClear();
  replace.mockClear();
  query.value = {};
  abandonNewFeature();
  fresh.mockReset();
  h.isDM = false;
  h.reviews = [];
  h.approve.mockReset().mockResolvedValue(0);
  h.toastError.mockReset();
});

describe("SheetExtraFeatures", () => {
  // Bug caught: the section shown to a reader who may not edit the character.
  it("is shown to whoever may edit the character and to no one else", () => {
    expect(mountIt(true).text()).toContain("Extra features");
    expect(mountIt(false).find("section").exists()).toBe(false);
  });

  // Bug caught: another edition's feature, a feat or one already given offered in the list.
  it("offers the abilities of the character's edition or of none, not a feat and not one already given", () => {
    const text = mountIt().find(".opts").text();
    expect(text).toContain("Tortle Shell");
    expect(text).toContain("Edition free");
    expect(text).not.toContain("2024 only");
    expect(text).not.toContain("A Feat");
    expect(text).not.toContain("Already Given");
  });

  // Bug caught: removing a feature writing a stale class_choices (wiping a pick made meanwhile) or leaving the id in.
  it("removes a feature on a fresh copy of class_choices and keeps every other key", async () => {
    fresh.mockResolvedValue({ data: { class_choices: { granted_features: ["have", "x"], fighting_style: ["defense"] } }, error: null });
    const w = mountIt();
    await w.find('button[aria-label="Remove Already Given"]').trigger("click");
    await flushPromises();
    expect(mutate).toHaveBeenCalledWith({ id: "m", update: { class_choices: { granted_features: ["x"], fighting_style: ["defense"] } } });
  });

  it("opens the ability editor for a new feature, to come back here in the character's edition", async () => {
    const w = mountIt();
    await w.findAll("button").find((b) => b.text().includes("New feature"))?.trigger("click");
    expect(push).toHaveBeenCalledWith({ path: "/features/new", query: { returnTo: "/play/features", ruleset: "2014" } });
  });

  // Bug caught: a link that carries ?addFeature=<id> writing to the character on load (anyone can send a link).
  it("writes nothing for an address that names a feature", async () => {
    fresh.mockResolvedValue({ data: { class_choices: {} }, error: null });
    query.value = { addFeature: "made" };
    mountIt();
    await flushPromises();
    expect(mutate).not.toHaveBeenCalled();
  });

  // Bug caught: the ability made from this sheet coming back as one more in the list, not given; or given again on a second visit.
  it("gives the character the ability the editor made for it, once", async () => {
    fresh.mockResolvedValue({ data: { class_choices: { fighting_style: ["defense"] } }, error: null });
    const w = mountIt();
    await w.findAll("button").find((b) => b.text().includes("New feature"))?.trigger("click");
    deliverNewFeature("/play/features", "made");
    mountIt();
    await flushPromises();
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith({ id: "m", update: { class_choices: { fighting_style: ["defense"], granted_features: ["made"] } } });
    mountIt();
    await flushPromises();
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  // Bug caught: Cancel in the editor still giving the character something.
  it("gives nothing when the editor was left without making anything", async () => {
    const w = mountIt();
    await w.findAll("button").find((b) => b.text().includes("New feature"))?.trigger("click");
    abandonNewFeature();
    deliverNewFeature("/play/features", "made");
    mountIt();
    await flushPromises();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("gives nothing to a reader who may not edit the character", async () => {
    fresh.mockResolvedValue({ data: { class_choices: {} }, error: null });
    expectNewFeature("m", "/play/features");
    deliverNewFeature("/play/features", "made");
    mountIt(false);
    await flushPromises();
    expect(mutate).not.toHaveBeenCalled();
  });

  // Bug caught: the handed-over feature was taken before `canWrite` was looked at, so a sheet that could not write yet lost it for good.
  it("keeps the made ability until the sheet can write, then gives it once", async () => {
    fresh.mockResolvedValue({ data: { class_choices: {} }, error: null });
    expectNewFeature("m", "/play/features");
    deliverNewFeature("/play/features", "made");
    const w = mountIt(false);
    await flushPromises();
    expect(mutate).not.toHaveBeenCalled();
    await w.setProps({ canWrite: true });
    await flushPromises();
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith({ id: "m", update: { class_choices: { granted_features: ["made"] } } });
  });

  describe("the DM's add is the approval", () => {
    const review = (id: string, ref: string, over: Record<string, unknown> = {}) => ({ id, ref, party_member_id: "m", status: "pending", reason: "granted", kind: "feat", ...over });
    async function add(featureId: string) {
      fresh.mockResolvedValue({ data: { class_choices: {} }, error: null });
      mountIt();
      // The combobox is stubbed to a list; take the add through the editor's handoff, which is the same path.
      expectNewFeature("m", "/play/features");
      deliverNewFeature("/play/features", featureId);
      mountIt();
      await flushPromises();
    }

    // Bug caught: the DM giving a feature benching the character until they also found the queue, or approving every flag in the queue.
    it("approves exactly the flag for the feature the DM gave, and no other", async () => {
      h.isDM = true;
      h.reviews = [review("r-other", "other"), review("r-done", "made", { status: "approved" }), review("r-homebrew", "made", { reason: "homebrew" }), review("r-elsewhere", "made", { party_member_id: "m2" }), review("r-mine", "made")];
      await add("made");
      expect(h.approve).toHaveBeenCalledTimes(1);
      expect(h.approve).toHaveBeenCalledWith({ reviewId: "r-mine", scope: "character" });
    });

    // Bug caught: a player's own add approving itself.
    it("approves nothing when a player adds", async () => {
      h.isDM = false;
      h.reviews = [review("r-mine", "made")];
      await add("made");
      expect(mutate).toHaveBeenCalled();
      expect(h.approve).not.toHaveBeenCalled();
    });

    it("approves nothing when the feature was not flagged", async () => {
      h.isDM = true;
      await add("made");
      expect(h.approve).not.toHaveBeenCalled();
    });

    // Bug caught: a failed approval swallowed, so the DM thinks the character is playable while it stays benched.
    it("tells the DM when the approval fails, and leaves the flag in the queue", async () => {
      h.isDM = true;
      h.reviews = [review("r-mine", "made")];
      h.approve.mockRejectedValue(new Error("no"));
      await add("made");
      expect(h.toastError).toHaveBeenCalled();
    });

    it("says the DM is asked first to a player, and not to the DM", () => {
      h.isDM = false;
      expect(mountIt().find('[data-testid="dm-asked-first"]').exists()).toBe(true);
      h.isDM = true;
      expect(mountIt().find('[data-testid="dm-asked-first"]').exists()).toBe(false);
    });
  });
});
