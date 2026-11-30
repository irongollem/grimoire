import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, ref } from "vue";
import type { Background } from "@/types/background.types";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
const scope_ = vi.hoisted(() => ({
  saved: [] as { kind: string; groups: unknown[][]; scope: unknown; ownIds: string[]; options: unknown }[],
  /** Each delete of feature rows, with what the backgrounds table listed at that moment. */
  deleted: [] as { ids: string[]; listed: unknown[] }[],
}));
const scope = vi.hoisted(() => ({ ruleset: "2014" as "2014" | "2024", slugs: ["srd-2014"] as string[] | null, deleted: [] as unknown[] }));

vi.mock("@/lib/supabase", () => ({ supabase: fake.client, getCurrentUser: () => ({ id: "u1" }) }));
vi.mock("@/composables/features/saveFeatureRows", () => ({
  saveFeatureRows: async (kind: string, groups: unknown[][], scope: unknown, ownIds: Set<string>, options: { created?: string[] } = {}) => {
    scope_.saved.push({ kind, groups, scope, ownIds: [...ownIds], options });
    const ids = groups.map((g) => g.map((_d, i) => `row-${scope_.saved.length}-${i}`));
    options.created?.push(...ids.flat());
    return ids;
  },
  deleteFeatureRows: async (ids: string[]) => {
    scope_.deleted.push({ ids: [...ids], listed: fake.rows("backgrounds").map((r) => r.features) });
  },
}));
vi.mock("@/lib/storage", () => ({ deleteUnreferencedByPublicUrl: async (arg: unknown) => void scope.deleted.push(arg) }));
vi.mock("@/composables/rules/useRuleset", () => ({
  useRuleset: () => ({ ruleset: { get value() { return scope.ruleset; } } }),
}));
vi.mock("@/composables/library/useEnabledSources", () => ({
  useLibrarySourceSlugs: () => ({ slugs: { get value() { return scope.slugs; } }, isLoading: ref(false) }),
}));

import {
  backgroundFromLibraryRow,
  isLibraryBackground,
  useBackgrounds,
  useBackgroundsByIds,
  useCreateBackground,
  useDeleteBackground,
  useUpdateBackground,
} from "./useBackgrounds";

function row(overrides: Partial<Omit<Background, "user_id">>): Omit<Background, "user_id"> {
  return {
    id: "srd_srd_2014_acolyte",
    name: "Acolyte",
    description: null,
    skill_proficiencies: [],
    tool_proficiencies: [],
    languages: [],
    equipment: null,
    features: {},
    asi_ability_trio: null,
    origin_feat: null,
    origin_feat_unresolved: null,
    suggested_characteristics: null,
    tags: [],
    source: "srd-2014",
    image_url: null,
    focal_point: null,
    created_at: "2026-10-05T00:00:00Z",
    updated_at: "2026-10-05T00:00:00Z",
    source_document_key: "srd-2014",
    source_record_key: "srd-2014_acolyte",
    ...overrides,
  } as Omit<Background, "user_id">;
}

describe("isLibraryBackground", () => {
  it("is true for a library slug and false for a custom uuid", () => {
    expect(isLibraryBackground({ id: "srd_srd_2014_acolyte" })).toBe(true);
    expect(isLibraryBackground({ id: "97300000-0000-4000-8000-0000000000b1" })).toBe(false);
  });
});

describe("backgroundFromLibraryRow", () => {
  it("gives a library row no owner", () => {
    expect(backgroundFromLibraryRow(row({})).user_id).toBe("");
  });
});

const UUID_A = "97300000-0000-4000-8000-0000000000b1";
const UUID_B = "97300000-0000-4000-8000-0000000000b2";

function run<T>(setup: () => T): T {
  let out!: T;
  mount(
    defineComponent({ setup() { out = setup(); return () => null; } }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]] } },
  );
  return out;
}

const libRow = (over: Partial<Omit<Background, "user_id">>, ruleset: "2014" | "2024") => ({ ...row(over), ruleset });
const custom = (id: string, name: string, over: Record<string, unknown> = {}) => ({ ...row({ id, name, source: null, source_document_key: null, source_record_key: null }), user_id: "u1", ...over });

