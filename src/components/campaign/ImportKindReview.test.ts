import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import ImportKindReview from "./ImportKindReview.vue";
import type { EntityCandidate, ImportDecision } from "@/lib/documentImport/entityMatching";
import type { UsableEntity } from "@/lib/documentImport/sanitizeEntities";

// The row renders the full field editor and its own primitives; this file is
// about when the group seeds decisions, not how a row looks.
vi.mock("@/components/campaign/ImportEntityReviewRow.vue", () => ({
  default: { name: "ImportEntityReviewRow", props: ["entity"], template: "<div class='row-stub' />" },
}));
vi.mock("@/composables/monsters/useMonsterGenerationCost", async () => {
  const { computed } = await import("vue");
  return { useMonsterGenerationCost: () => ({ credits: computed(() => 1) }) };
});

const campaign = vi.hoisted(() => ({ canGenerate: true }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => campaign }));

const kobold: UsableEntity = { ref: "npc1", page: null, confidence: "complete", data: { name: "Trex" } };
const existing: EntityCandidate = {
  targetId: "npc-existing",
  source: "campaign",
  name: "Trex",
  matchKind: "exact",
  detail: null,
  distance: null,
  verdict: null,
};

function mountReview(matchesReady: boolean, candidates: Map<string, EntityCandidate[]>) {
  const decisions = new Map<string, ImportDecision>();
  const wrapper = mount(ImportKindReview, {
    props: {
      kind: "npcs" as const,
      entities: [kobold],
      label: "NPCs",
      candidatesByRef: candidates,
      matchesReady,
      decisions,
      edits: new Map<string, Record<string, unknown>>(),
      "onUpdate:decisions": (next: Map<string, ImportDecision>) => wrapper.setProps({ decisions: next }),
    },
  });
  return wrapper;
}

describe("ImportKindReview", () => {
  it("seeds nothing while the duplicate check has not succeeded", () => {
    const wrapper = mountReview(false, new Map());
    const decisions = wrapper.props("decisions") as Map<string, ImportDecision>;
    expect(decisions.size).toBe(0);
    expect(wrapper.findAll(".row-stub")).toHaveLength(0);
  });

  it("links to the existing entry once a retried check succeeds — a failed check never locks rows onto create", async () => {
    // The failure mode this guards: a failed check treated as "no matches"
    // seeded every entity as create, and seeding never overwrites a choice,
    // so a successful Retry left duplicates queued.
    const wrapper = mountReview(false, new Map());
    await wrapper.setProps({ matchesReady: true, candidatesByRef: new Map([["npc1", [existing]]]) });
    await nextTick();
    const decisions = wrapper.props("decisions") as Map<string, ImportDecision>;
    expect(decisions.get("npc1")).toEqual({ action: "link", candidate: existing });
  });

  it("tallies the DM's own choices in the header, ignored rows included", async () => {
    const wrapper = mount(ImportKindReview, {
      props: {
        kind: "npcs" as const,
        entities: [kobold, { ...kobold, ref: "npc2", data: { name: "Bob" } }],
        label: "NPCs",
        candidatesByRef: new Map<string, EntityCandidate[]>(),
        matchesReady: true,
        decisions: new Map<string, ImportDecision>([
          ["npc1", { action: "ignore" }],
          ["npc2", { action: "create" }],
        ]),
        edits: new Map<string, Record<string, unknown>>(),
      },
    });
    await nextTick();
    expect(wrapper.text()).toContain("1 new");
    expect(wrapper.text()).toContain("1 ignored");
  });

  // Bug (#1449): a smart-search campaign queues a stat-less monster for the generator, which the server refuses.
  it.each([
    [true, "generate"],
    [false, "create"],
  ])("where generating is %s, seeds a monster with no stats as %s", async (canGenerate, action) => {
    campaign.canGenerate = canGenerate;
    let seeded = new Map<string, ImportDecision>();
    mount(ImportKindReview, {
      props: {
        kind: "monsters" as const,
        entities: [{ ...kobold, data: { name: "Grell" } }],
        label: "Monsters",
        matchesReady: true,
        decisions: new Map<string, ImportDecision>(),
        edits: new Map<string, Record<string, unknown>>(),
        // The seeding watcher is immediate, so this runs during the mount.
        "onUpdate:decisions": (next: Map<string, ImportDecision>) => { seeded = next; },
      },
    });
    await nextTick();
    expect(seeded.get("npc1")).toEqual({ action });
    campaign.canGenerate = true;
  });
});
