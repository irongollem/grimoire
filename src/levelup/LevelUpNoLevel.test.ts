// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";

const { mutateAsync, toastError } = vi.hoisted(() => ({ mutateAsync: vi.fn(), toastError: vi.fn() }));
vi.mock("@/composables/party/useLevelGrants", () => ({ useGrantLevels: () => ({ mutateAsync, isPending: ref(false) }) }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: toastError, fromError: (_e: unknown, m: string) => m }) }));

import LevelUpNoLevel from "./LevelUpNoLevel.vue";

const mountFor = (campaign_id: string | null) => mount(LevelUpNoLevel, { props: { member: { id: "pm1", name: "Ayla", campaign_id } } });

describe("a level-up with no level to spend", () => {
  beforeEach(() => {
    mutateAsync.mockReset().mockResolvedValue(undefined);
    toastError.mockReset();
  });

  // Bug caught: a seated character was offered a button that hands itself a level, which the database refuses for a table's character.
  it("tells a seated character its DM hands out levels, and offers no way to take one", () => {
    const wrapper = mountFor("c1");
    expect(wrapper.text()).toContain("No level to spend. Your DM hands out levels.");
    expect(wrapper.find("button").exists()).toBe(false);
  });

  // Bug caught: a character in no campaign had no DM and no way to gain a level at all.
  it("lets a character in no campaign take a level, once", async () => {
    const wrapper = mountFor(null);
    await wrapper.find("button").trigger("click");
    expect(mutateAsync).toHaveBeenCalledExactlyOnceWith({ memberId: "pm1" });
  });

  it("says so when taking the level is refused", async () => {
    mutateAsync.mockRejectedValue(new Error("refused"));
    const wrapper = mountFor(null);
    await wrapper.find("button").trigger("click");
    await flushPromises();
    expect(toastError).toHaveBeenCalledWith("Couldn't take a level.");
  });
});
