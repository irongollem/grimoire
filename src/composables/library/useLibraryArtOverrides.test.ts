import { mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const session = vi.hoisted(() => ({ user: { id: "me" } as { id: string } | null, isAppAdmin: false, libraryWrites: [] as unknown[] }));

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => session.user }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isAppAdmin() { return session.isAppAdmin; } }) }));
vi.mock("./writeCanonicalLibraryArt", async () => {
  const actual = await vi.importActual<typeof import("./writeCanonicalLibraryArt")>("./writeCanonicalLibraryArt");
  return { ...actual, writeCanonicalLibraryArt: async (_config: unknown, entry: unknown) => void session.libraryWrites.push(entry) };
});

import { fetchArtOverrideEntries, fetchArtOverrideEntry, useUpsertLibraryArtOverride } from "./useLibraryArtOverrides";

const override = (kind: string, entry_id: string, user_id: string, over: Record<string, unknown> = {}) => ({
  kind,
  entry_id,
  user_id,
  image_url: null,
  cutout_url: null,
  portrait_focal_point: null,
  ...over,
});

beforeEach(() => {
  fake.reset();
  session.user = { id: "me" };
  session.isAppAdmin = false;
  session.libraryWrites = [];
});

describe("reading my art overrides", () => {
  it("never takes another account's override or another kind's with the same id", async () => {
    // Fails on a read without the kind filter (a spell shares an id with a monster) or without the user filter (RLS is a ceiling, not a filter).
    fake.seed("library_art_overrides", [
      override("monster", "wolf", "me", { image_url: "my-wolf.webp" }),
      override("spell", "wolf", "me", { image_url: "my-spell.webp" }),
      override("monster", "wolf", "someone-else", { image_url: "theirs.webp" }),
    ]);
    expect((await fetchArtOverrideEntry("monster", "wolf"))?.image_url).toBe("my-wolf.webp");
    expect((await fetchArtOverrideEntry("spell", "wolf"))?.image_url).toBe("my-spell.webp");
    expect((await fetchArtOverrideEntries("monster", ["wolf"])).wolf?.image_url).toBe("my-wolf.webp");
  });

  it("keeps a null field null, so the library row's value shows through per field", async () => {
    fake.seed("library_art_overrides", [override("monster", "wolf", "me", { cutout_url: "cut.webp" })]);
    expect(await fetchArtOverrideEntry("monster", "wolf")).toEqual({ image_url: null, cutout_url: "cut.webp", portrait_focal_point: null });
  });

  it("reads a long list in parts, so its ids still fit in a URL, and returns all of them", async () => {
    // Fails on one request for the whole list: 326 stored monsters got a 400, and the DM's own pictures did not show.
    const ids = Array.from({ length: 326 }, (_, i) => `monster_${i}`);
    fake.seed("library_art_overrides", ids.map((id) => override("monster", id, "me", { image_url: `${id}.webp` })));
    expect(Object.keys(await fetchArtOverrideEntries("monster", ids))).toHaveLength(326);
    expect(fake.calls).toHaveLength(4);
  });

  it("asks for nothing when no entry is named or nobody is signed in, and a failed read is an error", async () => {
    expect(await fetchArtOverrideEntries("monster", [])).toEqual({});
    session.user = null;
    expect(await fetchArtOverrideEntries("monster", ["wolf"])).toEqual({});
    expect(fake.calls).toEqual([]);
    session.user = { id: "me" };
    fake.failNext("library_art_overrides", { message: "denied" });
    await expect(fetchArtOverrideEntry("monster", "wolf")).rejects.toMatchObject({ message: "denied" });
  });
});

describe("saving art", () => {
  function mutation(kind: "monster" | "spell") {
    let out!: ReturnType<typeof useUpsertLibraryArtOverride>;
    mount(
      defineComponent({ setup() { out = useUpsertLibraryArtOverride(kind); return () => null; } }),
      { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } },
    );
    return out;
  }

  it("a DM's edit is their own override of that kind, replacing their earlier one and nobody else's", async () => {
    // Fails if the conflict target drops `kind` (a spell edit would overwrite the monster's override) or the user.
    fake.seed("library_art_overrides", [
      override("spell", "wolf", "me", { image_url: "spell.webp" }),
      override("monster", "wolf", "someone-else", { image_url: "theirs.webp" }),
      override("monster", "wolf", "me", { image_url: "old.webp" }),
    ]);
    await mutation("monster").mutateAsync({ entry_id: "wolf", image_url: "new.webp" });
    const rows = fake.rows("library_art_overrides");
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.user_id === "me" && r.kind === "monster")).toMatchObject({ image_url: "new.webp" });
    expect(rows.find((r) => r.user_id === "me" && r.kind === "spell")).toMatchObject({ image_url: "spell.webp" });
    expect(rows.find((r) => r.user_id === "someone-else")).toMatchObject({ image_url: "theirs.webp" });
    expect(session.libraryWrites).toEqual([]);
  });

  it("an admin's edit goes to the library row and writes no override here", async () => {
    session.isAppAdmin = true;
    await mutation("spell").mutateAsync({ entry_id: "fireball", image_url: "lib.webp" });
    expect(session.libraryWrites).toEqual([{ entry_id: "fireball", image_url: "lib.webp" }]);
    expect(fake.rows("library_art_overrides")).toEqual([]);
  });
});
