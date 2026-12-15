import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import BrushMaskCanvas from "@/components/common/media/BrushMaskCanvas.vue";
import RefinePictureDialog from "./RefinePictureDialog.vue";

const mocks = vi.hoisted(() => ({ refine: vi.fn(), requireCredits: vi.fn(), isRefining: { value: false } }));
vi.mock("@/ai/useRefinePicture", () => ({
  MAX_INSTRUCTION_LENGTH: 500,
  useRefinePicture: () => {
    const isRefining = ref(false);
    mocks.isRefining = isRefining;
    return { isRefining, isWorking: ref(false), error: ref(null), refine: mocks.refine };
  },
  useRefinePictureCost: () => ({ costFor: () => 50 }),
}));
vi.mock("@/composables/ai/useOutOfCredits", () => ({ useOutOfCredits: () => ({ requireCredits: mocks.requireCredits }) }));

const SELECTION = { brush: { data: new Uint8ClampedArray([0, 0, 0, 255]), width: 1, height: 1 } };

async function mountDialog(extra: { folderPrefix?: string } = {}) {
  const wrapper = mount(RefinePictureDialog, {
    props: { open: true, pictureUrl: "https://cdn/a.webp", bucket: "monster-images", aiKind: "npc_portrait", targetId: "n1", ...extra },
    global: {
      stubs: {
        AppModal: { template: "<div><slot /></div>" },
        ModalHeader: true,
        BrushMaskCanvas: { template: "<div />", methods: { selection: () => SELECTION } },
      },
    },
  });
  wrapper.findComponent(BrushMaskCanvas).vm.$emit("loaded", { width: 800, height: 600 });
  await flushPromises();
  return wrapper;
}
const refineButton = (w: Awaited<ReturnType<typeof mountDialog>>) =>
  w.findAllComponents(AppButton).find((b) => String(b.props("label")).startsWith("Refine"))!;
const type = async (w: Awaited<ReturnType<typeof mountDialog>>, text: string) => {
  w.findComponent(AppInput).vm.$emit("update:modelValue", text);
  await flushPromises();
};

describe("RefinePictureDialog", () => {
  beforeEach(() => {
    mocks.refine.mockReset().mockResolvedValue("https://cdn/new.webp");
    mocks.requireCredits.mockReset().mockResolvedValue(true);
  });

  it("keeps Refine disabled while the instruction is blank, so an empty request is never paid for", async () => {
    const w = await mountDialog();
    await type(w, "   ");
    expect(refineButton(w).props("disabled")).toBe(true);
    await type(w, "make the cloak green");
    expect(refineButton(w).props("disabled")).toBe(false);
  });

  it("sends the instruction with the painted area, then hands the url back and closes", async () => {
    const w = await mountDialog();
    await type(w, "make the cloak green");
    await refineButton(w).vm.$emit("click");
    await flushPromises();
    expect(mocks.refine).toHaveBeenCalledWith(
      expect.objectContaining({ instruction: "make the cloak green", brush: SELECTION, bucket: "monster-images", aiKind: "npc_portrait", targetId: "n1" }),
    );
    expect(w.emitted("refined")).toEqual([["https://cdn/new.webp"]]);
    expect(w.emitted("close")).toHaveLength(1);
  });

  it("spends nothing and stays open when the DM is out of credits", async () => {
    mocks.requireCredits.mockResolvedValue(false);
    const w = await mountDialog();
    await type(w, "make the cloak green");
    await refineButton(w).vm.$emit("click");
    await flushPromises();
    expect(mocks.refine).not.toHaveBeenCalled();
    expect(w.emitted("refined")).toBeUndefined();
  });

  it("sends nothing while the AI-use notice is still open, and nothing once the DM declines it", async () => {
    // Bug: the gate became async; reading its Promise as a boolean (`!promise` is always false) sent the refine at once.
    let answer: (allowed: boolean) => void = () => {};
    mocks.requireCredits.mockReturnValue(new Promise<boolean>((resolve) => { answer = resolve; }));
    const w = await mountDialog();
    await type(w, "make the cloak green");
    await refineButton(w).vm.$emit("click");
    await flushPromises();
    expect(mocks.refine).not.toHaveBeenCalled();
    answer(false);
    await flushPromises();
    expect(mocks.refine).not.toHaveBeenCalled();
    expect(w.emitted("refined")).toBeUndefined();
  });

  it("cannot be cancelled while a refine is running, so a paid result is never thrown away", async () => {
    const w = await mountDialog();
    mocks.isRefining.value = true;
    await flushPromises();
    const cancel = w.findAllComponents(AppButton).find((b) => b.props("label") === "Cancel")!;
    expect(cancel.props("disabled")).toBe(true);
    await cancel.vm.$emit("click");
    expect(w.emitted("close")).toBeUndefined();
  });

  it("stays open and emits no picture when the refine fails", async () => {
    mocks.refine.mockResolvedValue(null);
    const w = await mountDialog();
    await type(w, "make the cloak green");
    await refineButton(w).vm.$emit("click");
    await flushPromises();
    expect(w.emitted("refined")).toBeUndefined();
    expect(w.emitted("close")).toBeUndefined();
  });

  it("forgets the old instruction when opened for a different picture", async () => {
    const w = await mountDialog();
    await type(w, "make the cloak green");
    await w.setProps({ pictureUrl: "https://cdn/b.webp" });
    expect((w.find("input").element as HTMLInputElement).value).toBe("");
  });

  // Bug: Cancel threw the paint away (the modal unmounts its canvas) but kept the words, so reopening and
  // pressing Refine sent them unmasked to a picture the DM had limited.
  it("forgets the instruction when closed, since the painted area does not survive closing", async () => {
    const w = await mountDialog();
    await type(w, "make the cloak green");
    await w.setProps({ open: false });
    await w.setProps({ open: true });
    expect((w.find("input").element as HTMLInputElement).value).toBe("");
  });

  // Bug: the admin's refine of library art was stored under the admin's own uuid instead of srd/.
  it("passes the picture block's folder prefix on to the refine", async () => {
    const w = await mountDialog({ folderPrefix: "srd" });
    await type(w, "make the fur darker");
    await refineButton(w).vm.$emit("click");
    await flushPromises();
    expect(mocks.refine).toHaveBeenCalledWith(expect.objectContaining({ folderPrefix: "srd" }));
  });

  // Bug: Enter that confirmed an IME candidate started a paid refine with half-typed words.
  it("does not refine on the Enter that confirms an IME candidate, but does on a plain Enter", async () => {
    const w = await mountDialog();
    await type(w, "マントを緑に");
    await w.find("input").trigger("keydown", { key: "Enter", isComposing: true });
    await flushPromises();
    expect(mocks.refine).not.toHaveBeenCalled();
    await w.find("input").trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(mocks.refine).toHaveBeenCalledTimes(1);
  });
});
