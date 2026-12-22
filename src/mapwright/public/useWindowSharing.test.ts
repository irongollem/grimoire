// @vitest-environment happy-dom
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, effectScope, type EffectScope } from "vue";
import { allLocationsQuery } from "@/composables/locations/useLocations";
import { forgetWindowAttempts, useWindowSharing } from "@/mapwright/public/useWindowSharing";

const mocks = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null, render: vi.fn(), upload: vi.fn(), release: vi.fn(), toast: vi.fn(), report: vi.fn() }));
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

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => mocks.user }));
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
  mocks.user = { id: "u1" };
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

  it("publishes a window shared again after being unshared while drawn (bug: a cancelled attempt counts as tried)", async () => {
    mocks.upload.mockImplementationOnce(async () => {
      await change("quay", { is_map_shared: false });
      return "https://cdn/quay.webp";
    });
    mount();
    await settle();
    await ring();
    await change("quay", { is_map_shared: true });
    await ring();
    expect(stored().shared).toMatchObject({ window });
  });

  it("stops drawing a window whose write matches no row twice (bug: drawn and released again on every change)", async () => {
    mocks.upload.mockImplementation(async () => {
      await change("quay", { is_map_shared: false });
      return "https://cdn/quay.webp";
    });
    // Shared again after the write and before anything reads the row, so it never leaves the list.
    mocks.release.mockImplementation(() => change("quay", { is_map_shared: true }));
    mount();
    await settle();
    for (const unit of ["ft", "m", "km"]) {
      await change("quay", { map_scale: { unit } });
      await ring();
    }
    expect(mocks.render).toHaveBeenCalledTimes(2);
  });

  it("tries a failed upload again on the next visit, on sharing again and back online, saying so once (bug: no map until a reload, or a toast each time)", async () => {
    mocks.upload.mockResolvedValue(null);
    mount();
    await settle();
    // A change that alters nothing about the picture.
    await change("quay", { map_scale: { unit: "ft" } });
    await ring();
    expect(mocks.render).toHaveBeenCalledTimes(1);

    scope.stop();
    mount();
    await settle();
    expect(mocks.render).toHaveBeenCalledTimes(2);

    await change("quay", { is_map_shared: false });
    await ring();
    await change("quay", { is_map_shared: true });
    await ring();
    expect(mocks.render).toHaveBeenCalledTimes(3);

    globalThis.dispatchEvent(new Event("online"));
    await settle();
    expect(mocks.render).toHaveBeenCalledTimes(4);
    expect(mocks.toast).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["signed out", null],
    ["another account", { id: "u2" }],
  ])("stops when %s while drawing, queued windows too (bug: an upload into the next account's folder)", async (_, user) => {
    const first = holdRender();
    fake.seed("locations", [quay({ id: "zed", name: "Zed" })]);
    mount();
    await settle();
    mocks.user = user;
    first.letGo();
    await settle();
    expect(mocks.render).toHaveBeenCalledTimes(1);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(published()).toEqual([]);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it.each([
    ["the upload lands", "https://cdn/quay.webp"],
    ["the upload fails", null],
  ])("neither writes nor toasts when signed out during the upload and %s (bug: a write or a toast after sign-out)", async (_, url) => {
    mocks.upload.mockImplementation(async () => {
      mocks.user = null;
      return url;
    });
    mount();
    await settle();
    expect(published()).toEqual([]);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it("says nothing when the drawing fails after sign-out (bug: a toast on the sign-in screen)", async () => {
    mocks.render.mockImplementation(async () => {
      mocks.user = null;
      throw new Error("gone");
    });
    mount();
    await settle();
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it("leaves a window with its own map alone (bug: a picture players never see is drawn and stored)", async () => {
    fake.seed("locations", [quay({ map_url: "https://cdn/own.webp" })]);
    fake.reset();
    fake.seed("locations", [town, quay({ map_url: "https://cdn/own.webp" })]);
    mount();
    await settle();
    expect(mocks.render).not.toHaveBeenCalled();
  });

  it("publishes only the active campaign's windows (bug: another campaign's window drawn from this one's places)", async () => {
    fake.seed("locations", [quay({ id: "far", campaign_id: "other", name: "Far" })]);
    mount();
    await settle();
    expect(mocks.render.mock.calls.map((call) => call[0].name)).toEqual(["Quay"]);
  });

  const key = {
    windows: ["locations", "c", "shared-windows"],
    places: () => allLocationsQuery("c").queryKey,
    hosts: ["locations", "window-hosts", "town"],
  };
  const move = () => change("quay", { map_recipe: { maker: "window", window: { ...window, cx: 50 } } });
  it.each(["windows", "places", "hosts"] as const)(
    "publishes nothing while the %s read has failed (bug: a picture decided from a stale cache)",
    async (failing) => {
      mount();
      await settle();
      const keyOf = () => (failing === "places" ? key.places() : key[failing]);
      fake.failNext("locations", { message: "offline" });
      await client.invalidateQueries({ queryKey: keyOf(), exact: true });
      await settle();
      expect(client.getQueryState(keyOf())?.status).toBe("error");

      // A change the other reads bring, which alone would ask for a new picture.
      if (failing === "windows") {
        fake.seed("locations", [{ id: "den", campaign_id: "c", parent_id: "town", name: "Fish Street" }]);
        await client.invalidateQueries({ queryKey: key.places(), exact: true });
      } else {
        await move();
        await client.invalidateQueries({ queryKey: key.windows, exact: true });
      }
      await settle();
      expect(mocks.render).toHaveBeenCalledTimes(1);
    },
  );

  it("queues a waiting window once however often the data changes (bug: the queue grows with every ring)", async () => {
    const first = holdRender();
    // Quay's upload fails, so no write of its own brings another change while Zed is drawn.
    mocks.upload.mockResolvedValueOnce(null);
    fake.seed("locations", [quay({ id: "zed", name: "Zed" })]);
    mount();
    await settle();
    for (const unit of ["ft", "mi"]) {
      await change("zed", { map_scale: { unit } });
      await ring();
    }
    const before = fake.calls.length;
    first.letGo();
    await settle();
    // Each queued job begins by reading its own window.
    const reads = fake.calls.slice(before).filter((call) => call.op === "select" && call.filters.some((f) => f.column === "id" && f.value === "zed"));
    expect(reads).toHaveLength(1);
  });
});
