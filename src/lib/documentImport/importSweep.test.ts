import { describe, expect, it, vi } from "vitest";
import { buildSiteRoomIndex, resolveLocationLoot, type SiteRoomIndex } from "./importSweepLinking";
import { runImportSweep, type BeatAttachmentWrite, type ImportSweepDeps, type ImportSweepInput } from "./importSweep";
import type { ImportDecision } from "./entityMatching";
import type { UsableEntity } from "./sanitizeEntities";
import type { InsertRowOutcome } from "./runImportKind";
import type { NameLookupRow, LinkResolution } from "./importPlan";
import type { DocumentImport, ImportEntityKind } from "@/types/documentImport.types";

const CAMPAIGN_ID = "11111111-1111-1111-1111-111111111111";

const IMPORT_ROW: Pick<DocumentImport, "campaign_id" | "ai_provenance" | "imported_counts"> = {
  campaign_id: CAMPAIGN_ID,
  ai_provenance: {
    generatorType: "document_import",
    provider: "anthropic",
    model: "claude-test",
    generatedAt: "2026-08-24T00:00:00.000Z",
    edited: false,
  },
  imported_counts: {},
};

const CREATE: ImportDecision = { action: "create" };
const IGNORE: ImportDecision = { action: "ignore" };

function usable(ref: string, data: Record<string, unknown>): UsableEntity {
  return { ref, page: 1, confidence: "complete", data };
}

/** Sequential ids per table, so tests can assert on predictable values
 *  without hand-threading a counter through every scenario. */
function fakeDeps(overrides: Partial<ImportSweepDeps> = {}): ImportSweepDeps {
  const counters = new Map<string, number>();
  const nextId = (prefix: string) => {
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    return `${prefix}-${n}`;
  };

  return {
    insertRow: vi.fn(async (kind: ImportEntityKind): Promise<InsertRowOutcome> => ({ status: "inserted", id: nextId(kind) })),
    generateMonster: vi.fn(async (): Promise<InsertRowOutcome> => ({ status: "inserted", id: nextId("generated") })),
    fetchNameLookup: vi.fn(async (): Promise<readonly NameLookupRow[]> => []),
    applyLinkResolutions: vi.fn(async () => {}),
    writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map<string, string>() })),
    resolveMonsterNames: vi.fn(async () => new Map()),
    updateEncounterCombatants: vi.fn(async () => {}),
    insertBeatAttachments: vi.fn(async () => {}),
    insertLootPlacements: vi.fn(async () => {}),
    insertQuestRefs: vi.fn(async () => {}),
    updateQuestParent: vi.fn(async () => {}),
    insertKinLinks: vi.fn(async () => {}),
    insertWorldLinks: vi.fn(async () => {}),
    insertRoads: vi.fn(async () => {}),
    fetchPartyLookup: vi.fn(async (): Promise<readonly NameLookupRow[]> => []),
    insertCanonRows: vi.fn(async () => {}),
    persistImportedCounts: vi.fn(async () => {}),
    markComplete: vi.fn(async () => {}),
    ...overrides,
  };
}

/** Every row a batch dep was handed, across all its calls, in call order. */
function rowsOf<T>(fn: (rows: T[]) => unknown): T[] {
  return vi.mocked(fn).mock.calls.flatMap((call) => call[0]);
}

function input(overrides: Partial<ImportSweepInput> = {}): ImportSweepInput {
  return { entitiesByKind: {}, decisions: new Map(), parentQuestId: null, sourceTitle: null, ...overrides };
}

