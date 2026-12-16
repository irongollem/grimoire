import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useAdvisorTarget } from "./useAdvisorTarget";
import { useAskFormFillStore } from "@/stores/ui/askFormFill";

describe("useAdvisorTarget", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: Apply drawn (or run) for a card the shelf opened, which has no form to fill.
  it("is not bound without a target", () => {
    const apply = vi.fn();
    useAskFormFill_register("advisor_x", apply);
    const t = useAdvisorTarget<number, string>("advisor_x", () => null);
    expect(t.bound.value).toBe(false);
    t.apply(1);
    expect(apply).not.toHaveBeenCalled();
  });

  // Bug caught: an advisor writing into another generator's form that shares the token, or into a closed form.
  it("applies only to the form registered under its own id, while it is open", () => {
    const store = useAskFormFillStore();
    const apply = vi.fn();
    const token = store.register("advisor_x", { context: () => "fields", apply });
    expect(useAdvisorTarget<number, string>("advisor_y", () => token).bound.value).toBe(false);
    const t = useAdvisorTarget<number, string>("advisor_x", () => token);
    expect(t.bound.value).toBe(true);
    expect(t.start()).toBe("fields");
    t.apply(7);
    expect(apply).toHaveBeenCalledWith(7);
    store.unregister(token);
    expect(t.bound.value).toBe(false);
  });
});

function useAskFormFill_register(id: string, apply: (n: number) => void) {
  useAskFormFillStore().register(id, { context: () => "x", apply });
}
