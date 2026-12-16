// @vitest-environment happy-dom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ImportEntityReviewRow from "./ImportEntityReviewRow.vue";
import { getEntityKindEntry } from "@/lib/documentImport/entityKinds";

const render = (allowGenerate: boolean) =>
  mount(ImportEntityReviewRow, {
    props: {
      entry: getEntityKindEntry("monsters"),
      entityRef: "m1",
      page: null,
      confidence: "complete" as const,
      allowGenerate,
      data: { name: "Grell" },
      decision: { action: "create" as const },
    },
    // The card keeps its body shut until opened; this is about what the body offers.
    global: { stubs: { RichTextEditor: true, ImportReviewCard: { template: "<div><slot /></div>" } } },
  });

describe("ImportEntityReviewRow: a monster with no stats", () => {
  // Bug (#1449): the generator offered where the server refuses it, or nothing offered in its place.
  it.each([
    [true, true, false],
    [false, false, true],
  ])("with generating %s, offers the generator %s and Create new %s", (allow, generator, create) => {
    const text = render(allow).text();
    expect(text.includes("Generate with the Monster Generator")).toBe(generator);
    expect(text.includes("Create new")).toBe(create);
  });
});