describe("runImportSweep", () => {
  it("imports every kind present and reports create/link/ignore counts per kind", async () => {
    const deps = fakeDeps();
    const report = await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: {
          monsters: [usable("m1", { name: "Kobold" }), usable("m2", { name: "Owlbear" }), usable("m3", { name: "Troll" })],
        },
        decisions: new Map([
          [
            "monsters",
            new Map<string, ImportDecision>([
              ["m1", CREATE],
              ["m2", { action: "link", candidate: { targetId: "mon-existing", source: "campaign", name: "Owlbear", matchKind: "exact", detail: null, distance: null, verdict: null } }],
              ["m3", IGNORE],
            ]),
          ],
        ]),
      }),
      deps,
    );

    expect(report.perKind.monsters).toMatchObject({ planned: 1, imported: 1, linked: 1, ignored: 1 });
    expect(deps.insertRow).toHaveBeenCalledTimes(1);
    expect(deps.markComplete).toHaveBeenCalledTimes(1);
  });

  it("refuses to import anything when the document's generation info is missing", async () => {
    const deps = fakeDeps();
    await expect(
      runImportSweep({ ...IMPORT_ROW, ai_provenance: null }, input({ entitiesByKind: { monsters: [usable("m1", { name: "Kobold" })] }, decisions: new Map([["monsters", new Map([["m1", CREATE]])]]) }), deps),
    ).rejects.toThrow("generation info is missing");
    expect(deps.insertRow).not.toHaveBeenCalled();
  });

  it("writes no link resolutions, spine or parent when the sweep created nothing that needs them", async () => {
    const deps = fakeDeps();
    const report = await runImportSweep(
      IMPORT_ROW,
      input({ entitiesByKind: { monsters: [usable("m1", { name: "Kobold" })] }, decisions: new Map([["monsters", new Map([["m1", CREATE]])]]), parentQuestId: "parent-quest" }),
      deps,
    );
    expect(report.createdQuestId).toBeNull();
    expect(deps.applyLinkResolutions).not.toHaveBeenCalled();
    expect(deps.updateQuestParent).not.toHaveBeenCalled();
  });

  it("gives only the first quest it created the parent quest, and writes no spine for a quest without beats", async () => {
    const deps = fakeDeps();
    const report = await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: { quests: [usable("q1", { title: "The Sunken Bell" }), usable("q2", { title: "The Hollow King" })] },
        decisions: new Map([["quests", new Map([["q1", CREATE], ["q2", CREATE]])]]),
        parentQuestId: "parent-quest",
      }),
      deps,
    );
    expect(report.createdQuestId).toBe("quests-1");
    expect(deps.updateQuestParent).toHaveBeenCalledTimes(1);
    expect(deps.updateQuestParent).toHaveBeenCalledWith("quests-1", "parent-quest");
    expect(deps.writeQuestSpine).not.toHaveBeenCalled();
  });

  it("persists imported_counts after every kind it actually imports, for crash-resume", async () => {
    const deps = fakeDeps();
    await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: { monsters: [usable("m1", { name: "Kobold" })], npcs: [usable("n1", { name: "Reyes" })] },
        decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
          ["monsters", new Map([["m1", CREATE]])],
          ["npcs", new Map([["n1", CREATE]])],
        ]),
      }),
      deps,
    );

    // Both persisted calls carry the running total, not just the one kind
    // that just finished — a crash between them must still know monsters=1.
    const calls = (deps.persistImportedCounts as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(calls).toContainEqual(expect.objectContaining({ monsters: 1 }));
    expect(calls.at(-1)).toMatchObject({ monsters: 1, npcs: 1 });
  });

  it("skips a kind whose imported_counts is already set (resumed) without inserting again", async () => {
    const deps = fakeDeps();
    await runImportSweep(
      { ...IMPORT_ROW, imported_counts: { monsters: 3 } },
      input({ entitiesByKind: { monsters: [usable("m1", { name: "Kobold" })] }, decisions: new Map([["monsters", new Map([["m1", CREATE]])]]) }),
      deps,
    );

    expect(deps.insertRow).not.toHaveBeenCalled();
    // "monsters" is never re-attempted or re-counted: the completed row keeps
    // it at its resumed value. Every later kind had nothing to import, so
    // none of them spends a checkpoint request (#951).
    expect(deps.persistImportedCounts).not.toHaveBeenCalled();
    expect(deps.markComplete).toHaveBeenCalledWith(expect.objectContaining({ monsters: 3 }));
  });

  it("reports onProgress for every kind and a final linking phase", async () => {
    const deps = fakeDeps();
    const progress: string[] = [];
    await runImportSweep(IMPORT_ROW, input({ entitiesByKind: { monsters: [usable("m1", { name: "Kobold" })] }, decisions: new Map([["monsters", new Map([["m1", CREATE]])]]) }), deps, (p) => {
      progress.push(p.kind ? `${p.phase}:${p.kind}` : p.phase);
    });

    expect(progress[0]).toBe("importing:factions"); // the very first kind in IMPORT_ENTITY_KINDS order
    expect(progress).toContain("importing:monsters");
    expect(progress.filter((p) => p === "linking").length).toBeGreaterThanOrEqual(1);
  });

  describe("the whole point of the sweep: a link to a kind imported LATER", () => {
    it("resolves an npc's location_name even though locations import after npcs", async () => {
      const deps = fakeDeps();
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            npcs: [usable("n1", { name: "Old Gaffer", location_name: "The Rusty Anchor" })],
            locations: [usable("l1", { name: "The Rusty Anchor" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["npcs", new Map([["n1", CREATE]])],
            ["locations", new Map([["l1", CREATE]])],
          ]),
        }),
        deps,
      );

      expect(report.unresolvedLinks).toEqual([]);
      const applied = rowsOf(deps.applyLinkResolutions as (rows: Extract<LinkResolution, { status: "resolved" }>[]) => Promise<void>);
      expect(applied).toContainEqual(
        expect.objectContaining({ field: "npc_location_name", apply: { kind: "fk_update", table: "npcs", column: "location_id" } }),
      );
    });

    it("reports a readable message when a scalar link matches nothing", async () => {
      const deps = fakeDeps();
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: { npcs: [usable("n1", { name: "Old Gaffer", faction_name: "The Watch" })] },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["npcs", new Map([["n1", CREATE]])]]),
        }),
        deps,
      );

      expect(report.unresolvedLinks).toContain('NPC "Old Gaffer" → faction "The Watch"');
    });
  });

  it("writes a faction's places as world links from the faction, one per name", async () => {
    const deps = fakeDeps();
    await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: {
          factions: [
            usable("f1", {
              name: "The Ashen Circle",
              location_names: ["Dock Ward", "The Sunken Temple"],
              controlled_location_names: ["Dock Ward"],
            }),
          ],
          locations: [usable("l1", { name: "Dock Ward" }), usable("l2", { name: "The Sunken Temple" })],
        },
        decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
          ["factions", new Map([["f1", CREATE]])],
          ["locations", new Map([["l1", CREATE], ["l2", CREATE]])],
        ]),
      }),
      deps,
    );

    expect(rowsOf(deps.insertWorldLinks)).toEqual([
      expect.objectContaining({ campaign_id: CAMPAIGN_ID, from_kind: "faction", to_kind: "location", type: "operates_in", from_faction_id: "factions-1", to_location_id: "locations-1" }),
      expect.objectContaining({ type: "operates_in", from_faction_id: "factions-1", to_location_id: "locations-2" }),
      expect.objectContaining({ type: "controls", from_faction_id: "factions-1", to_location_id: "locations-1" }),
    ]);
  });

  it("writes the roads a place states to another imported place, once when both entries state it, and reports an unknown town", async () => {
    const deps = fakeDeps();
    const report = await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: {
          locations: [
            usable("l1", { name: "Phandalin", roads: [
              { to_name: "Brightwater", distance: 40, unit: "mi", name: "coast road", going: "road", terrain: "road" },
              { to_name: "Neverwinter", distance: 90, unit: "mi", going: "road", terrain: "road" },
            ] }),
            usable("l2", { name: "Brightwater", roads: [{ to_name: "Phandalin", distance: 40, unit: "mi", name: "coast road", going: "road", terrain: "road" }] }),
          ],
        },
        decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["locations", new Map([["l1", CREATE], ["l2", CREATE]])]]),
      }),
      deps,
    );

    expect(rowsOf(deps.insertRoads)).toEqual([
      expect.objectContaining({ campaign_id: CAMPAIGN_ID, from_location_id: "locations-1", to_location_id: "locations-2", distance: 40, name: "coast road" }),
    ]);
    expect(report.unresolvedLinks).toEqual(['Location "Phandalin" → road to "Neverwinter"']);
  });

  it("gives a faction the DM linked to the places the page puts it in, as additive links", async () => {
    const deps = fakeDeps();
    await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: {
          factions: [usable("f1", { name: "Council of Speakers", location_names: ["Upper Gallery"] })],
          locations: [usable("l1", { name: "Upper Gallery" })],
        },
        decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
          ["factions", new Map([["f1", { action: "link", candidate: { targetId: "fac-existing", source: "campaign", name: "Council of Speakers", matchKind: "exact", detail: null, distance: null, verdict: null } }]])],
          ["locations", new Map([["l1", CREATE]])],
        ]),
      }),
      deps,
    );

    expect(rowsOf(deps.insertWorldLinks)).toEqual([
      expect.objectContaining({ type: "operates_in", from_faction_id: "fac-existing", to_location_id: "locations-1" }),
    ]);
  });

  it("stores an NPC's bond in the catalogue's direction and names a place that is missing", async () => {
    const deps = fakeDeps();
    const report = await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: {
          npcs: [
            usable("n1", { name: "Tam", bonds: [{ name: "Orsik", type: "mentor" }, { name: "Nobody", type: "friend" }] }),
            usable("n2", { name: "Orsik" }),
          ],
          factions: [usable("f1", { name: "The Watch", location_names: ["Atlantis"], stances: [{ name: "The Ledger", stance: "hostile" }] }), usable("f2", { name: "The Ledger" })],
        },
        decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
          ["npcs", new Map([["n1", CREATE], ["n2", CREATE]])],
          ["factions", new Map([["f1", CREATE], ["f2", CREATE]])],
        ]),
      }),
      deps,
    );

    expect(rowsOf(deps.insertWorldLinks)).toEqual([
      // npcs-2 is Orsik, the mentor, so the link is stored from him.
      expect.objectContaining({ from_kind: "npc", to_kind: "npc", type: "mentor_of", from_npc_id: "npcs-2", to_npc_id: "npcs-1" }),
      expect.objectContaining({ from_kind: "faction", to_kind: "faction", type: "hostile", from_faction_id: "factions-1", to_faction_id: "factions-2" }),
    ]);
    expect(report.unresolvedLinks).toEqual(['NPC "Tam" → person "Nobody"', 'Faction "The Watch" → location "Atlantis"']);
  });

  describe("quest beats: location + attachments", () => {
    function questInput(): ImportSweepInput {
      return input({
        entitiesByKind: {
          quests: [
            usable("q1", {
              title: "The Sunken Bell",
              beats: [
                {
                  key: "b1",
                  title: "Into the crypt",
                  kind: "explore",
                  dm_content: "Water rises.",
                  location_name: "The Flooded Cathedral",
                  npc_names: ["Father Corvin"],
                  faction_names: ["The Ashen Circle"],
                  encounter_names: ["Ambush at the altar"],
                },
              ],
            }),
          ],
          npcs: [usable("n1", { name: "Father Corvin" })],
          locations: [usable("l1", { name: "The Flooded Cathedral" })],
          factions: [usable("f1", { name: "The Ashen Circle" })],
          encounters: [usable("e1", { name: "Ambush at the altar" })],
        },
        decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
          ["quests", new Map([["q1", CREATE]])],
          ["npcs", new Map([["n1", CREATE]])],
          ["locations", new Map([["l1", CREATE]])],
          ["factions", new Map([["f1", CREATE]])],
          ["encounters", new Map([["e1", CREATE]])],
        ]),
      });
    }

    it("stages the beat at its location and attaches every named npc/faction/encounter", async () => {
      const deps = fakeDeps({
        writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })),
      });
      const report = await runImportSweep(IMPORT_ROW, questInput(), deps);

      expect(report.createdQuestId).toBe("quests-1");
      // Staged in the beat insert itself (#951), not by an update per beat.
      expect(deps.writeQuestSpine).toHaveBeenCalledWith(
        expect.objectContaining({ stagedLocationIdByKey: new Map([["b1", "locations-1"]]) }),
      );
      // Every attachment of the sweep in one write.
      expect(deps.insertBeatAttachments).toHaveBeenCalledTimes(1);
      const attachments = rowsOf(deps.insertBeatAttachments);
      expect(attachments).toContainEqual(expect.objectContaining({ attachment_type: "npc", ref_id: "npcs-1", beat_id: "beat-1" }));
      expect(attachments).toContainEqual(expect.objectContaining({ attachment_type: "faction", ref_id: "factions-1" }));
      expect(attachments).toContainEqual(expect.objectContaining({ attachment_type: "encounter", ref_id: "encounters-1" }));
      expect(report.unresolvedLinks).toEqual([]);
    });

    it("inserts the quest with its own notes and hands the labelled routes to the spine write", async () => {
      const deps = fakeDeps({
        writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"], ["b2", "beat-2"]]) })),
      });
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            quests: [
              usable("q1", {
                title: "The Sunken Bell",
                dm_content: "Premise: a bell rings under the lake.",
                beats: [
                  { key: "b1", title: "Shore", kind: "neutral", dm_content: "" },
                  { key: "b2", title: "Dive", kind: "explore", dm_content: "" },
                ],
                routes: [{ from: "b1", to: "b2", kind: "parallel", label: "Dive in", note: "Costs a day" }],
              }),
            ],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["quests", new Map([["q1", CREATE]])]]),
        }),
        deps,
      );
      const questRow = vi.mocked(deps.insertRow).mock.calls[0]?.[1] as unknown as Record<string, unknown>;
      expect(typeof questRow.dm_content).toBe("string");
      expect(questRow.dm_content).toContain("a bell rings under the lake");
      expect(deps.writeQuestSpine).toHaveBeenCalledWith(
        expect.objectContaining({
          routes: [expect.objectContaining({ from: "b1", to: "b2", kind: "parallel", label: "Dive in", note: "Costs a day" })],
        }),
      );
    });

    it("a deity link writes no attachment, quest_ref or unresolved message for the beat that names it", async () => {
      const deity: ImportDecision = {
        action: "link",
        candidate: { targetId: "deity-1", source: "deity", name: "Father Corvin", matchKind: "exact", detail: null, distance: null, verdict: null },
      };
      const base = questInput();
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      const report = await runImportSweep(
        IMPORT_ROW,
        { ...base, decisions: new Map([...base.decisions, ["npcs", new Map([["n1", deity]])]]) },
        deps,
      );
      const attachments = rowsOf(deps.insertBeatAttachments);
      expect(attachments.some((r) => r.attachment_type === "npc")).toBe(false);
      expect(attachments.some((r) => r.ref_id === "deity-1")).toBe(false);
      const refs = (deps.insertQuestRefs as ReturnType<typeof vi.fn>).mock.calls.flatMap((c) => c[0]);
      expect(refs.some((r: { ref_id: string }) => r.ref_id === "deity-1")).toBe(false);
      expect(report.unresolvedLinks).toEqual([]);
      expect(report.perKind.npcs).toMatchObject({ linked: 1, planned: 0 });
    });

    it("writes a quest_refs row for every entity the sweep created, for the created quest", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      await runImportSweep(IMPORT_ROW, questInput(), deps);

      const refs = (deps.insertQuestRefs as ReturnType<typeof vi.fn>).mock.calls.flatMap((c) => c[0]);
      expect(refs).toContainEqual({ quest_id: "quests-1", ref_type: "npc", ref_id: "npcs-1" });
      expect(refs).toContainEqual({ quest_id: "quests-1", ref_type: "location", ref_id: "locations-1" });
      expect(refs).toContainEqual({ quest_id: "quests-1", ref_type: "faction", ref_id: "factions-1" });
      expect(refs).toContainEqual({ quest_id: "quests-1", ref_type: "encounter", ref_id: "encounters-1" });
      // One write for the lot. Sent one at a time, every ref the beat-attachment
      // trigger had already written came back as a 409 in the DM's console.
      expect(deps.insertQuestRefs).toHaveBeenCalledTimes(1);
    });

    it("reports a beat staged at a place the page never defines, rather than losing it quietly", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: { quests: [usable("q1", { title: "X", beats: [{ key: "b1", title: "Into the crypt", kind: "explore", dm_content: "", location_name: "Atlantis" }] })] },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["quests", new Map([["q1", CREATE]])]]),
        }),
        deps,
      );
      expect(report.unresolvedLinks).toEqual(['Beat "Into the crypt" → location "Atlantis"']);
    });

    it("links the quest to an item a beat names that the campaign already had", async () => {
      const deps = fakeDeps({
        writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })),
        fetchNameLookup: vi.fn(async (kind: ImportEntityKind): Promise<readonly NameLookupRow[]> => (kind === "items" ? [{ id: "item-existing", name: "Silver bell" }] : [])),
      });
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: { quests: [usable("q1", { title: "X", beats: [{ key: "b1", title: "Find it", kind: "explore", dm_content: "", item_names: ["Silver bell"] }] })] },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["quests", new Map([["q1", CREATE]])]]),
        }),
        deps,
      );
      const refs = (deps.insertQuestRefs as ReturnType<typeof vi.fn>).mock.calls.flatMap((c) => c[0]);
      expect(refs).toContainEqual({ quest_id: "quests-1", ref_type: "item", ref_id: "item-existing" });
    });

    it("applies parentQuestId to the created quest", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      await runImportSweep(IMPORT_ROW, { ...questInput(), parentQuestId: "parent-quest-9" }, deps);
      expect(deps.updateQuestParent).toHaveBeenCalledWith("quests-1", "parent-quest-9");
    });

    it("skips a beat that never got a real id (best-effort — matches every other write here)", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map() })) }); // "b1" never landed
      const report = await runImportSweep(IMPORT_ROW, questInput(), deps);
      expect(deps.insertBeatAttachments).not.toHaveBeenCalled();
      expect(report.unresolvedLinks).toEqual([]); // not "unresolved" — the beat itself just isn't there
    });
  });

  describe("a beat's monster_names / item_names: campaign vs shared library", () => {
    it("attaches a campaign-sourced monster and places a campaign-sourced item as beat loot", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            quests: [usable("q1", { title: "X", beats: [{ key: "b1", title: "Fight", kind: "combat", dm_content: "", monster_names: ["Kobold"], item_names: ["Silver bell"] }] })],
            monsters: [usable("m1", { name: "Kobold" })],
            items: [usable("i1", { name: "Silver bell" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["quests", new Map([["q1", CREATE]])],
            ["monsters", new Map([["m1", CREATE]])],
            ["items", new Map([["i1", CREATE]])],
          ]),
        }),
        deps,
      );

      expect(rowsOf(deps.insertBeatAttachments)).toContainEqual(expect.objectContaining({ attachment_type: "monster", ref_id: "monsters-1" }));
      expect(rowsOf(deps.insertLootPlacements)).toContainEqual(
        expect.objectContaining({ home: { beat_id: "beat-1", quest_id: "quests-1" }, kind: "item", item_ref: "items-1", label: "Silver bell" }),
      );
      expect(report.unresolvedLinks).toEqual([]);
    });

    it("reports a beat's monster and item that match nothing at all", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            quests: [usable("q1", { title: "X", beats: [{ key: "b1", title: "Fight", kind: "combat", dm_content: "", monster_names: ["Owlbear"], item_names: ["Bag of Holding"] }] })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["quests", new Map([["q1", CREATE]])]]),
        }),
        {
          ...deps,
          // Simulate the campaign lookup returning a library-sourced row for
          // both names — the shape `match_import_entity_names` would have
          // produced for a shared-library monster/item.
          fetchNameLookup: vi.fn(async () => []),
        },
      );

      // Since fetchNameLookup returns nothing and there's no registry entry
      // either (neither kind was imported this sweep), both names are
      // genuinely unresolved rather than library-linked — this asserts the
      // plain "matched nothing" path still fires when there's truly no match.
      expect(deps.insertBeatAttachments).not.toHaveBeenCalled();
      expect(deps.insertLootPlacements).not.toHaveBeenCalled();
      expect(report.unresolvedLinks).toContain('Beat "Fight" → monster "Owlbear"');
      expect(report.unresolvedLinks).toContain('Beat "Fight" → item "Bag of Holding"');
    });

    it("attaches a link-decided library monster to the beat by its library id, cloning nothing", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            quests: [usable("q1", { title: "X", beats: [{ key: "b1", title: "Fight", kind: "combat", dm_content: "", monster_names: ["Owlbear"] }] })],
            monsters: [usable("m1", { name: "Owlbear" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["quests", new Map([["q1", CREATE]])],
            ["monsters", new Map([["m1", { action: "link", candidate: { targetId: "srd_owlbear", source: "library", name: "Owlbear", matchKind: "exact", detail: null, distance: null, verdict: null } }]])],
          ]),
        }),
        deps,
      );

      expect(deps.insertRow).not.toHaveBeenCalledWith("monsters", expect.anything());
      expect(rowsOf(deps.insertBeatAttachments)).toContainEqual(expect.objectContaining({ attachment_type: "monster", ref_id: "srd_owlbear" }));
      expect(report.unresolvedLinks).toEqual([]);
      expect(report.perKind.monsters).toMatchObject({ imported: 0, linked: 1 });
      const refs = (deps.insertQuestRefs as ReturnType<typeof vi.fn>).mock.calls.flatMap((c) => c[0]);
      expect(refs).toContainEqual({ quest_id: "quests-1", ref_type: "monster", ref_id: "srd_owlbear" });
    });

    it("places a link-decided library item as beat loot by its library id", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            quests: [usable("q1", { title: "X", beats: [{ key: "b1", title: "Hoard", kind: "combat", dm_content: "", item_names: ["Bag of Holding"] }] })],
            items: [usable("i1", { name: "Bag of Holding" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["quests", new Map([["q1", CREATE]])],
            ["items", new Map([["i1", { action: "link", candidate: { targetId: "srd_bag_of_holding", source: "library", name: "Bag of Holding", matchKind: "exact", detail: null, distance: null, verdict: null } }]])],
          ]),
        }),
        deps,
      );

      expect(rowsOf(deps.insertLootPlacements)).toContainEqual(
        expect.objectContaining({ home: { beat_id: "beat-1", quest_id: "quests-1" }, item_ref: "srd_bag_of_holding" }),
      );
      expect(report.unresolvedLinks).toEqual([]);
    });

    // A library entry matched at review time can be gone by confirm; the
    // database then refuses the reference. The sweep carries on, but the DM is
    // told, rather than the link being reported as made.
    it("reports a loot reference the database refuses instead of swallowing it", async () => {
      const deps = fakeDeps({
        writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })),
        insertLootPlacements: vi.fn(async () => {
          throw { message: 'insert or update on table "loot_placements" violates foreign key constraint' };
        }),
      });
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            quests: [usable("q1", { title: "X", beats: [{ key: "b1", title: "Hoard", kind: "combat", dm_content: "", item_names: ["Bag of Holding"] }] })],
            items: [usable("i1", { name: "Bag of Holding" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["quests", new Map([["q1", CREATE]])],
            ["items", new Map([["i1", { action: "link", candidate: { targetId: "srd_bag_of_holding", source: "library", name: "Bag of Holding", matchKind: "exact", detail: null, distance: null, verdict: null } }]])],
          ]),
        }),
        deps,
      );

      expect(report.unresolvedLinks).toEqual([
        'Beat "Hoard" → item "Bag of Holding" (not saved: insert or update on table "loot_placements" violates foreign key constraint)',
      ]);
    });

    it("reports a beat attachment the database refuses instead of swallowing it", async () => {
      const deps = fakeDeps({
        writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })),
        insertBeatAttachments: vi.fn(async () => {
          throw new Error("Invalid monster attachment srd_owlbear");
        }),
      });
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            quests: [usable("q1", { title: "X", beats: [{ key: "b1", title: "Fight", kind: "combat", dm_content: "", monster_names: ["Owlbear"] }] })],
            monsters: [usable("m1", { name: "Owlbear" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["quests", new Map([["q1", CREATE]])],
            ["monsters", new Map([["m1", { action: "link", candidate: { targetId: "srd_owlbear", source: "library", name: "Owlbear", matchKind: "exact", detail: null, distance: null, verdict: null } }]])],
          ]),
        }),
        deps,
      );

      expect(report.unresolvedLinks).toEqual(['Beat "Fight" → monster "Owlbear" (not saved: Invalid monster attachment srd_owlbear)']);
    });

    it("never consumes quota for a library link: a monsters kind of pure links inserts nothing and stops at nothing", async () => {
      const deps = fakeDeps();
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: { monsters: [usable("m1", { name: "Goblin" }), usable("m2", { name: "Orc" })] },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            [
              "monsters",
              new Map([
                ["m1", { action: "link", candidate: { targetId: "srd_goblin", source: "library", name: "Goblin", matchKind: "exact", detail: null, distance: null, verdict: null } }],
                ["m2", { action: "link", candidate: { targetId: "srd_orc", source: "library", name: "Orc", matchKind: "exact", detail: null, distance: null, verdict: null } }],
              ]),
            ],
          ]),
        }),
        deps,
      );

      expect(deps.insertRow).not.toHaveBeenCalledWith("monsters", expect.anything());
      expect(report.perKind.monsters).toMatchObject({ imported: 0, linked: 2, stoppedAtQuota: false });
      expect(report.unresolvedLinks).toEqual([]);
    });
  });

  describe("a room's own item_names — loot lives in the room, not on a beat (#site-workbench)", () => {
    it("places a campaign-sourced item as location-homed loot for a CREATEd room", async () => {
      const deps = fakeDeps();
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            locations: [usable("r1", { name: "M1. Tool Room", location_type: "room", item_names: ["Rusty Pick"] })],
            items: [usable("i1", { name: "Rusty Pick" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["locations", new Map([["r1", CREATE]])],
            ["items", new Map([["i1", CREATE]])],
          ]),
        }),
        deps,
      );

      expect(rowsOf(deps.insertLootPlacements)).toContainEqual(
        expect.objectContaining({ home: { location_id: "locations-1" }, kind: "item", item_ref: "items-1", label: "Rusty Pick" }),
      );
      // The room has no parent on this page, so it's downgraded to `other`
      // (unrelated to this test — see the "locations: parent_name" describe
      // block below); its loot resolves regardless of that downgrade.
      expect(report.unresolvedLinks).toEqual([expect.stringContaining("M1. Tool Room")]);
    });

    it("still places the room's loot when the room itself was LINKED to an existing row", async () => {
      const deps = fakeDeps();
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            locations: [usable("r1", { name: "M1. Tool Room", location_type: "room", item_names: ["Rusty Pick"] })],
            items: [usable("i1", { name: "Rusty Pick" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            [
              "locations",
              new Map([
                ["r1", { action: "link", candidate: { targetId: "existing-room", source: "campaign", name: "Tool Room", matchKind: "contains", detail: null, distance: null, verdict: null } }],
              ]),
            ],
            ["items", new Map([["i1", CREATE]])],
          ]),
        }),
        deps,
      );

      expect(rowsOf(deps.insertLootPlacements)).toContainEqual(
        expect.objectContaining({ home: { location_id: "existing-room" }, kind: "item", item_ref: "items-1", label: "Rusty Pick" }),
      );
    });

    it("places a room's loot by library reference when the item resolves to a shared-library row", async () => {
      const deps = fakeDeps();
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            locations: [usable("r1", { name: "M1. Tool Room", location_type: "room", item_names: ["Bag of Holding"] })],
            items: [usable("i1", { name: "Bag of Holding" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["locations", new Map([["r1", CREATE]])],
            ["items", new Map([["i1", { action: "link", candidate: { targetId: "srd_bag_of_holding", source: "library", name: "Bag of Holding", matchKind: "exact", detail: null, distance: null, verdict: null } }]])],
          ]),
        }),
        deps,
      );

      expect(rowsOf(deps.insertLootPlacements)).toContainEqual(
        expect.objectContaining({ home: { location_id: "locations-1" }, kind: "item", item_ref: "srd_bag_of_holding", label: "Bag of Holding" }),
      );
    });

    it("contributes no loot for an ignored or undecided room — absence is not consent", async () => {
      const deps = fakeDeps();
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            locations: [usable("r1", { name: "M1. Tool Room", location_type: "room", item_names: ["Rusty Pick"] })],
            items: [usable("i1", { name: "Rusty Pick" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["locations", new Map([["r1", IGNORE]])],
            ["items", new Map([["i1", CREATE]])],
          ]),
        }),
        deps,
      );

      expect(deps.insertLootPlacements).not.toHaveBeenCalled();
      expect(report.unresolvedLinks).toEqual([]);
    });
  });

  describe("a beat does not re-list what its site's rooms already hold (#site-workbench)", () => {
    it("skips an encounter and an item the site's own room already holds, but still attaches an encounter staged elsewhere", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            locations: [
              usable("site", { name: "Sunless Citadel", location_type: "dungeon" }),
              usable("room", { name: "M1. Guardroom", location_type: "room", parent_name: "Sunless Citadel", item_names: ["Rusty Pick"] }),
            ],
            items: [usable("i1", { name: "Rusty Pick" }), usable("i2", { name: "Torch" })],
            encounters: [
              usable("e1", { name: "Guardroom Fight", location_name: "M1. Guardroom" }),
              usable("e2", { name: "Ambush on the Road" }),
            ],
            quests: [
              usable("q1", {
                title: "The Mine",
                beats: [
                  {
                    key: "b1",
                    title: "Explore the mine",
                    kind: "explore",
                    dm_content: "",
                    location_name: "Sunless Citadel",
                    encounter_names: ["Guardroom Fight", "Ambush on the Road"],
                    item_names: ["Rusty Pick", "Torch"],
                  },
                ],
              }),
            ],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["locations", new Map([["site", CREATE], ["room", CREATE]])],
            ["items", new Map([["i1", CREATE], ["i2", CREATE]])],
            ["encounters", new Map([["e1", CREATE], ["e2", CREATE]])],
            ["quests", new Map([["q1", CREATE]])],
          ]),
        }),
        deps,
      );

      // The room keeps its own loot, homed on the room itself.
      const lootCalls = rowsOf(deps.insertLootPlacements);
      expect(lootCalls).toContainEqual(expect.objectContaining({ home: { location_id: "locations-2" }, item_ref: "items-1", label: "Rusty Pick" }));

      // The beat staged at the site does NOT re-list the room's own fight...
      const attachmentCalls = rowsOf(deps.insertBeatAttachments);
      expect(attachmentCalls.find((a) => a.ref_id === "encounters-1")).toBeUndefined(); // Guardroom Fight
      // ...or the room's own loot, as a second, beat-homed placement.
      expect(lootCalls.find((l) => l.item_ref === "items-1" && "beat_id" in l.home)).toBeUndefined();

      // But an encounter staged elsewhere (not the site, not one of its
      // rooms) still attaches to the beat exactly as it always has...
      expect(attachmentCalls).toContainEqual(expect.objectContaining({ attachment_type: "encounter", ref_id: "encounters-2" }));
      // ...and so does an item that was never the site's own room loot.
      expect(lootCalls).toContainEqual(expect.objectContaining({ home: { beat_id: "beat-1", quest_id: "quests-1" }, item_ref: "items-2", label: "Torch" }));

      // The skip is silent — it is not a failure the DM needs reported.
      expect(report.unresolvedLinks.some((m) => m.includes("Rusty Pick") || m.includes("Guardroom Fight"))).toBe(false);
    });

    it("treats a beat staged at one room as covering the whole site: the sibling room's fight is not re-listed", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            locations: [
              usable("site", { name: "Sunless Citadel", location_type: "dungeon" }),
              usable("r1", { name: "M1. Guardroom", location_type: "room", parent_name: "Sunless Citadel" }),
              usable("r2", { name: "M2. Armoury", location_type: "room", parent_name: "Sunless Citadel" }),
            ],
            encounters: [usable("e1", { name: "Armoury Fight", location_name: "M2. Armoury" })],
            quests: [
              usable("q1", {
                title: "The Mine",
                beats: [{ key: "b1", title: "Hold the guardroom", kind: "combat", dm_content: "", location_name: "M1. Guardroom", encounter_names: ["Armoury Fight"] }],
              }),
            ],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["locations", new Map([["site", CREATE], ["r1", CREATE], ["r2", CREATE]])],
            ["encounters", new Map([["e1", CREATE]])],
            ["quests", new Map([["q1", CREATE]])],
          ]),
        }),
        deps,
      );
      expect(rowsOf(deps.insertBeatAttachments).find((a) => a.attachment_type === "encounter")).toBeUndefined();
    });

    it("does not skip anything for a beat staged at a location that is neither a site nor a room", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            locations: [usable("l1", { name: "The Rusty Anchor", location_type: "tavern" })],
            encounters: [usable("e1", { name: "Tavern Brawl", location_name: "The Rusty Anchor" })],
            quests: [
              usable("q1", {
                title: "A Quiet Drink",
                beats: [
                  {
                    key: "b1",
                    title: "The brawl breaks out",
                    kind: "combat",
                    dm_content: "",
                    location_name: "The Rusty Anchor",
                    encounter_names: ["Tavern Brawl"],
                  },
                ],
              }),
            ],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["locations", new Map([["l1", CREATE]])],
            ["encounters", new Map([["e1", CREATE]])],
            ["quests", new Map([["q1", CREATE]])],
          ]),
        }),
        deps,
      );

      // "The Rusty Anchor" has no rooms of its own in this sweep, so the
      // site/room skip never applies — the encounter attaches normally even
      // though it's staged at the exact same location as the beat.
      expect(rowsOf(deps.insertBeatAttachments)).toContainEqual(expect.objectContaining({ attachment_type: "encounter", ref_id: "encounters-1" }));
    });
  });

  describe("locations: parent_name resolved at insert, not the linking phase (guard_location_room_parent)", () => {
    it("resolves a room's parent to a dungeon created in the same sweep, regardless of page order", async () => {
      const deps = fakeDeps();
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            locations: [
              usable("room", { name: "M1. Tool Room", location_type: "room", parent_name: "Sunless Citadel" }),
              usable("dungeon", { name: "Sunless Citadel", location_type: "dungeon" }),
            ],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["locations", new Map([["room", CREATE], ["dungeon", CREATE]])],
          ]),
        }),
        deps,
      );

      expect(report.unresolvedLinks).toEqual([]);
      const calls = (deps.insertRow as ReturnType<typeof vi.fn>).mock.calls as [ImportEntityKind, Record<string, unknown>][];
      // Parents-first: the dungeon (no parent of its own) must be attempted
      // before the room, even though the room was listed first on the page.
      expect(calls[0]![1]).toMatchObject({ name: "Sunless Citadel" });
      expect(calls[1]![1]).toMatchObject({ name: "M1. Tool Room", parent_id: "locations-1", location_type: "room" });
    });

    it("resolves a room's parent against an existing campaign location fetched via fetchNameLookup", async () => {
      const deps = fakeDeps({
        fetchNameLookup: vi.fn(async (kind: ImportEntityKind): Promise<readonly NameLookupRow[]> =>
          kind === "locations" ? [{ id: "existing-dungeon", name: "Sunless Citadel", locationType: "dungeon" }] : [],
        ),
      });
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: { locations: [usable("room", { name: "M1. Tool Room", location_type: "room", parent_name: "Sunless Citadel" })] },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["locations", new Map([["room", CREATE]])]]),
        }),
        deps,
      );

      expect(report.unresolvedLinks).toEqual([]);
      expect(deps.insertRow).toHaveBeenCalledWith("locations", expect.objectContaining({ parent_id: "existing-dungeon" }));
    });

    it("downgrades an interior row with no resolvable holder parent to 'other', and reports why", async () => {
      const deps = fakeDeps();
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: { locations: [usable("room", { name: "A Lonely Cell", location_type: "room" })] },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["locations", new Map([["room", CREATE]])]]),
        }),
        deps,
      );

      expect(report.unresolvedLinks).toContainEqual(expect.stringContaining('Location "A Lonely Cell"'));
      expect(deps.insertRow).toHaveBeenCalledWith("locations", expect.objectContaining({ location_type: "other", parent_id: null }));
      expect(report.perKind.locations?.imported).toBe(1); // still lands, just detached and retyped
    });

    it("still resolves a non-interior location's parent normally, untouched by the room guard", async () => {
      const deps = fakeDeps({
        fetchNameLookup: vi.fn(async (kind: ImportEntityKind): Promise<readonly NameLookupRow[]> =>
          kind === "locations" ? [{ id: "waterdeep-id", name: "Waterdeep", locationType: "city" }] : [],
        ),
      });
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: { locations: [usable("d1", { name: "Dock Ward", location_type: "district", parent_name: "Waterdeep" })] },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["locations", new Map([["d1", CREATE]])]]),
        }),
        deps,
      );

      expect(deps.insertRow).toHaveBeenCalledWith("locations", expect.objectContaining({ parent_id: "waterdeep-id", location_type: "district" }));
    });
  });

  describe("encounter combatants (moved into the single linking phase)", () => {
    it("resolves combatants against the sweep's own registry before falling back to the RPC", async () => {
      const deps = fakeDeps({
        resolveMonsterNames: vi.fn(async (names: readonly string[]) => {
          expect(names).toEqual(["Owlbear"]); // "Kobold" is already covered by the sweep's own registry
          return new Map([["Owlbear", { targetId: "mon-owlbear-rpc" }]]);
        }),
      });

      const insertRow = vi.fn(async (kind: ImportEntityKind): Promise<InsertRowOutcome> => ({ status: "inserted", id: `${kind}-1` }));

      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            monsters: [usable("m1", { name: "Kobold" })],
            encounters: [usable("e1", { name: "Ambush", combatants: [{ name: "Kobold", count: 2 }, { name: "Owlbear", count: 1 }] })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["monsters", new Map([["m1", CREATE]])],
            ["encounters", new Map([["e1", CREATE]])],
          ]),
        }),
        { ...deps, insertRow },
      );

      const [, resolved] = (deps.updateEncounterCombatants as ReturnType<typeof vi.fn>).mock.calls[0]!;
      expect(resolved).toEqual([
        expect.objectContaining({ monster_id: "monsters-1", custom_name: null }),
        expect.objectContaining({ monster_id: "mon-owlbear-rpc", custom_name: null }),
      ]);
      expect(report.unresolvedLinks).toEqual([]);
    });

    it("does not rewrite the combatants of an encounter that has none", async () => {
      const deps = fakeDeps();
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: { encounters: [usable("e1", { name: "Quiet room", combatants: [] })] },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["encounters", new Map([["e1", CREATE]])]]),
        }),
        deps,
      );
      expect(deps.updateEncounterCombatants).not.toHaveBeenCalled();
    });

    it("reports a combatant matching nothing, keyed by the encounter's own name", async () => {
      const deps = fakeDeps();
      const report = await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: { encounters: [usable("e1", { name: "Ambush", combatants: [{ name: "Nobody", count: 1 }] })] },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["encounters", new Map([["e1", CREATE]])]]),
        }),
        deps,
      );
      expect(report.unresolvedLinks).toContain('Encounter "Ambush" → combatant "Nobody"');
    });

    // #951: the RPC is keyed by the queried name, so every encounter's
    // unresolved names go in one call rather than one call per encounter.
    it("asks the RPC once for every encounter's names", async () => {
      const deps = fakeDeps({
        resolveMonsterNames: vi.fn(async () => new Map([
          ["Owlbear", { targetId: "mon-owlbear" }],
          ["Troll", { targetId: "mon-troll" }],
        ])),
      });
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            encounters: [
              usable("e1", { name: "Ambush", combatants: [{ name: "Owlbear", count: 1 }] }),
              usable("e2", { name: "Bridge", combatants: [{ name: "Troll", count: 1 }, { name: "Owlbear", count: 2 }] }),
            ],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([["encounters", new Map([["e1", CREATE], ["e2", CREATE]])]]),
        }),
        deps,
      );

      expect(deps.resolveMonsterNames).toHaveBeenCalledTimes(1);
      expect([...vi.mocked(deps.resolveMonsterNames).mock.calls[0]![0]].sort()).toEqual(["Owlbear", "Troll"]);
      expect(deps.updateEncounterCombatants).toHaveBeenCalledTimes(2);
    });
  });

  describe("one write per kind of row (#951)", () => {
    function twoNpcBeatInput(): ImportSweepInput {
      return input({
        entitiesByKind: {
          quests: [usable("q1", { title: "X", beats: [
            { key: "b1", title: "Parley", kind: "social", dm_content: "", npc_names: ["Father Corvin", "Old Gaffer", "Father Corvin"] },
          ] })],
          npcs: [usable("n1", { name: "Father Corvin" }), usable("n2", { name: "Old Gaffer" })],
        },
        decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
          ["quests", new Map([["q1", CREATE]])],
          ["npcs", new Map([["n1", CREATE], ["n2", CREATE]])],
        ]),
      });
    }

    it("attaches an NPC a beat names twice only once, so the unique attachment never refuses the batch", async () => {
      const deps = fakeDeps({ writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })) });
      await runImportSweep(IMPORT_ROW, twoNpcBeatInput(), deps);

      expect(deps.insertBeatAttachments).toHaveBeenCalledTimes(1);
      expect(rowsOf(deps.insertBeatAttachments).map((a) => [a.ref_id, a.sort_order])).toEqual([
        ["npcs-1", 0],
        ["npcs-2", 1],
      ]);
    });

    it("keeps every attachment but the one the database refuses, and reports that one", async () => {
      const deps = fakeDeps({
        writeQuestSpine: vi.fn(async () => ({ beatIdByKey: new Map([["b1", "beat-1"]]) })),
        insertBeatAttachments: vi.fn(async (rows: BeatAttachmentWrite[]) => {
          if (rows.some((row) => row.ref_id === "npcs-2")) throw { message: "Invalid npc attachment" };
        }),
      });
      const report = await runImportSweep(IMPORT_ROW, twoNpcBeatInput(), deps);

      // The batch, then each row on its own.
      expect(deps.insertBeatAttachments).toHaveBeenCalledTimes(3);
      expect(report.unresolvedLinks).toEqual(['Beat "Parley" → npc "Old Gaffer" (not saved: Invalid npc attachment)']);
    });

    it("hands every resolved link to one call", async () => {
      const deps = fakeDeps();
      await runImportSweep(
        IMPORT_ROW,
        input({
          entitiesByKind: {
            factions: [usable("f1", { name: "The Watch", location_names: ["Dock Ward"] })],
            npcs: [usable("n1", { name: "Reyes", faction_name: "The Watch" }), usable("n2", { name: "Ilsa", faction_name: "The Watch" })],
            locations: [usable("l1", { name: "Dock Ward" })],
          },
          decisions: new Map<ImportEntityKind, Map<string, ImportDecision>>([
            ["factions", new Map([["f1", CREATE]])],
            ["npcs", new Map([["n1", CREATE], ["n2", CREATE]])],
            ["locations", new Map([["l1", CREATE]])],
          ]),
        }),
        deps,
      );

      expect(deps.applyLinkResolutions).toHaveBeenCalledTimes(1);
      expect(rowsOf(deps.applyLinkResolutions)).toHaveLength(2);
    });
  });

  it("links the family a page names, from either end, as one parent link per pair", async () => {
    const insertKinLinks = vi.fn(async () => {});
    const deps = fakeDeps({ insertKinLinks });
    const report = await runImportSweep(
      IMPORT_ROW,
      {
        entitiesByKind: {
          npcs: [
            usable("baron", { name: "Baron Vargas", kin: [{ name: "Izek", relation: "child" }, { name: "Nobody Known", relation: "spouse" }] }),
            usable("izek", { name: "Izek", kin: [{ name: "Baron Vargas", relation: "parent" }, { name: "Izek", relation: "sibling" }] }),
          ],
        },
        decisions: new Map([["npcs", new Map([["baron", CREATE], ["izek", CREATE]])]]),
        parentQuestId: null,
        sourceTitle: null,
      },
      deps,
    );

    // npcs-1 is the Baron, npcs-2 is Izek: the Baron is Izek's parent, written once.
    expect(rowsOf(insertKinLinks)).toEqual([
      expect.objectContaining({
        campaign_id: CAMPAIGN_ID,
        kind: "parent",
        from_npc_id: "npcs-1",
        to_npc_id: "npcs-2",
        ai_provenance: IMPORT_ROW.ai_provenance,
      }),
    ]);
    expect(report.unresolvedKin).toBe(1);
    expect(report.unresolvedLinks).toEqual([]);
  });

  it("counts a refused kin pair instead of failing the import", async () => {
    const insertKinLinks = vi.fn(async () => {
      throw new Error("duplicate key value violates unique constraint");
    });
    const report = await runImportSweep(
      IMPORT_ROW,
      {
        entitiesByKind: {
          npcs: [
            usable("a", { name: "Aldo", kin: [{ name: "Brin", relation: "spouse" }] }),
            usable("b", { name: "Brin" }),
          ],
        },
        decisions: new Map([["npcs", new Map([["a", CREATE], ["b", CREATE]])]]),
        parentQuestId: null,
        sourceTitle: null,
      },
      fakeDeps({ insertKinLinks }),
    );
    expect(report.unresolvedKin).toBe(1);
    expect(report.perKind.npcs?.imported).toBe(2);
  });
});