describe("the backgrounds on offer", () => {
  beforeEach(() => {
    fake.reset();
    scope.ruleset = "2014";
    scope.slugs = ["srd-2014"];
    scope.deleted = [];
  });

  it("lists the library's backgrounds from the enabled books in this edition, with the user's own, by name", async () => {
    fake.seed("library_backgrounds", [
      libRow({ id: "srd_srd_2014_sage", name: "Sage", source: "srd-2014" }, "2014"),
      libRow({ id: "srd_srd_2024_sage", name: "Sage 2024", source: "srd-2014" }, "2024"),
      libRow({ id: "kobold_scout", name: "Scout", source: "kobold-press" }, "2014"),
    ]);
    fake.seed("backgrounds", [custom(UUID_A, "Bard's Apprentice")]);
    const bgs = run(() => useBackgrounds());
    await flushPromises();
    expect(bgs.data.value.map((b) => b.name)).toEqual(["Bard's Apprentice", "Sage"]);
  });

  it("the user's own backgrounds: the other edition stays out and one with no edition fits both", async () => {
    scope.slugs = [];
    fake.seed("backgrounds", [
      custom(UUID_A, "Current", { ruleset: "2014" }),
      custom(UUID_B, "Either", { ruleset: null }),
      custom("97300000-0000-4000-8000-0000000000b3", "Other edition", { ruleset: "2024" }),
    ]);
    const bgs = run(() => useBackgrounds());
    await flushPromises();
    expect(bgs.data.value.map((b) => b.name)).toEqual(["Current", "Either"]);
    scope.ruleset = "2024";
    const later = run(() => useBackgrounds());
    await flushPromises();
    expect(later.data.value.map((b) => b.name)).toEqual(["Either", "Other edition"]);
  });

  it("reads no library rows while no book is enabled", async () => {
    scope.slugs = [];
    fake.seed("library_backgrounds", [libRow({ id: "srd_srd_2014_sage", name: "Sage", source: "srd-2014" }, "2014")]);
    const bgs = run(() => useBackgrounds());
    await flushPromises();
    expect(bgs.data.value).toEqual([]);
    expect(fake.calls.some((c) => c.target === "library_backgrounds")).toBe(false);
  });

  it("waits for the enabled books rather than reading the library unfiltered", async () => {
    scope.slugs = null;
    run(() => useBackgrounds());
    await flushPromises();
    expect(fake.calls.some((c) => c.target === "library_backgrounds")).toBe(false);
  });
});

describe("backgrounds a character already has", () => {
  beforeEach(() => {
    fake.reset();
    scope.ruleset = "2014";
  });

  it("finds each by id in the table it lives in, whatever edition and book is on, and reads only that table", async () => {
    scope.ruleset = "2014";
    fake.seed("library_backgrounds", [
      libRow({ id: "srd_srd_2024_acolyte", name: "Acolyte 2024", source: "srd-2024" }, "2024"),
      libRow({ id: "srd_srd_2014_sage", name: "Sage", source: "srd-2014" }, "2014"),
    ]);
    fake.seed("backgrounds", [custom(UUID_A, "Mine"), custom(UUID_B, "Not asked for")]);
    const found = run(() => useBackgroundsByIds(["srd_srd_2024_acolyte", UUID_A, null, undefined]));
    await flushPromises();
    expect([...found.data.value.keys()].sort()).toEqual([UUID_A, "srd_srd_2024_acolyte"].sort());
  });

  it("asks for nothing when no character has a background", async () => {
    run(() => useBackgroundsByIds([null, undefined]));
    await flushPromises();
    expect(fake.calls).toEqual([]);
  });

  it.each([
    ["a library slug", "srd_srd_2014_sage", "library_backgrounds"],
    ["a custom uuid", UUID_A, "backgrounds"],
  ])("sends %s only to the table it lives in", async (_label, id, table) => {
    run(() => useBackgroundsByIds([id]));
    await flushPromises();
    expect(fake.calls.map((c) => c.target)).toEqual([table]);
  });
});

