import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useAdvisorOpen } from "./useAdvisorOpen";
import { useAskFormFillStore } from "@/stores/ui/askFormFill";

describe("useAdvisorOpen", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: a read-only card (no apply) registering nothing, so its page's fields never reach the card.
  it("registers a form without an apply, whose context the card can read and whose apply does nothing", () => {
    const { open } = useAdvisorOpen<never, { n: number }>("encounter-difficulty", { context: () => ({ n: 2 }) }, { type: "encounter", name: () => "Ambush" });
    open();
    const store = useAskFormFillStore();
    const filler = store.fillerFor<never, { n: number }>("advisor_encounter_difficulty", Object.keys(store.forms)[0]!);
    expect(filler?.context()).toEqual({ n: 2 });
    expect(() => filler?.apply(undefined as never)).not.toThrow();
  });
});
