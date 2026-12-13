import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { useNpcListLayout } from "./useNpcListLayout";
import { useAppUiStore } from "@/stores/ui/app";

const phone = ref(false);
vi.mock("@/composables/useBreakpoint", () => ({ useIsMobile: () => phone }));

describe("useNpcListLayout", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    phone.value = false;
  });

  // Bug: a choice made while preparing follows the DM to the table (or back), or a table view opens on cards.
  it("opens on cards to prepare and on rows at the table, each keeping its own choice", () => {
    const layout = useNpcListLayout();
    const session = useAppUiStore();
    expect(layout.value).toBe("grid");

    session.sessionRunning = true;
    expect(layout.value).toBe("rows");
    layout.value = "grid";

    session.sessionRunning = false;
    layout.value = "rows";
    phone.value = true;
    expect(layout.value).toBe("grid");

    phone.value = false;
    expect(layout.value).toBe("rows");
  });
});
