import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, effectScope, type EffectScope } from "vue";
import { forgetWindowAttempts, useWindowSharing } from "@/mapwright/public/useWindowSharing";

const mocks = vi.hoisted(() => ({ render: vi.fn(), upload: vi.fn(), release: vi.fn(), toast: vi.fn(), report: vi.fn() }));
const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
// The fake's `contains` knows arrays only; the app asks it of a jsonb object.
type Filterable = { filter(op: string, column: string, value: unknown, test: (row: Record<string, unknown>) => boolean): unknown };
const holds = (have: unknown, want: unknown): boolean =>
  typeof want === "object" && want !== null
    ? typeof have === "object" && have !== null && Object.entries(want).every(([k, v]) => holds((have as Record<string, unknown>)[k], v))
    : have === want;
const from = fake.client.from.bind(fake.client);
fake.client.from = ((table: string) => {
  const query = from(table);
  return Object.assign(query, {
    contains: (column: string, value: object) =>
      (query as unknown as Filterable).filter("contains", column, value, (row) => holds(row[column], value)),
  });
}) as typeof fake.client.from;

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ activeCampaignId: "c", activeCampaign: { id: "c", user_id: "u1" } }) }));
vi.mock("@/mapwright/public/windowPicture", () => ({ renderWindow: mocks.render, drawWindow: vi.fn() }));
vi.mock("@/composables/useImageUpload", async () => {
  const { ref } = await import("vue");
  return { useImageUpload: () => ({ upload: mocks.upload, uploadError: ref("Upload failed") }) };
});
vi.mock("@/lib/storage", async (original) => ({ ...(await original<typeof import("@/lib/storage")>()), releaseStoredUrl: mocks.release }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ error: mocks.toast, fromError: (e: Error) => e.message }) }));
vi.mock("@/lib/observability/sentry", () => ({ reportHandledError: mocks.report }));

const window = { cx: 0, cy: 0, width: 200 };
const town = {
  id: "town", campaign_id: "c", parent_id: null, location_type: "town", name: "Harmere", map_url: "https://cdn/h-1.webp", map_scale: null, map_pins: [],
  map_recipe: { maker: "town", hand: "quill", paint: "flat", town: { seed: 1 }, keptView: { cx: 0, cy: 0, width: 1000 } },
};
const quay = (more: Record<string, unknown> = {}) => ({
  id: "quay", campaign_id: "c", parent_id: "town", location_type: "district", name: "Quay", map_scale: null, is_map_shared: true,
  map_recipe: { maker: "window", window }, ...more,
});

const stored = () => fake.rows("locations").find((row) => row.id === "quay")!.map_recipe as { shared?: Record<string, unknown> };
const published = () => fake.calls.filter((call) => call.op === "update" && !!(call.payload as { map_recipe?: { shared?: unknown } }).map_recipe?.shared);
/** A change made elsewhere. */
const change = async (id: string, values: Record<string, unknown>) => {
  await fake.client.from("locations").update(values).eq("id", id);
};
/** A drawing held until let go. */
function holdRender() {
  const held = { letGo: () => {} };
  mocks.render.mockImplementationOnce(
    () => new Promise((resolve) => (held.letGo = () => resolve({ png: new Blob(["x"]), printed: [] }))),
  );
  return held;
}

