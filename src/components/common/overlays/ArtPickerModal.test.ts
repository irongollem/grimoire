import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArtPickerModal from "./ArtPickerModal.vue";

const mocks = vi.hoisted(() => ({
  listOwnedPaths: vi.fn(),
  releaseStoredFile: vi.fn(),
  confirm: vi.fn(),
  toastInfo: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: mocks.confirm }) }));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ info: mocks.toastInfo, error: mocks.toastError, success: vi.fn() }),
}));

vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage")>()),
  listOwnedPaths: (...args: unknown[]) => mocks.listOwnedPaths(...args),
  releaseStoredFile: (...args: unknown[]) => mocks.releaseStoredFile(...args),
  getPublicUrl: (_bucket: string, path: string) => `https://cdn.test/${path}`,
}));

describe("ArtPickerModal", () => {
  // Fails on: the picker opening on NPC Art (or any other category), an empty page for a DM whose pictures were
  // uploaded in the Scriptorium, which files every upload under Document Art.
  it("opens on Document Art, where the Scriptorium keeps its pictures", async () => {
    mocks.listOwnedPaths.mockResolvedValue(["u1/glass-hound.webp"]);
    const wrapper = mount(ArtPickerModal, { props: { show: false }, global: { stubs: { teleport: true } } });
    await wrapper.setProps({ show: true });
    await flushPromises();
    expect(mocks.listOwnedPaths).toHaveBeenCalledTimes(1);
    expect(mocks.listOwnedPaths).toHaveBeenCalledWith("assetImages", "u1");
  });

  describe("delete", () => {
    async function open() {
      mocks.listOwnedPaths.mockResolvedValue(["u1/a.webp", "u1/b.webp"]);
      const wrapper = mount(ArtPickerModal, { props: { show: false }, global: { stubs: { teleport: true } } });
      await wrapper.setProps({ show: true });
      await flushPromises();
      return wrapper;
    }
    const del = (w: Awaited<ReturnType<typeof open>>, name: string) =>
      w.find(`button[aria-label="Delete ${name}"]`);

    beforeEach(() => {
      mocks.releaseStoredFile.mockReset();
      mocks.confirm.mockReset();
      mocks.toastInfo.mockReset();
      mocks.toastError.mockReset();
    });

    // Fails on: a cancelled confirm that still deletes the file.
    it("deletes nothing when the confirm is cancelled", async () => {
      mocks.confirm.mockResolvedValue(false);
      const w = await open();
      await del(w, "a.webp").trigger("click");
      await flushPromises();
      expect(mocks.releaseStoredFile).not.toHaveBeenCalled();
      expect(w.findAll("img")).toHaveLength(2);
    });

    // Fails on: a deleted file whose tile stays in the grid, or the wrong path being released.
    it("removes the tile once the server deleted the file", async () => {
      mocks.confirm.mockResolvedValue(true);
      mocks.releaseStoredFile.mockResolvedValue("deleted");
      const w = await open();
      await del(w, "a.webp").trigger("click");
      await flushPromises();
      expect(mocks.releaseStoredFile).toHaveBeenCalledWith("assetImages", "u1/a.webp");
      expect(w.findAll("img")).toHaveLength(1);
      expect(w.find("img").attributes("alt")).toBe("b.webp");
    });

    // Fails on: a picture a record still uses vanishing from the grid (it would reappear broken on reopen).
    it("keeps the tile and says so when a record still uses the file", async () => {
      mocks.confirm.mockResolvedValue(true);
      mocks.releaseStoredFile.mockResolvedValue("in_use");
      const w = await open();
      await del(w, "a.webp").trigger("click");
      await flushPromises();
      expect(w.findAll("img")).toHaveLength(2);
      expect(mocks.toastInfo).toHaveBeenCalledTimes(1);
    });

    // Fails on: a failed delete being treated as a success, or swallowed without telling the user.
    it("keeps the tile and toasts an error when the delete throws", async () => {
      mocks.confirm.mockResolvedValue(true);
      mocks.releaseStoredFile.mockRejectedValue(new Error("boom"));
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const w = await open();
      await del(w, "a.webp").trigger("click");
      await flushPromises();
      expect(w.findAll("img")).toHaveLength(2);
      expect(mocks.toastError).toHaveBeenCalledTimes(1);
    });

    // Fails on: the delete button sitting inside the pick button, so deleting also inserts the picture.
    it("does not emit select when delete is clicked", async () => {
      mocks.confirm.mockResolvedValue(false);
      const w = await open();
      await del(w, "a.webp").trigger("click");
      await flushPromises();
      expect(w.emitted("select")).toBeUndefined();
      // A click on a button nested in the pick button bubbles to it, so the structure itself is the guard.
      expect(w.find('button[title="a.webp"] button').exists()).toBe(false);
    });

    // Fails on: a tile that can still be picked while its delete is in flight.
    it("disables picking a tile while its delete is in flight", async () => {
      mocks.confirm.mockResolvedValue(true);
      mocks.releaseStoredFile.mockReturnValue(new Promise(() => undefined));
      const w = await open();
      await del(w, "a.webp").trigger("click");
      await flushPromises();
      expect(w.find('button[title="a.webp"]').attributes("disabled")).toBeDefined();
      expect(w.find('button[title="b.webp"]').attributes("disabled")).toBeUndefined();
    });
  });
});
