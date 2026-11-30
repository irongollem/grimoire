import { describe, expect, it } from "vitest";

import { buildPlayerContentSql, FIXTURE_TAG, journalDrafts } from "./dev-fixture-sql";

const CAMPAIGN = "11111111-2222-3333-4444-555555555555";
const PLAYER = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const MEMBER = "99999999-8888-7777-6666-555555555555";

describe("journalDrafts", () => {
  it("makes the requested number, tagged, spread over every category", () => {
    const drafts = journalDrafts(40);
    expect(drafts).toHaveLength(40);
    expect(drafts.every((d) => d.tags.includes(FIXTURE_TAG))).toBe(true);
    expect(new Set(drafts.map((d) => d.category)).size).toBe(6);
    expect(new Set(drafts.map((d) => d.title)).size).toBe(40);
  });

  it("is deterministic, and stores Tiptap JSON", () => {
    expect(journalDrafts(5)).toEqual(journalDrafts(5));
    expect(JSON.parse(journalDrafts(1)[0].content)).toMatchObject({ type: "doc" });
  });

  it("shows each sharing state the journal can write, and never shared_with_dm on a party entry", () => {
    const drafts = journalDrafts(8);
    expect(drafts.some((d) => !d.is_private)).toBe(true);
    expect(drafts.some((d) => d.is_private && d.shared_with_dm)).toBe(true);
    expect(drafts.some((d) => d.is_private && !d.shared_with_dm)).toBe(true);
    expect(drafts.some((d) => !d.is_private && d.shared_with_dm)).toBe(false);
  });
});

describe("buildPlayerContentSql", () => {
  const plan = { campaignId: CAMPAIGN, playerId: PLAYER, partyMemberId: MEMBER, journal: journalDrafts(3), monsterLimit: 40, recipeLimit: 30 };

  it("replaces before it inserts, inside one transaction", () => {
    const text = buildPlayerContentSql(plan);
    expect(text.startsWith("begin;")).toBe(true);
    expect(text.trimEnd().endsWith("commit;")).toBe(true);
    expect(text.indexOf("delete from public.player_journal_entries")).toBeLessThan(text.indexOf("insert into public.player_journal_entries"));
    expect(text.indexOf("delete from public.discovered_monsters")).toBeLessThan(text.indexOf("insert into public.discovered_monsters"));
    expect(text).toContain("c.n <= 40"); // discovered monsters, own first then library
    expect(text).toContain("limit 30"); // shared recipes
  });

  it("tops discoveries up from the campaign's enabled library sources, its own monsters first", () => {
    const text = buildPlayerContentSql(plan);
    expect(text).toContain("from public.library_monsters lm");
    expect(text).toContain("campaign_enabled_sources");
    expect(text).toContain("order by x.own desc, x.name");
  });

  it("shares recipes by adding the character, never replacing the DM's own sharing", () => {
    const text = buildPlayerContentSql(plan);
    expect(text).toContain(`private.audience_after_adding(audience, audience_members, array['${MEMBER}']::uuid[])`);
    expect(text).toContain(`not private.in_audience(audience, audience_members, '${MEMBER}'::uuid)`);
    expect(text).not.toContain("player_visible_to");
  });

  it("shares nothing with nobody when no character was claimed", () => {
    const text = buildPlayerContentSql({ ...plan, partyMemberId: null });
    expect(text).not.toContain("crafting_recipes");
    expect(text).toContain("'party'::public.audience, '{}'::uuid[]");
  });

  it("refuses an id that is not a uuid, so nothing can ride in on one", () => {
    expect(() => buildPlayerContentSql({ ...plan, campaignId: "x'; drop table npcs; --" })).toThrow(/uuid/);
  });
});