describe("buildSiteRoomIndex", () => {
  const room = (name: string, parent_name?: string) => ({ data: { name, parent_name } });
  const ids = new Map([["cave", "id-cave"], ["tunnel", "id-tunnel"]]);

  it("pairs a room with the site named as its parent, both ways round", () => {
    const index: SiteRoomIndex = buildSiteRoomIndex([room("Tunnel", "Cave")], ids);
    expect(index.siteIdOfRoom.get("id-tunnel")).toBe("id-cave");
    expect([...(index.roomIdsOfSite.get("id-cave") ?? [])]).toEqual(["id-tunnel"]);
  });

  it("makes no site of a place that names itself as its parent, or whose parent never landed", () => {
    const index = buildSiteRoomIndex([room("Cave", "Cave"), room("Tunnel", "Ruins")], ids);
    expect(index.siteIdOfRoom.size).toBe(0);
    expect(index.roomIdsOfSite.size).toBe(0);
  });
});

describe("resolveLocationLoot", () => {
  it("records room loot only for the placements the database kept", async () => {
    const recorded: [string, string][] = [];
    const items = [{ id: "item-1", name: "Silver bell", source: "campaign" as const }, { id: "item-2", name: "Candle", source: "campaign" as const }];
    const unresolved: string[] = [];
    const insertLootPlacements = vi.fn(async (rows: { item_ref: string }[]) => {
      // The batch is refused; the row-by-row retry refuses only the bell.
      if (rows.length > 1 || rows[0]?.item_ref === "item-1") throw new Error("violates foreign key");
    });
    await resolveLocationLoot(
      [{ locationId: "loc-1", locationName: "Crypt", itemNames: ["Silver bell", "Candle"] }],
      items,
      CAMPAIGN_ID,
      { insertLootPlacements },
      unresolved,
      () => {},
      (locationId, itemId) => recorded.push([locationId, itemId]),
    );
    expect(recorded).toEqual([["loc-1", "item-2"]]);
    expect(unresolved).toHaveLength(1);
    expect(unresolved[0]).toContain('item "Silver bell"');
  });
});