let scope: EffectScope;
let client: QueryClient;
function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const app = createApp({});
  app.use(VueQueryPlugin, { queryClient: client });
  scope = effectScope();
  app.runWithContext(() => scope.run(() => useWindowSharing()));
}
async function settle() {
  for (let i = 0; i < 10; i++) {
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
/** What the campaign's doorbell does after any change. */
async function ring() {
  await client.invalidateQueries({ queryKey: ["locations"] });
  await settle();
}

beforeEach(() => {
  forgetWindowAttempts();
  fake.reset();
  fake.seed("locations", [town, quay()]);
  mocks.render.mockReset().mockResolvedValue({ png: new Blob(["x"]), printed: ["Fish Street"] });
  mocks.upload.mockReset().mockResolvedValue("https://cdn/quay.webp");
  mocks.release.mockReset().mockResolvedValue("deleted");
  mocks.toast.mockReset();
  mocks.report.mockReset();
});
afterEach(() => scope.stop());

describe("useWindowSharing", () => {
  it("publishes a shared window that has no stamp (bug: existing shared windows never start working)", async () => {
    mount();
    await settle();
    expect(stored().shared).toMatchObject({
      url: "https://cdn/quay.webp", host: "h-1.webp", window, name: "Quay", sentence: "District", printed: ["Fish Street"],
    });
    expect(mocks.render).toHaveBeenCalledTimes(1);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("leaves unshared and current windows alone (bug: an unshared map is uploaded, or every visit uploads again)", async () => {
    mount();
    await settle();
    const before = stored();
    scope.stop();
    forgetWindowAttempts();
    mocks.render.mockClear();
    fake.reset();
    fake.seed("locations", [town, quay({ map_recipe: before }), quay({ id: "hill", name: "Hill", is_map_shared: false })]);
    mount();
    await settle();
    expect(mocks.render).not.toHaveBeenCalled();
  });

  it("releases the upload when the write finds no row (bug: a picture nothing names stays stored)", async () => {
    mocks.upload.mockImplementation(async () => {
      await change("quay", { is_map_shared: false });
      return "https://cdn/quay.webp";
    });
    mount();
    await settle();
    expect(stored().shared).toBeUndefined();
    expect(mocks.release).toHaveBeenCalledWith("https://cdn/quay.webp");
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it("does not stamp a window that moved while it was drawn (bug: the old frame's picture overwrites the new window)", async () => {
    const moved = { maker: "window", window: { ...window, cx: 50 } };
    mocks.upload.mockImplementationOnce(async () => {
      await change("quay", { map_recipe: moved });
      return "https://cdn/quay.webp";
    });
    mount();
    await settle();
    expect(stored()).toEqual(moved);
    expect(mocks.release).toHaveBeenCalledWith("https://cdn/quay.webp");
  });

  it("releases the upload and says so when the write fails (bug: a silent failure and a stored orphan)", async () => {
    mocks.upload.mockImplementation(async () => {
      fake.failNext("locations", { message: "refused", code: "42501" });
      return "https://cdn/quay.webp";
    });
    mount();
    await settle();
    expect(mocks.release).toHaveBeenCalledWith("https://cdn/quay.webp");
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining("Quay"));
  });

  it("writes nothing and does not loop when the upload fails (bug: a failure redraws on every change)", async () => {
    mocks.upload.mockResolvedValue(null);
    mount();
    await settle();
    await ring();
    expect(published()).toEqual([]);
    expect(mocks.render).toHaveBeenCalledTimes(1);
    expect(mocks.toast).toHaveBeenCalledTimes(1);
    expect(mocks.report).toHaveBeenCalledTimes(1);
  });

  it("does not republish a stamp that disagrees after its own publish (bug: two builds upload in turns for ever)", async () => {
    fake.seed("locations", [{ id: "den", campaign_id: "c", parent_id: "town", name: "Den" }]);
    // A picture that letters a hidden name is never current.
    mocks.render.mockResolvedValue({ png: new Blob(["x"]), printed: ["Den"] });
    mount();
    await settle();
    await ring();
    await ring();
    expect(stored().shared).toBeDefined();
    expect(mocks.render).toHaveBeenCalledTimes(1);
  });

  it("publishes again after the ancestor's map is kept anew (bug: players lose the map until a restart)", async () => {
    mount();
    await settle();
    await change("town", { map_url: "https://cdn/h-2.webp" });
    await ring();
    expect(stored().shared).toMatchObject({ host: "h-2.webp" });
  });

  it("publishes a window that was moved and put back (bug: a state tried earlier is never drawn again)", async () => {
    mount();
    await settle();
    await change("quay", { map_recipe: { maker: "window", window: { ...window, cx: 50 } } });
    await ring();
    await change("quay", { map_recipe: { maker: "window", window } });
    await ring();
    expect(mocks.render).toHaveBeenCalledTimes(3);
    expect(stored().shared).toMatchObject({ window });
  });

  it("does not letter a place made just before publishing (bug: a hidden place is named to players from a stale list)", async () => {
    const first = holdRender();
    // Quay's upload fails, so nothing refreshes the cache before Zed is drawn.
    mocks.upload.mockResolvedValueOnce(null);
    fake.seed("locations", [quay({ id: "zed", name: "Zed" })]);
    mount();
    await settle();
    fake.seed("locations", [{ id: "den", campaign_id: "c", parent_id: "town", name: "Den" }]);
    first.letGo();
    await settle();
    expect(mocks.render.mock.calls[1][0]).toMatchObject({ name: "Zed", unlettered: expect.arrayContaining(["Den"]) });
  });

  it("draws nothing when the fresh read fails (bug: a picture lettered from a list that could not be read)", async () => {
    const first = holdRender();
    mocks.upload.mockResolvedValueOnce(null);
    fake.seed("locations", [quay({ id: "zed", name: "Zed" })]);
    mount();
    await settle();
    // The window is read again, then the list of places fails.
    fake.failNext("locations", { message: "offline" }, { after: 1 });
    first.letGo();
    await settle();
    expect(mocks.render).toHaveBeenCalledTimes(1);
    expect(mocks.report).toHaveBeenCalledWith(expect.anything(), "mapwright:publish-window-read");
  });
});
