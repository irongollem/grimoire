import { beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope } from "vue";
import { readEmbeddedXmp } from "@/lib/storage/upload";
import { usePaintMap, type PaintPlace } from "@/mapwright/composables/usePaintMap";
import { startingRecipe } from "@/mapwright/lib/place/startingRecipe";
import { planKey } from "@/mapwright/public/painting";
import { parseMapRecipe } from "@/mapwright/public/placeRecipe";
import { markGeneratedImageB64 } from "@edge-shared/provenance/mark.ts";
import { parseXmpPacket } from "@edge-shared/provenance/xmp.ts";

/** 1x1 pictures the server's marker and the client's embedder both accept. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const WEBP = "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const marked = () =>
  markGeneratedImageB64(PNG, "image/png", { generatorType: "map_style", provider: "gemini", model: "m", generatedAt: "2026-12-23T00:00:00.000Z", edited: false });

const env = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  writes: [] as Record<string, unknown>[],
  updates: [] as { data: unknown[] | null; error: Error | null }[],
  invoke: vi.fn(),
  plates: vi.fn(),
  drawn: vi.fn(),
  uploadPainting: vi.fn(),
  uploadDrawn: vi.fn(),
  release: vi.fn(async () => "released"),
  log: vi.fn(),
  campaign: "c",
  revoked: [] as string[],
  eqs: [] as [string, unknown][],
  download: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getCurrentUser: () => ({ id: "u" }),
  supabase: {
    functions: { invoke: env.invoke },
    from: () => ({
      select: () => ({ eq: () => ({ single: () => ({ overrideTypes: async () => ({ data: env.row, error: null }) }) }) }),
      update: (values: Record<string, unknown>) => {
        env.writes.push(values);
        const chain = { eq: (column: string, value: unknown) => (env.eqs.push([column, value]), chain), select: async () => env.updates.shift() };
        return chain;
      },
    }),
  },
}));
vi.mock("@/lib/storage", async () => ({
  readEmbeddedXmp: (await vi.importActual<typeof import("@/lib/storage/upload")>("@/lib/storage/upload")).readEmbeddedXmp,
  uploadWithVariants: env.uploadPainting,
  releaseStoredUrl: env.release,
}));
vi.mock("@/lib/downloadBlob", () => ({ downloadBlob: env.download }));
vi.mock("@/lib/webpEncode", () => ({ encodeWebp: async () => new Blob([bytes(WEBP)], { type: "image/webp" }) }));
vi.mock("@/mapwright/lib/paint/plates", () => ({ renderPlates: env.plates, renderDrawn: env.drawn }));
vi.mock("@/mapwright/lib/paint/fit", () => ({
  fitPaintInput: async () => ({ png: new Blob(["in"]), crop: { x: 0, y: 0, w: 1, h: 1 }, sent: { width: 1, height: 1 } }),
  layBack: async () => ({ canvas: {}, drifted: true }),
}));
vi.mock("@tanstack/vue-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@/ai/aiGenerationState", () => ({ startAiQuotes: vi.fn(), stopAiQuotes: vi.fn() }));
vi.mock("@/composables/ai/useAiCredits", () => ({ useAiCredits: () => ({ costOf: () => 4 }) }));
vi.mock("@/composables/ai/useCampaignProviders", () => ({
  useCampaignProviders: () => ({ imageProvider: { value: "gemini" }, imageCredits: (n: number) => n }),
}));
vi.mock("@/composables/ai/useImageGenerationLog", () => ({ useImageGenerationLog: () => ({ logImageGeneration: env.log }) }));
vi.mock("@/composables/locations/useLocations", () => ({ LOCATIONS_QUERY_KEY: "locations" }));
vi.mock("@/composables/useImageUpload", () => ({ useImageUpload: () => ({ upload: env.uploadDrawn, uploadError: { value: null } }) }));
vi.mock("@/lib/mapImport/localMedia", () => ({ deleteLocalMap: vi.fn(async () => {}) }));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaign: { id: env.campaign } }) }));

const recipe = {
  ...startingRecipe({ id: "p", locationType: "town", settlementAncestorType: null, climate: null, terrain: null }),
  keptView: { cx: 0, cy: 0, width: 1000 },
  printed: ["Old"],
  keptAs: "old.webp",
};

const place = (over: Record<string, unknown> = {}) =>
  ({
    id: "p",
    name: "Ashby",
    location_type: "town",
    is_battle_map: false,
    campaign_id: "c",
    map_url: "https://x/old.webp",
    map_pins: [],
    map_scale: null,
    map_recipe: recipe,
    map_motion: null,
    grid_calibration: null,
    map_layer_url: null,
    map_layer_stand_url: null,
    source_map_id: null,
    plan_size: null,
    ...over,
  }) as unknown as PaintPlace;

function host(of: PaintPlace = place()) {
  const scope = effectScope();
  const paint = scope.run(() => usePaintMap({ place: of, unlettered: [] }))!;
  return { scope, paint };
}

async function painted() {
  const made = host();
  await made.paint.start("chart", "  by night  ", true);
  return made;
}

beforeEach(() => {
  env.row = { ...place(), updated_at: "t1" };
  env.writes = [];
  env.updates = [{ data: [{ id: "p" }], error: null }];
  env.campaign = "c";
  env.revoked = [];
  env.eqs = [];
  env.download.mockClear();
  env.invoke.mockReset().mockResolvedValue({ data: { image_b64: marked() }, error: null });
  env.plates.mockReset().mockResolvedValue({ bare: new Blob(), lettering: new Blob(), light: {}, printed: ["Ashby"], left: [] });
  env.drawn.mockReset().mockResolvedValue({ png: new Blob(["png"]), printed: ["Ashby"] });
  env.uploadPainting.mockReset().mockResolvedValue("https://x/new.webp");
  env.uploadDrawn.mockReset().mockResolvedValue("https://x/drawn.webp");
  env.release.mockClear();
  env.log.mockClear();
  let n = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++n}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void env.revoked.push(url));
});

describe("usePaintMap painting", () => {
  it("sends the look, the words and the subject, and holds the result to be checked", async () => {
    const { paint } = await painted();
    expect(env.invoke.mock.calls[0][1].body).toMatchObject({ campaign_id: "c", subject: "town", preset_id: "chart", map_name: "Ashby", prompt_suffix: "by night" });
    expect(paint.phase.value).toBe("checking");
    expect(paint.drifted.value).toBe(true);
    expect(env.writes).toHaveLength(0);
  });

  it("keeps a PNG result's mark on the stored WebP, marked as edited", async () => {
    // Bug: the re-encode dropping the AI label.
    const { paint } = await painted();
    await paint.accept();
    const { blob } = env.uploadPainting.mock.calls[0][0] as { blob: Blob };
    expect(parseXmpPacket((await readEmbeddedXmp(blob))!)).toMatchObject({ provider: "gemini", edited: true });
  });

  it("keeps the names a painting was asked to do without beside it", async () => {
    // Bug: the choice not reaching the plates, or forgotten once the painting is on the place (Keep then asks for nothing).
    env.plates.mockResolvedValue({ bare: new Blob(), lettering: new Blob(), light: {}, printed: ["Ashby"], left: ["Mill Lane"] });
    const { paint } = host();
    await paint.start("chart", "", false);
    expect(env.plates.mock.calls[0][1]).toBe(false);
    await paint.accept();
    expect(env.writes[0].map_recipe).toMatchObject({ printed: ["Ashby"], painted: { left: ["Mill Lane"] } });
  });

  it("never offers an unmarked result", async () => {
    env.invoke.mockResolvedValue({ data: { image_b64: PNG }, error: null });
    const { paint } = await painted();
    expect(paint.phase.value).toBe("idle");
    expect(paint.resultUrl.value).toBeNull();
    expect(paint.error.value).toContain("AI label");
  });

  it("shows the edge function's refusal", async () => {
    env.invoke.mockResolvedValue({ data: null, error: new Error("Not enough credits") });
    const { paint } = await painted();
    expect(paint.error.value).toBe("Not enough credits");
    expect(paint.phase.value).toBe("idle");
  });

  it("ignores a second start while one is painting, so it is charged once", async () => {
    const { paint } = host();
    await Promise.all([paint.start("painted", "", true), paint.start("painted", "", true)]);
    expect(env.invoke).toHaveBeenCalledTimes(1);
  });

  it("does not spend the other campaign's credits", async () => {
    env.campaign = "other";
    const { paint } = await painted();
    expect(env.invoke).not.toHaveBeenCalled();
    expect(paint.error.value).toContain("campaign");
  });

  it("charges nothing when the DM has left before the picture is asked for", async () => {
    const { paint, scope } = host();
    env.plates.mockImplementation(async () => (scope.stop(), { bare: new Blob(), lettering: new Blob(), printed: [] }));
    await paint.start("painted", "", true);
    expect(env.invoke).not.toHaveBeenCalled();
  });

  it("keeps the first painting when a second try fails", async () => {
    // Bug: a paid picture thrown away before its replacement exists.
    const { paint } = await painted();
    env.invoke.mockResolvedValue({ data: null, error: new Error("down") });
    await paint.start("painted", "", true);
    expect(paint.phase.value).toBe("checking");
    expect(paint.resultUrl.value).toBe("blob:1");
    expect(env.revoked).toEqual([]);
  });

  it("frees the old address for a new painting, and on discard", async () => {
    const { paint } = await painted();
    const first = paint.resultUrl.value;
    await paint.start("painted", "", true);
    // The earlier painting stays; only the drawn sheet it was compared with is replaced.
    expect(env.revoked).not.toContain(first);
    expect(env.revoked).toHaveLength(1);
    const second = paint.resultUrl.value;
    const drawn = paint.drawnUrl.value;
    paint.discard();
    expect(env.revoked).toEqual(expect.arrayContaining([first, second, drawn]));
    expect(paint.phase.value).toBe("idle");
  });
});

describe("usePaintMap accept", () => {
  it("writes the picture with a new stamp, the plan it was painted from and the printed names", async () => {
    const { paint } = await painted();
    expect(await paint.accept()).toBe(true);
    expect(env.writes[0]).toMatchObject({
      map_url: "https://x/new.webp",
      map_recipe: { keptAs: "new.webp", keptView: recipe.keptView, printed: ["Ashby"], painted: { plan: planKey(parseMapRecipe(recipe)!, { units: "feet", title: "Ashby" }), look: "chart" } },
    });
    expect(env.log).toHaveBeenCalledWith(expect.objectContaining({ kind: "map", targetColumn: "map_url", imageUrl: "https://x/new.webp" }));
    expect(env.release).not.toHaveBeenCalled();
    expect(paint.phase.value).toBe("idle");
    expect(env.revoked).toHaveLength(2);
    // Bug: a write over a row another tab changed between the read and the write.
    expect(env.eqs).toContainEqual(["updated_at", "t1"]);
  });

  it("refuses a row that changed, releases its upload and keeps the painting", async () => {
    const { paint } = await painted();
    // What the database leaves behind a picture uploaded over a rolled map.
    env.row = { ...env.row, map_url: "theirs", map_recipe: null };
    expect(await paint.accept()).toBe(false);
    expect(env.writes).toHaveLength(0);
    expect(env.release).toHaveBeenCalledWith("https://x/new.webp");
    expect(paint.phase.value).toBe("checking");
    expect(paint.error.value).toContain("Save it as a file");
  });

  it("accepts over a pin added elsewhere (bug: the paid painting can never be saved)", async () => {
    const { paint } = await painted();
    env.row = { ...env.row, map_pins: [{ location_id: "c", x: 0.5, y: 0.5 }] };
    expect(await paint.accept()).toBe(true);
    expect(env.writes[0]).not.toHaveProperty("map_pins");
  });

  it("can be accepted again after a failed write", async () => {
    const { paint } = await painted();
    env.updates = [{ data: null, error: new Error("offline") }, { data: [{ id: "p" }], error: null }];
    expect(await paint.accept()).toBe(false);
    expect(paint.phase.value).toBe("checking");
    expect(await paint.accept()).toBe(true);
    expect(env.invoke).toHaveBeenCalledTimes(1);
  });

  it("counts a write whose reply was lost as saved", async () => {
    // Bug: every later try refused as "changed elsewhere" over the DM's own painting.
    const { paint } = await painted();
    env.updates = [{ data: null, error: new Error("lost") }];
    await paint.accept();
    env.row = { ...env.row, map_url: "https://x/new.webp" };
    expect(await paint.accept()).toBe(true);
    expect(env.writes).toHaveLength(1);
  });
});

describe("usePaintMap backToDrawn", () => {
  const kept = { ...recipe, painted: { plan: "abc", look: "chart" } };

  it("stores the drawn map with no painting in the recipe, without charging", async () => {
    env.row = { ...place({ map_recipe: kept }), updated_at: "t1" };
    const { paint } = host(place({ map_recipe: kept }));
    expect(await paint.backToDrawn()).toBe(true);
    expect(env.writes[0].map_url).toBe("https://x/drawn.webp");
    expect(env.writes[0].map_recipe).not.toHaveProperty("painted");
    expect(env.writes[0].map_recipe).toMatchObject({ keptAs: "drawn.webp", printed: ["Ashby"] });
    expect(env.invoke).not.toHaveBeenCalled();
  });

  it("releases the upload when it cannot be written", async () => {
    env.row = { ...place({ map_recipe: kept }), updated_at: "t1" };
    env.updates = [{ data: null, error: new Error("denied") }];
    const { paint } = host(place({ map_recipe: kept }));
    expect(await paint.backToDrawn()).toBe(false);
    expect(env.release).toHaveBeenCalledWith("https://x/drawn.webp");
    expect(paint.error.value).toBe("denied");
    expect(paint.phase.value).toBe("idle");
  });
});

describe("usePaintMap never charges for what cannot be saved", () => {
  it.each([{ map_url: "theirs" }, { name: "Oakford" }, { is_battle_map: true }])(
    "asks for no painting when the row already differs by %j (bug: paid, and then unsavable)",
    async (change) => {
      env.row = { ...env.row, ...change };
      const { paint } = await painted();
      expect(env.invoke).not.toHaveBeenCalled();
      expect(paint.phase.value).toBe("idle");
      expect(paint.error.value).toContain("Nothing was charged.");
    },
  );

  it("charges no second time after the place changed under a held painting", async () => {
    const { paint } = await painted();
    env.row = { ...env.row, name: "Oakford" };
    await paint.start("painted", "", true);
    expect(env.invoke).toHaveBeenCalledTimes(1);
    expect(paint.takeLooks.value).toHaveLength(1);
    expect(paint.phase.value).toBe("checking");
  });

  it("accepts over a later row that still draws the same sheet in the same frame (bug: a paid painting refused for nothing)", async () => {
    const { paint } = await painted();
    env.row = { ...env.row, map_url: "https://x/kept-again.webp", map_motion: { kind: "video" }, updated_at: "t2" };
    expect(await paint.accept()).toBe(true);
    expect(env.eqs).toContainEqual(["updated_at", "t2"]);
  });

  it("strands a painting whose sheet is gone, and saves it as a file (bug: a dead end with a paid picture)", async () => {
    const { paint } = await painted();
    env.row = { ...env.row, map_url: "theirs", map_recipe: null };
    expect(await paint.accept()).toBe(false);
    expect(paint.stranded.value).toBe(true);
    expect(paint.saved.value).toBe(false);
    paint.saveFile();
    expect(env.download).toHaveBeenCalledWith(expect.any(Blob), "Ashby painting.webp");
    expect(paint.saved.value).toBe(true);
  });
});

describe("usePaintMap keeps every try", () => {
  it("holds the earlier painting beside the new one and accepts the one on show (bug: a paid painting vanishes on Try again)", async () => {
    const { paint } = await painted();
    env.uploadPainting.mockClear();
    await paint.start("painted", "", true);
    expect(paint.takeLooks.value).toHaveLength(2);
    expect(paint.chosen.value).toBe(1);
    paint.chosen.value = 0;
    const first = paint.resultUrl.value;
    expect(env.revoked).not.toContain(first);
    await paint.accept();
    expect(paint.phase.value).toBe("idle");
  });

  it("paints the next try in the look and words it is given (bug: Try again repeats the first)", async () => {
    const { paint } = await painted();
    await paint.start("watercolour", "  first frost ", true);
    expect(env.invoke.mock.lastCall?.[1].body).toMatchObject({ preset_id: "watercolour", prompt_suffix: "first frost" });
    expect(paint.takeLooks.value).toEqual(["chart", "watercolour"]);
  });

  it("compares against the map drawn afresh, not the place's picture (bug: Drawn shows the old painting)", async () => {
    const { paint } = await painted();
    expect(env.drawn).toHaveBeenCalled();
    expect(paint.drawnUrl.value).toMatch(/^blob:/);
  });

  it("does nothing on accept, a new try or discard at the wrong moment (bug: a second charge, or a paid painting dropped)", async () => {
    const { paint } = host();
    expect(await paint.accept()).toBe(false);
    expect(env.invoke).not.toHaveBeenCalled();

    let answer!: (value: unknown) => void;
    await paint.start("chart", "", true);
    env.invoke.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const trying = paint.start("painted", "", true);
    await vi.waitFor(() => expect(env.invoke).toHaveBeenCalledTimes(2));
    await paint.start("painted", "", true);
    paint.discard();
    expect(await paint.accept()).toBe(false);
    expect(env.invoke).toHaveBeenCalledTimes(2);
    expect(paint.takeLooks.value).toHaveLength(1);
    answer({ data: { image_b64: marked() }, error: null });
    await trying;
    expect(paint.takeLooks.value).toHaveLength(2);
  });
});
