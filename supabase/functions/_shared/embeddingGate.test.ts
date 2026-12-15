import { describe, expect, it } from "vitest";
import { createSupabaseFake } from "../../../src/test/supabaseFake.ts";
import { embeddable } from "./embeddingGate.ts";

const campaigns = [
  { id: "off", user_id: "u1", ai_level: "none" },
  { id: "search", user_id: "u1", ai_level: "search" },
  { id: "unchosen", user_id: "u2", ai_level: null },
  { id: "off2", user_id: "u3", ai_level: "none" },
];

async function may(row: { campaign_id?: string | null; user_id?: string | null }) {
  const fake = createSupabaseFake();
  fake.seed("campaigns", campaigns);
  return (await embeddable(fake.client as never, "embed-content", [row]))(row);
}

describe("which rows may be indexed (#1449)", () => {
  it.each([
    ["a row of a No AI campaign", { campaign_id: "off", user_id: "u1" }, false],
    ["a row of a Smart search campaign", { campaign_id: "search", user_id: "u1" }, true],
    ["a row of an unchosen campaign", { campaign_id: "unchosen", user_id: "u2" }, true],
    ["a row of a campaign that is gone", { campaign_id: "missing", user_id: "u1" }, false],
    ["shared homebrew of an author with one campaign allowing search", { user_id: "u1" }, true],
    ["shared homebrew of an author whose every campaign is No AI", { user_id: "u3" }, false],
    ["homebrew of an author with no campaign", { user_id: "u9" }, true],
    ["library content, with neither", {}, true],
  ])("%s: %s", async (_label, row, expected) => {
    expect(await may(row)).toBe(expected);
  });
});