describe("saving and deleting backgrounds", () => {
  beforeEach(() => {
    fake.reset();
    scope.deleted = [];
  });

  it("stamps the new background with the signed-in user", async () => {
    const create = run(() => useCreateBackground());
    const { id: _id, created_at: _c, updated_at: _u, features: _f, origin_feat_unresolved: _o, ...insert } = row({ id: UUID_A, name: "Mine" });
    await create.mutateAsync({ ...insert, feature: null });
    expect(fake.rows("backgrounds")).toMatchObject([{ name: "Mine", user_id: "u1" }]);
  });

  // Bug caught: the feature kept as prose on the background, so the engine never sees its rules.
  it("saves the feature as a background_feature row owned by the writer and lists it at level 1", async () => {
    scope_.saved = [];
    const create = run(() => useCreateBackground());
    const { id: _id, created_at: _c, updated_at: _u, features: _f, origin_feat_unresolved: _o, ...insert } = row({ id: UUID_A, name: "Mine", ruleset: "2014" });
    const draft = { name: "Shelter", description: "Words", mechanics: { passive: [{ kind: "sense", sense: "darkvision", feet: 60 }] } };
    await create.mutateAsync({ ...insert, feature: draft } as never);
    expect(scope_.saved[0]).toMatchObject({ kind: "background_feature", groups: [[draft]], scope: { userId: "u1", campaignId: null, ruleset: "2014" } });
    expect(fake.rows("backgrounds")[0]).toMatchObject({ features: { "1": ["row-1-0"] } });
  });

  // Bug caught: a pick leaving the "pick the feat again" notice behind (a DB check also holds the two apart).
  it("picking an origin feat clears the notice that the old one could not be found", async () => {
    fake.seed("backgrounds", [custom(UUID_A, "Mine", { origin_feat: null, origin_feat_unresolved: "Skilled", features: {} })]);
    const update = run(() => useUpdateBackground());
    await update.mutateAsync({ id: UUID_A, update: { origin_feat: { feature_id: "feat-1", variant: null } } });
    expect(fake.rows("backgrounds")[0]).toMatchObject({ origin_feat: { feature_id: "feat-1", variant: null }, origin_feat_unresolved: null });
  });

  it("an update that leaves the feat unpicked keeps the notice", async () => {
    fake.seed("backgrounds", [custom(UUID_A, "Mine", { origin_feat: null, origin_feat_unresolved: "Skilled", features: {} })]);
    const update = run(() => useUpdateBackground());
    await update.mutateAsync({ id: UUID_A, update: { name: "Renamed" } });
    expect(fake.rows("backgrounds")[0]).toMatchObject({ name: "Renamed", origin_feat_unresolved: "Skilled" });
  });

  it("updating the feature hands the writer the feature row the background already lists, and lists what it returns", async () => {
    scope_.saved = [];
    fake.seed("backgrounds", [custom(UUID_A, "Mine", { features: { "1": ["old-row"] } })]);
    const update = run(() => useUpdateBackground());
    await update.mutateAsync({ id: UUID_A, update: { feature: null } });
    expect(scope_.saved[0]).toMatchObject({ kind: "background_feature", groups: [[]], ownIds: ["old-row"] });
    expect(fake.rows("backgrounds")[0]).toMatchObject({ features: {} });
  });

  // Bug caught: the old feature row deleted before the background update, so a failed update left the map listing a
  // deleted id (a feature that reads as missing).
  it("deletes the feature row the draft dropped only after the background stops listing it", async () => {
    scope_.saved = [];
    scope_.deleted = [];
    fake.seed("backgrounds", [custom(UUID_A, "Mine", { features: { "1": ["old-row"] } })]);
    const update = run(() => useUpdateBackground());
    await update.mutateAsync({ id: UUID_A, update: { feature: null } });
    expect(scope_.saved[0]!.options).toMatchObject({ deferDeletes: true });
    expect(scope_.deleted).toEqual([{ ids: ["old-row"], listed: [{}] }]);
  });

  it("keeps the old feature row, and takes back a new one, when the background update fails", async () => {
    scope_.saved = [];
    scope_.deleted = [];
    fake.seed("backgrounds", [custom(UUID_A, "Mine", { features: { "1": ["old-row"] } })]);
    fake.failNext("backgrounds", { message: "denied" }, { after: 1 });
    const update = run(() => useUpdateBackground());
    const draft = { name: "New", description: "", mechanics: {} };
    await expect(update.mutateAsync({ id: UUID_A, update: { feature: draft } })).rejects.toMatchObject({ message: "denied" });
    expect(scope_.deleted.map((d) => d.ids)).toEqual([["row-1-0"]]);
  });

  // Bug caught: a feature row inserted before its background and left behind when the background insert failed.
  it("takes the new feature row back when the background cannot be created", async () => {
    scope_.saved = [];
    scope_.deleted = [];
    fake.failNext("backgrounds", { message: "denied" });
    const create = run(() => useCreateBackground());
    const { id: _id, created_at: _c, updated_at: _u, features: _f, origin_feat_unresolved: _o, ...insert } = row({ id: UUID_A, name: "Mine" });
    await expect(create.mutateAsync({ ...insert, feature: { name: "Shelter", description: "", mechanics: {} } } as never)).rejects.toMatchObject({ message: "denied" });
    expect(scope_.deleted.map((d) => d.ids)).toEqual([["row-1-0"]]);
  });

  // Bug caught: a new feature row stamped with the stored provenance when the same save changed it.
  it("stamps a new feature row with the provenance the save carries", async () => {
    scope_.saved = [];
    fake.seed("backgrounds", [custom(UUID_A, "Mine", { features: {}, ai_provenance: { model: "old" } })]);
    const update = run(() => useUpdateBackground());
    await update.mutateAsync({ id: UUID_A, update: { feature: { name: "N", description: "", mechanics: {} }, ai_provenance: { model: "edited" } as never } });
    expect(scope_.saved[0]!.scope).toMatchObject({ aiProvenance: { model: "edited" } });
  });

  it("deleting removes the row and then its art, once nothing else uses it", async () => {
    fake.seed("backgrounds", [custom(UUID_A, "Mine", { image_url: "https://cdn.test/a.webp" }), custom(UUID_B, "Other")]);
    const del = run(() => useDeleteBackground());
    await del.mutateAsync(custom(UUID_A, "Mine", { image_url: "https://cdn.test/a.webp" }) as unknown as Background);
    expect(fake.rows("backgrounds").map((r) => r.id)).toEqual([UUID_B]);
    expect(scope.deleted).toEqual([{ urls: ["https://cdn.test/a.webp"] }]);
  });

  it("keeps the art when the row could not be deleted", async () => {
    fake.seed("backgrounds", [custom(UUID_A, "Mine", { image_url: "https://cdn.test/a.webp" })]);
    fake.failNext("backgrounds", { message: "denied" });
    const del = run(() => useDeleteBackground());
    await expect(del.mutateAsync(custom(UUID_A, "Mine", { image_url: "https://cdn.test/a.webp" }) as unknown as Background)).rejects.toMatchObject({ message: "denied" });
    expect(scope.deleted).toEqual([]);
  });
});
