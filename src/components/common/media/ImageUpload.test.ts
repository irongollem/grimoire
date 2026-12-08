// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  releaseStoredUrl: vi.fn(),
  releaseStoredFile: vi.fn(),
}));

vi.mock("@/composables/useImageUpload", () => ({
  useImageUpload: () => ({ isUploading: ref(false), uploadError: ref(null), upload: mocks.upload }),
}));
// The picture field has no business deleting a stored file at all (#1422): any call to these is the bug.
vi.mock("@/lib/storage", () => ({
  releaseStoredUrl: mocks.releaseStoredUrl,
  releaseStoredFile: mocks.releaseStoredFile,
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
  });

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
});
