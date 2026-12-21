// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import { useLowArt } from "@/composables/useLowArt";
import { newScene } from "@/lib/bookNook/edit";
import type { Location } from "@/types/location.types";

const m = vi.hoisted(() => ({
  nook: undefined as unknown,
  start: vi.fn(),
  upload: vi.fn(),
  paint: vi.fn(),
  release: vi.fn(async () => {}),
  hidden: new Set<string>(),
  canGenerate: true,
}));
vi.mock("@/composables/bookNook/useShowNookAtPlace", async () => {
  const { ref } = await import("vue");
  return { useNookForPlace: () => ({ data: ref(m.nook) }) };
});
vi.mock("@/composables/bookNook/useStartNook", () => ({
  useStartNook: () => ({ starting: ref(false), startFromPicture: m.start }),
}));
vi.mock("@/composables/ai/useHideAiArt", () => ({
  useHideAiArt: () => ({
    artState: (url: string) => (m.hidden.has(url) ? "hide" : "show"),
    shownArt: (url: string | null | undefined) => (url && !m.hidden.has(url) ? url : null),
  }),
}));
vi.mock("@/composables/useImageUpload", () => ({
  useImageUpload: () => ({ isUploading: ref(false), uploadError: ref(null), upload: m.upload }),
}));
vi.mock("@/ai/useEntityImageGeneration", () => ({
  useEntityImageGeneration: () => ({ isGenerating: ref(false), error: ref(null), generate: m.paint }),
}));
vi.mock("@/composables/ai/useAiCredits", () => ({ useAiCredits: () => ({ costOf: () => 4 }) }));
vi.mock("@/composables/ai/useCampaignProviders", () => ({ useCampaignProviders: () => ({ imageCredits: (n: number) => n }) }));
vi.mock("@/composables/ai/useOutOfCredits", () => ({ useOutOfCredits: () => ({ requireCredits: async () => true }) }));
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({ canGenerate: m.canGenerate, activeCampaignId: "c1" }),
}));
vi.mock("@/lib/storage", () => ({ releaseStoredUrls: m.release, parsePublicUrl: () => null }));

import AtlasPictureSquare from "./AtlasPictureSquare.vue";
import { usePlaceArt, type PlaceArt } from "@/composables/locations/usePlaceArt";

const stubs = {
  AppModal: { props: ["open"], template: "<div v-if='open' data-testid='dialog'><slot /></div>" },
  ModalHeader: { props: ["title"], template: "<h2>{{ title }}</h2>" },
  MenuPopover: { template: "<div><slot name='trigger' :toggle='() => {}' /><slot :close='() => {}' /></div>" },
  AppButton: {
    props: ["label", "to", "ariaLabel"],
    emits: ["click"],
    template: "<button :data-label='label ?? ariaLabel' :data-to='to' @click=\"$emit('click')\"><slot />{{ label }}</button>",
  },
  FocalImage: { props: ["src"], template: "<img data-testid='still' :src='src' />" },
  BookNookPlayer: { template: "<div data-testid='player' />" },
  AiImageBadge: true,
  GenerationCostBadge: true,
  RefinePictureDialog: true,
  ArtPickerModal: true,
  PictureIlluminator: true,
};

const URL_A = "https://cdn.example.invalid/a.webp";
const place = (extra: Partial<Location> = {}) =>
  ({ id: "p1", name: "Redbrook", location_type: "town", description: null, image_url: null, book_nook_id: null, ...extra }) as Location;

const save = vi.fn();
function mountSquare(first: Location) {
  const current = ref(first);
  let art!: PlaceArt;
  const Host = defineComponent(() => {
    art = usePlaceArt({
      location: () => current.value,
      imageUrl: () => current.value.image_url,
      name: () => current.value.name,
      type: () => current.value.location_type,
      description: () => current.value.description,
      save,
    });
    return () => h(AtlasPictureSquare, { art });
  });
  const wrapper = mount(Host, { global: { stubs } });
  return { wrapper, art, current };
}
type Mounted = ReturnType<typeof mountSquare>["wrapper"];
const has = (v: Mounted, label: string) => v.find(`[data-label='${label}']`).exists();
const openPicture = (v: Mounted, name = "Redbrook") => v.get(`[data-label='Open the picture of ${name}']`).trigger("click");

