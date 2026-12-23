import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetKeptPictures } from "@/mapwright/lib/place/pictureStore";
import { forgetKeptTowns, KEPT_TOWNS, keepTown, readTown, townTicket } from "@/mapwright/lib/place/townStore";
import { testTown } from "@/mapwright/lib/ink/testTown";

let stores: Map<string, Map<string, Blob>>;
const open = async (name: string) => {
  const entries = stores.get(name) ?? new Map<string, Blob>();
  stores.set(name, entries);
  return {
    match: async (at: string) => {
      const body = entries.get(at);
      return body ? new Response(body) : undefined;
    },
    put: async (at: string, response: Response) => {
      const body = await response.blob();
      entries.delete(at);
      entries.set(at, body);
    },
    keys: async () => [...entries.keys()],
    delete: async (at: string) => entries.delete(at),
  };
};
const device = { open, delete: async (name: string) => stores.delete(name) };
const towns = () => stores.get("grimoire-mapwright-towns") ?? new Map<string, Blob>();

const model = testTown();
const keep = async (key: string) => keepTown(key, model, await townTicket());

beforeEach(() => {
  stores = new Map();
  vi.stubGlobal("caches", device);
  vi.stubGlobal("__BUILD_ID__", "a1");
});
afterEach(() => vi.unstubAllGlobals());

describe("grown towns kept on the device", () => {
  it("gives a town back for the same recipe only, and not to another build", async () => {
    // Bug: another recipe's town under this window, or an old generator's town after a deploy.
    await keep("town-a");
    expect(await readTown("town-a")).toEqual(JSON.parse(JSON.stringify(model)));
    expect(await readTown("town-b")).toBeNull();
    vi.stubGlobal("__BUILD_ID__", "b2");
    expect(await readTown("town-a")).toBeNull();
  });

  it("keeps nothing in a development build", async () => {
    // Bug: an edited generator still draws yesterday's town.
    vi.stubGlobal("__BUILD_ID__", "dev");
    await keep("town-a");
    expect(towns().size).toBe(0);
  });

  it("lets the oldest go at the cap", async () => {
    // Bug: a phone fills with every town ever grown.
    for (let i = 0; i <= KEPT_TOWNS; i++) await keep(`t${i}`);
    expect(towns().size).toBe(KEPT_TOWNS);
    expect(await readTown("t0")).toBeNull();
    expect(await readTown("t1")).not.toBeNull();
  });

  it("drops every town at sign-out, along with the pictures", async () => {
    // Bug: the next account finds the last DM's town.
    await keep("town-a");
    await forgetKeptPictures();
    expect(await readTown("town-a")).toBeNull();
  });

  it("does not keep a town whose growing began before a sign-out", async () => {
    // Bug: a DM's town waits for the next account.
    const ticket = await townTicket();
    await forgetKeptTowns();
    await keepTown("town-a", model, ticket);
    expect(towns().size).toBe(0);
    await keep("town-b");
    expect(towns().size).toBe(1);
  });

  it("takes a town back when the sign-out lands while it is being written", async () => {
    // Bug: a put that lands after the clear leaves the town behind.
    const ticket = await townTicket();
    vi.stubGlobal("caches", {
      ...device,
      open: async (name: string) => {
        const cache = await open(name);
        if (name !== "grimoire-mapwright-towns") return cache;
        return {
          ...cache,
          put: async (at: string, response: Response) => {
            await forgetKeptTowns();
            await (await open(name)).put(at, response);
          },
        };
      },
    });
    await keepTown("town-a", model, ticket);
    expect(towns().size).toBe(0);
  });

  it("counts a sign-out before deleting (bug: a town put right after the delete stays for the next account)", async () => {
    const ticket = await townTicket();
    // The worker's put lands the moment the cache is gone.
    vi.stubGlobal("caches", {
      ...device,
      delete: async (name: string) => {
        const gone = await device.delete(name);
        await keepTown("town-a", model, ticket);
        return gone;
      },
    });
    await forgetKeptTowns();
    expect(towns().size).toBe(0);
  });

  it("is a miss, not an error, where the device refuses storage", async () => {
    // Bug: a private window with storage blocked fails the map.
    vi.stubGlobal("caches", { open: async () => Promise.reject(new Error("SecurityError")), delete: async () => false });
    await expect(keep("town-a")).resolves.toBeUndefined();
    await expect(forgetKeptTowns()).resolves.toBeUndefined();
    expect(await townTicket()).toBeNull();
    expect(await readTown("town-a")).toBeNull();
  });

  it("treats a body it cannot read as a miss and drops it", async () => {
    // Bug: one half-written entry fails that map on every reopen.
    await keep("town-a");
    const [at] = towns().keys();
    towns().set(at, new Blob(["not gzip"]));
    expect(await readTown("town-a")).toBeNull();
    expect(towns().size).toBe(0);
  });
});
