import { describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import IlluminatorView from "./IlluminatorView.vue";

const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ success: toastSuccess, error: vi.fn() }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c1" }) }));
vi.mock("@/illuminator/public/lib/canIlluminate", () => ({
  canIlluminate: (url: string | null) => !!url && url.includes("/storage/"),
}));

const ImageUploadStub = defineComponent({ name: "ImageUpload", emits: ["update:modelValue"], template: "<div />" });
const PickerStub = defineComponent({ name: "ArtPickerModal", props: ["show"], emits: ["select", "close"], template: "<div />" });
const WorkbenchStub = defineComponent({
  name: "PictureIlluminator",
  props: ["src", "doneLabel"],
  emits: ["done", "cancel"],
  template: "<div />",
});
const LayoutStub = defineComponent({ props: ["title", "description"], template: "<div><slot /></div>" });

const OWN = "https://x.supabase.co/storage/v1/object/public/asset-images/u/a.webp";

function mountView() {
  return mount(IlluminatorView, {
    global: {
      stubs: {
        ListPageLayout: LayoutStub,
        ImageUpload: ImageUploadStub,
        ArtPickerModal: PickerStub,
        PictureIlluminator: WorkbenchStub,
      },
    },
  });
}

describe("IlluminatorView", () => {
  it("opens the workbench on an uploaded picture of ours", async () => {
    const w = mountView();
    w.findComponent(ImageUploadStub).vm.$emit("update:modelValue", OWN);
    await w.vm.$nextTick();
    expect(w.findComponent(WorkbenchStub).props("src")).toBe(OWN);
  });

  it("refuses an outside picture with an explanation and never opens the workbench", async () => {
    const w = mountView();
    w.findComponent(PickerStub).vm.$emit("select", "https://elsewhere.example/a.png");
    await w.vm.$nextTick();
    expect(w.findComponent(WorkbenchStub).exists()).toBe(false);
    expect(w.find("[role=alert]").text()).toContain("another website");
  });

  it("shows the result and a toast on Done, and Start another returns to the choices", async () => {
    const w = mountView();
    w.findComponent(PickerStub).vm.$emit("select", OWN);
    await w.vm.$nextTick();
    const baked = OWN.replace("a.webp", "b.webp");
    w.findComponent(WorkbenchStub).vm.$emit("done", baked);
    await w.vm.$nextTick();
    expect(toastSuccess).toHaveBeenCalledWith("Saved to your pictures.");
    expect(w.find("img").attributes("src")).toBe(baked);
    expect(w.findComponent(WorkbenchStub).exists()).toBe(false);
    const again = w.findAll("button").find((b) => b.text() === "Start another");
    await again?.trigger("click");
    expect(w.find("img").exists()).toBe(false);
    expect(w.findComponent(ImageUploadStub).exists()).toBe(true);
  });

  it("Cancel closes the workbench and shows no result", async () => {
    const w = mountView();
    w.findComponent(PickerStub).vm.$emit("select", OWN);
    await w.vm.$nextTick();
    w.findComponent(WorkbenchStub).vm.$emit("cancel");
    await w.vm.$nextTick();
    expect(w.findComponent(WorkbenchStub).exists()).toBe(false);
    expect(w.find("img").exists()).toBe(false);
  });
});
