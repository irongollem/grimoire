import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomeFallenLink from "./HomeFallenLink.vue";
import type { CharacterMemorial, MemorialMourner } from "@/types/memorial.types";

const mocks = vi.hoisted(() => ({
  memorials: [] as unknown[] | undefined,
  mourners: [] as unknown[],
  failed: false,
}));

vi.mock("@/composables/memorials/useMemorials", () => ({
  useWallMemorials: () => ({
    data: ref(mocks.memorials && { memorials: mocks.memorials as CharacterMemorial[] }),
    isError: ref(mocks.failed),
  }),
  useMyMournerRows: () => ({ data: ref(mocks.mourners as MemorialMourner[]), isError: ref(false) }),
}));

const memorial = (id: string) => ({ id, restored_at: null, real_date: "2026-01-01", created_at: "2026-01-01" });
const mountLink = () => mount(HomeFallenLink, { global: { stubs: { RouterLink: { template: "<a><slot /></a>" } } } });

describe("HomeFallenLink", () => {
  beforeEach(() => {
    mocks.memorials = [];
    mocks.mourners = [];
    mocks.failed = false;
  });

  it("is absent while nobody has fallen", () => {
    expect(mountLink().text()).toBe("");
  });

  it("counts only the names the Hall still shows me, not one I let go", () => {
    mocks.memorials = [memorial("m1"), memorial("m2")];
    mocks.mourners = [{ memorial_id: "m2", let_go_at: "2026-01-01", kept_at: null }];
    expect(mountLink().text()).toContain("1 character remembered");
  });

  it("keeps the way in, with no number, when the wall could not be read", () => {
    mocks.memorials = undefined;
    mocks.failed = true;
    const text = mountLink().text();
    expect(text).toContain("Hall of the Fallen");
    expect(text).not.toContain("remembered");
  });
});