beforeEach(() => {
  m.nook = undefined;
  m.hidden.clear();
  m.canGenerate = true;
  m.start.mockClear();
  m.release.mockClear();
  save.mockClear();
  m.upload.mockReset().mockResolvedValue("https://cdn.example.invalid/up.webp");
  m.paint.mockReset().mockResolvedValue("https://cdn.example.invalid/ai.webp");
});
afterEach(() => useLowArt().setLowArt(false));

describe("AtlasPictureSquare states (frame 13)", () => {
  it("offers Add picture only to a place with none, and Make a Book Nook from it", () => {
    const empty = mountSquare(place()).wrapper;
    expect(has(empty, "Add picture")).toBe(true);
    expect(has(empty, "Make a Book Nook")).toBe(true);
    expect(has(mountSquare(place({ image_url: URL_A })).wrapper, "Add picture")).toBe(false);
  });

  // Bug: a hidden AI picture read as "no picture", inviting the DM to paint over one they have.
  it("leaves a hidden AI picture undrawn without offering to add one", () => {
    m.hidden.add(URL_A);
    const v = mountSquare(place({ image_url: URL_A })).wrapper;
    expect(v.find("[data-testid='still']").exists()).toBe(false);
    expect(has(v, "Add picture")).toBe(false);
    expect(has(v, "Open the picture of Redbrook")).toBe(true);
  });

  // Bug: low art drawing (and fetching) the art in the card.
  it("shows a Picture button instead of the art in low art, which opens it", async () => {
    useLowArt().setLowArt(true);
    const v = mountSquare(place({ image_url: URL_A })).wrapper;
    expect(v.find("img").exists()).toBe(false);
    await v.get("[data-label='Picture']").trigger("click");
    expect(v.get("img").attributes("src")).toBe(URL_A);
    expect(has(v, "Bring it to life")).toBe(true);
  });

  // Bug: the nook playing inside the 92px square.
  it("shows a nook as a still with a play badge and plays it only once opened", async () => {
    m.nook = { id: "n1", still_url: "https://cdn.example.invalid/still.webp", scene: newScene({ id: "s1", title: "Room", room: { url: "https://cdn.example.invalid/room.webp", width: 3, height: 2 } }) };
    const v = mountSquare(place({ book_nook_id: "n1" })).wrapper;
    expect(v.find("[data-testid='play-badge']").exists()).toBe(true);
    expect(v.find("[data-testid='player']").exists()).toBe(false);
    await v.get("[data-label='Play the Book Nook of Redbrook']").trigger("click");
    expect(v.find("[data-testid='player']").exists()).toBe(true);
  });
});

