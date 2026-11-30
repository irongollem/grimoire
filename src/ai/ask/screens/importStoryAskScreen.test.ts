import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useAskPrefillStore } from "@/stores/ui/askPrefill";
import { useImportStoryAskScreen } from "./importStoryAskScreen";

describe("the import_story screen", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: the import opening without the story the Familiar wrote up.
  it("offers the story the Familiar wrote to the import", () => {
    expect(useImportStoryAskScreen().route({ proposalId: "p", generator: "import_story", concept: " The dead row.\n\nThe living pay. ", inputs: {} })).toBe("/canon/import");
    expect(useAskPrefillStore().takeOffer("document_import")?.text).toBe("The dead row.\n\nThe living pay.");
  });
});