describe("runImportSweep: deities and canon (#1226)", () => {
  const decide = (kind: ImportEntityKind, ref: string, decision: ImportDecision = CREATE) => new Map([[kind, new Map([[ref, decision]])]]);

  it("imports a deity into the deities table", async () => {
    const deps = fakeDeps();
    const report = await runImportSweep(
      IMPORT_ROW,
      input({ entitiesByKind: { deities: [usable("d1", { name: "Bell-Note", portfolio: "bells" })] }, decisions: decide("deities", "d1") }),
      deps,
    );
    expect(report.perKind.deities).toMatchObject({ planned: 1, imported: 1 });
    expect(deps.insertRow).toHaveBeenCalledWith("deities", expect.objectContaining({ name: "Bell-Note", campaign_id: CAMPAIGN_ID, audience: "nobody", audience_members: [] }));
  });

  it("writes a truth's known_to as a tie to the person it names, and reports a name that matches nothing instead of linking it", async () => {
    const deps = fakeDeps({
      fetchNameLookup: vi.fn(async (kind: ImportEntityKind) => (kind === "npcs" ? [{ id: "npc-tam", name: "Tam" }] : [])),
    });
    const report = await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: { canon: [usable("c1", { title: "The bridge was never built by the Ferrymen", part: "truth", knowledge: "some", known_to: ["Tam", "Ghost Name"] })] },
        decisions: decide("canon", "c1"),
      }),
      deps,
    );
    const links = rowsOf(vi.mocked(deps.insertWorldLinks));
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ from_kind: "canon", from_canon_entry_id: "canon-1", to_kind: "npc", to_npc_id: "npc-tam", type: "known_to" });
    expect(report.unresolvedLinks).toEqual(['Canon entry "The bridge was never built by the Ferrymen" → who knows it "Ghost Name"']);
  });

  it("never writes a canon entry's line or veil, and writes the children under the entry it created", async () => {
    const deps = fakeDeps();
    await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: {
          canon: [
            usable("c1", { title: "Never harm a child", part: "premise", premise_kind: "line" }),
            usable("c2", { title: "The Ferrymen", part: "force", wants: "the bridge", steps: ["buy it"] }),
          ],
        },
        decisions: new Map([["canon", new Map([["c1", CREATE], ["c2", CREATE]])]]),
      }),
      deps,
    );
    const inserted = vi.mocked(deps.insertRow).mock.calls.filter(([kind]) => kind === "canon").map(([, row]) => row);
    expect(inserted[0]).toMatchObject({ part: "premise" });
    expect(inserted[0]!.premise_kind).not.toBe("line");
    const stepCalls = vi.mocked(deps.insertCanonRows).mock.calls.filter(([table]) => table === "canon_force_steps");
    expect(stepCalls).toHaveLength(1);
    expect(stepCalls[0]![1]).toEqual([expect.objectContaining({ force_id: "canon-2", title: "buy it", campaign_id: CAMPAIGN_ID })]);
  });

  // Bug caught: a book's force-quest rows still written to the table the rename removed, or under the old `force_id` column.
  it("writes a force's quest links to canon_entry_quests under entry_id", async () => {
    const deps = fakeDeps();
    await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: {
          quests: [usable("q1", { title: "The Sunken Bell" })],
          canon: [usable("c1", { title: "The Ferrymen", part: "force", wants: "the bridge", quests: ["The Sunken Bell"] })],
        },
        decisions: new Map([["quests", new Map([["q1", CREATE]])], ["canon", new Map([["c1", CREATE]])]]),
      }),
      deps,
    );
    const calls = vi.mocked(deps.insertCanonRows).mock.calls.filter(([table]) => table === "canon_entry_quests");
    expect(calls).toHaveLength(1);
    expect(calls[0]![1]).toEqual([{ campaign_id: CAMPAIGN_ID, entry_id: "canon-1", quest_id: "quests-1" }]);
  });

  it("writes no children for a canon entry the DM linked to an existing one", async () => {
    const deps = fakeDeps();
    await runImportSweep(
      IMPORT_ROW,
      input({
        entitiesByKind: { canon: [usable("c1", { title: "The Ferrymen", part: "force", steps: ["buy it"] })] },
        decisions: decide("canon", "c1", { action: "link", candidate: { targetId: "canon-existing", source: "campaign", name: "The Ferrymen", matchKind: "exact", detail: null, distance: null, verdict: null } }),
      }),
      deps,
    );
    expect(deps.insertRow).not.toHaveBeenCalled();
    expect(deps.insertCanonRows).not.toHaveBeenCalled();
  });

  it("names a canon child a refused write could not save, and keeps going", async () => {
    const deps = fakeDeps({
      insertCanonRows: vi.fn(async (table: string) => {
        if (table === "canon_force_steps") throw new Error("refused");
      }),
    });
    const report = await runImportSweep(
      IMPORT_ROW,
      input({ entitiesByKind: { canon: [usable("c1", { title: "The Ferrymen", part: "force", steps: ["buy it"] })] }, decisions: decide("canon", "c1") }),
      deps,
    );
    expect(report.unresolvedLinks).toContain('Canon: "buy it" was not saved');
    expect(deps.markComplete).toHaveBeenCalled();
  });
});
