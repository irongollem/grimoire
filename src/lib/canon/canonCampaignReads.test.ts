import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});

vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));

import { fetchStatBlockNames } from "./canonCampaignReads";

describe("fetchStatBlockNames", () => {
  beforeEach(() => fake.reset());

  // Bug: every id in one URL, which the server refuses in a big campaign, so no form had a stat block name.
  it("reads a long list in parts of a hundred and answers for all of them", async () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ id: `m${i}`, name: `Beast ${i}` }));
    fake.seed("monsters", rows);
    fake.seed("library_monsters", [{ id: "lib", name: "Owlbear" }]);
    const names = await fetchStatBlockNames(rows.map((r) => r.id), ["lib"]);
    expect(names.size).toBe(251);
    expect(fake.calls.filter((c) => c.target === "monsters")).toHaveLength(3);
  });

  it("throws a failed part instead of naming only some", async () => {
    fake.failNext("monsters", { message: "boom" });
    await expect(fetchStatBlockNames(["a"], [])).rejects.toMatchObject({ message: "boom" });
  });
});
