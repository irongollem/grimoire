import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import PlayerBooksPanel from "./PlayerBooksPanel.vue";

const mocks = vi.hoisted(() => ({ rows: undefined as { source_slug: string; source_title: string | null }[] | undefined }));

vi.mock("@/composables/library/useEnabledSources", () => ({
  useUserEnabledSources: () => ({ data: ref(mocks.rows) }),
}));
vi.mock("@/composables/library/useSourceTitles", () => ({
  useSourceTitles: () => ({ labelFor: (_slug: string, stored: string | null) => stored }),
}));

const Picker = { template: "<div><slot name='trigger' :open='false' :toggle='() => {}' /></div>" };

function summaryFor(titles: (string | null)[] | undefined) {
  mocks.rows = titles?.map((source_title, i) => ({ source_slug: `b${i}`, source_title }));
  return mount(PlayerBooksPanel, { global: { stubs: { PlayerBooksPicker: Picker } } })
    .get("[data-testid=books-summary]")
    .text();
}

describe("PlayerBooksPanel", () => {
  it.each([
    [[], "SRDs only"],
    [["A", "B", "C"], "SRDs, A, B, C"],
    [["A", "B", "C", "D", "E"], "SRDs, A, B, C and 2 more"],
    // A book with no title to show is still counted, never dropped.
    [["A", null], "SRDs, A and 1 more"],
  ])("names the added books %j and counts the rest", (titles, expected) => {
    expect(summaryFor(titles)).toBe(expected);
  });

  it("does not claim SRDs only while the rows load", () => {
    expect(summaryFor(undefined)).toBe("");
  });
});
