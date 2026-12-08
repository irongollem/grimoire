// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  releaseStoredUrl: vi.fn(),
  releaseStoredFile: vi.fn(),
  releaseStoredUrls: vi.fn(),
}));

vi.mock("@/composables/useImageUpload", () => ({
  useImageUpload: () => ({ isUploading: ref(false), uploadError: ref(null), upload: mocks.upload }),
}));
// While open, the picture field deletes nothing (#1422); only on close does it hand the server its own uploads.
vi.mock("@/lib/storage", () => ({
  releaseStoredUrl: mocks.releaseStoredUrl,
  releaseStoredFile: mocks.releaseStoredFile,
  releaseStoredUrls: mocks.releaseStoredUrls,
}));

import ImageUpload from "./ImageUpload.vue";

const OLD = "https://cdn.example.invalid/asset-images/u1/old.webp";
const NEW = "https://cdn.example.invalid/asset-images/u1/new.webp";

function mountField() {
  return mount(ImageUpload, {
    props: { bucket: "asset-images", modelValue: OLD, "onUpdate:modelValue": (v: string | null) => void wrapper.setProps({ modelValue: v }) },
    global: { directives: { "no-pwm": {} }, stubs: { AiImageBadge: true, FocalPointPicker: true } },
  });
}
let wrapper: ReturnType<typeof mountField>;

describe("ImageUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.upload.mockResolvedValue(NEW);
    mocks.releaseStoredUrls.mockResolvedValue(undefined);
  });

  const pick = async (file = new File(["x"], "n.png", { type: "image/png" })) => {
    const input = wrapper.get('input[type="file"]');
    Object.defineProperty(input.element, "files", { value: [file], configurable: true });
    await input.trigger("change");
    await flushPromises();
  };

  // Bug: the field deleted the old picture the moment a new one was picked, so Cancel on the form left the saved
  // row pointing at a deleted file. The field only changes its value; the server releases what a saved row dropped.
  it("replacing a picture changes the value and deletes no stored file", async () => {
    wrapper = mountField();
    const input = wrapper.get('input[type="file"]');
    Object.defineProperty(input.element, "files", { value: [new File(["x"], "n.png", { type: "image/png" })], configurable: true });
    await input.trigger("change");
    await flushPromises();
    expect(wrapper.props("modelValue")).toBe(NEW);
    expect(mocks.releaseStoredUrl).not.toHaveBeenCalled();
    expect(mocks.releaseStoredFile).not.toHaveBeenCalled();
  });

  it("removing a picture clears the value and deletes no stored file", async () => {
    wrapper = mountField();
    const remove = wrapper.findAll("button").find((b) => /remove/i.test(b.text() + (b.attributes("aria-label") ?? "") + (b.attributes("title") ?? "")));
    expect(remove).toBeDefined();
    await remove!.trigger("click");
    await flushPromises();
    expect(wrapper.props("modelValue")).toBeNull();
    expect(mocks.releaseStoredUrl).not.toHaveBeenCalled();
    expect(mocks.releaseStoredFile).not.toHaveBeenCalled();
  });

  it("hands the server its own uploads when it closes, never the picture it was given", async () => {
    // Bug: a picture uploaded and then replaced, or uploaded into a form that was cancelled, is named by no row, so
    // no trigger ever queues it and it stays in storage forever. The saved picture it opened with is not its to release.
    const NEWER = "https://cdn.example.invalid/asset-images/u1/newer.webp";
    mocks.upload.mockResolvedValueOnce(NEW).mockResolvedValueOnce(NEWER);
    wrapper = mountField();
    await pick();
    await pick();
    expect(mocks.releaseStoredUrls).not.toHaveBeenCalled();
    wrapper.unmount();
    expect(mocks.releaseStoredUrls).toHaveBeenCalledTimes(1);
    expect(mocks.releaseStoredUrls).toHaveBeenCalledWith([NEW, NEWER]);
  });
});
