import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import LicensesTab from "./LicensesTab.vue";
import { listSettings } from "@/settings/index";

// The content sources failed to load: the state in which everything inside the
// sources branch is gone.
vi.mock("@/composables/library/useContentLicenses", () => ({
  useContentLicenses: () => ({ data: ref(undefined), isLoading: ref(false), error: ref(new Error("network")) }),
  useAudioLicenses: () => ({ data: ref(undefined) }),
}));

describe("LicensesTab trademark notice", () => {
  it("names every built-in campaign setting even when the content sources fail to load", () => {
    const notice = mount(LicensesTab).find("[data-testid='trademark-notice']");
    // app convention: the notice must not depend on the sources query, and
    // must name each setting the app offers, so a new setting is covered.
    expect(notice.exists()).toBe(true);
    for (const { label } of listSettings()) expect(notice.text()).toContain(label);
  });
});