describe("AtlasPictureDialog (frame 12)", () => {
  it("titles a town's picture as its arms", async () => {
    const v = mountSquare(place({ image_url: URL_A })).wrapper;
    await openPicture(v);
    expect(v.get("h2").text()).toBe("The arms of Redbrook");
  });

  it("gives a nook its studio and the Table screen, and no second nook", async () => {
    m.nook = { id: "n1", still_url: null, scene: newScene({ id: "s1", title: "Room", room: { url: "https://cdn.example.invalid/room.webp", width: 3, height: 2 } }) };
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const v = mountSquare(place({ book_nook_id: "n1", image_url: URL_A })).wrapper;
    await v.get("[data-label='Play the Book Nook of Redbrook']").trigger("click");
    expect(v.get("[data-label='Edit picture']").attributes("data-to")).toBe("/book-nook/n1");
    expect(has(v, "Bring it to life")).toBe(false);
    await v.get("[data-label='Table screen']").trigger("click");
    expect(open).toHaveBeenCalledWith("/locations/p1/table", "_blank", "noopener,noreferrer");
    open.mockRestore();
  });

  // Bug: Upload and Change on a place with a nook replaced a stored picture the place never shows.
  it("offers no Upload, Change or Generate on a place with a nook, and ignores a dropped file", async () => {
    m.nook = { id: "n1", still_url: null, scene: newScene({ id: "s1", title: "Room", room: { url: "https://cdn.example.invalid/room.webp", width: 3, height: 2 } }) };
    const { wrapper: v, art } = mountSquare(place({ book_nook_id: "n1", image_url: URL_A }));
    expect(has(v, "Change picture")).toBe(false);
    await v.get("[data-label='Play the Book Nook of Redbrook']").trigger("click");
    for (const label of ["Upload", "Change", "Generate"]) expect(has(v, label)).toBe(false);
    expect(await art.upload(new File(["x"], "x.png", { type: "image/png" }))).toBeNull();
    expect(m.upload).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("starts a nook from a still picture, and offers no Table screen for it", async () => {
    const v = mountSquare(place({ image_url: URL_A })).wrapper;
    await openPicture(v);
    expect(has(v, "Table screen")).toBe(false);
    await v.get("[data-label='Bring it to life']").trigger("click");
    expect(m.start).toHaveBeenCalledWith({ id: "p1", name: "Redbrook", image_url: URL_A });
  });

  it("offers no second nook while the place's own is still loading", async () => {
    const v = mountSquare(place({ book_nook_id: "n1", image_url: URL_A })).wrapper;
    await openPicture(v);
    expect(has(v, "Bring it to life")).toBe(false);
  });

  // Bug: a free campaign, or one with AI off, offered a paid button.
  it("offers Generate only where the campaign can generate", async () => {
    m.canGenerate = false;
    const v = mountSquare(place({ image_url: URL_A })).wrapper;
    await openPicture(v);
    expect(has(v, "Generate")).toBe(false);
    expect(has(v, "Upload")).toBe(true);
  });
});

describe("usePlaceArt", () => {
  // Bug: a generation that finishes after the DM picked another place lands on that other place.
  it("saves a generated picture to the place it was started on", async () => {
    let finish!: (url: string) => void;
    m.paint.mockReturnValue(new Promise<string>((resolve) => (finish = resolve)));
    const { art, current } = mountSquare(place());
    const running = art.generate();
    await flushPromises();
    current.value = place({ id: "p2" });
    finish("https://cdn.example.invalid/ai.webp");
    await running;
    expect(save).toHaveBeenCalledExactlyOnceWith("p1", "https://cdn.example.invalid/ai.webp");
  });

  // Bug: "Make a Book Nook" on a place without a picture doing nothing, or uploading and stopping there.
  it("asks for a picture first when a nook is made from nothing, then starts it from that upload", async () => {
    const { art, wrapper } = mountSquare(place());
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    await art.makeNook();
    expect(click).toHaveBeenCalled();
    const input = wrapper.get("input[type='file']");
    Object.defineProperty(input.element, "files", { value: [new File(["x"], "a.png", { type: "image/png" })] });
    await input.trigger("change");
    await flushPromises();
    expect(save).toHaveBeenCalledWith("p1", "https://cdn.example.invalid/up.webp");
    expect(m.start).toHaveBeenCalledWith({ id: "p1", name: "Redbrook", image_url: "https://cdn.example.invalid/up.webp" });
    click.mockRestore();
  });

  // Bug: uploads nothing saved stay in storage for good (#1422).
  it("hands its uploads back to the server when it goes away", async () => {
    const { art, wrapper } = mountSquare(place());
    await art.upload(new File(["x"], "a.png", { type: "image/png" }));
    wrapper.unmount();
    expect(m.release).toHaveBeenCalledWith(["https://cdn.example.invalid/up.webp"]);
  });
});
