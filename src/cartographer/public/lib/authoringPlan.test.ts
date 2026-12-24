import { describe, expect, it } from "vitest";
import { ROTATION_DERIVED, createDraftManifest, createGenerationPlan, enumerateSchemaSlots, rotationFor, rotationsOf, slotId, slotMechanics, upsertManifestSlot, type PackArtBible } from "./authoringPlan";
import { TILE_PACK_SCHEMA, categoryDef, type PackCategory } from "./packSchema";

const bible: PackArtBible = {
  visual_medium: "painterly fantasy game art",
  rendering_conventions: ["orthographic top-down", "even lighting"],
  world_motifs: ["brass constellations"],
  tone_palette: ["midnight blue", "cold starlight"],
  environment_defaults: ["wintry mountains"],
  hard_canon: [],
  exclusions: ["snow"],
  pack_local_theme: "A sunny tropical celestial shrine.",
  campaign_consistency: "adaptive",
  source_campaign_context: "A wintry horror campaign in icy mountains.",
};

function manifest() {
  return createDraftManifest({
    packId: "celestial-observatory",
    name: "Celestial Observatory",
    description: bible.pack_local_theme,
    packVersion: 1,
  });
}

describe("createGenerationPlan", () => {
  it("plans 16 renders for the schema's 19 required slots, the other 3 being rotations", () => {
    const plan = createGenerationPlan({ manifest: manifest(), artBible: bible, now: "2026-08-25T00:00:00.000Z" });

    // The required floor is 19 slots; three of them — wallSegmentV x2 and
    // doorwayV — are their horizontal counterparts turned ninety degrees, so
    // they are produced rather than rendered. A pack pays for 16 and receives
    // 19, and the vertical walls cannot drift from the
    // horizontal ones the way `celestial-observatory`'s did (22px against 14px).
    expect(enumerateSchemaSlots(false)).toHaveLength(19);
    expect(plan.jobs).toHaveLength(16);
    expect(plan.jobs.map((job) => job.id).filter((id) => rotationFor(id))).toEqual([]);
    expect(plan.jobs.filter((job) => job.slot.category === "floor")).toHaveLength(8);
    expect(plan.jobs.filter((job) => job.slot.category === "solidBlock")).toHaveLength(4);
    expect(plan.jobs.filter((job) => job.slot.category === "wallSegmentH")).toHaveLength(2);
    expect(plan.jobs.filter((job) => job.slot.category === "wallSegmentV")).toHaveLength(0);
    expect(plan.schema_version).toBe(TILE_PACK_SCHEMA.version);
    expect(plan.authoring).toEqual({
      default_mode: "interactive-imagegen",
      requires_openai_api_key: false,
      performs_metered_api_calls: false,
    });
    expect(plan.jobs[0]?.execution).toEqual({
      operation: "generate",
      default_mode: "interactive-imagegen",
      production_model_hint: "gpt-image-2.6-sunburst",
      production_quality_hint: "low",
      requested_size: "1024x1024",
      acceptance_policy: "qa-passed-is-final",
      quality_escalation: "manual-only",
    });
  });

  it("keeps raw campaign context as provenance and out of adaptive slot prompts", () => {
    const plan = createGenerationPlan({ manifest: manifest(), artBible: bible });

    expect(plan.art_bible.source_campaign_context).toContain("wintry horror");
    expect(plan.jobs[0]?.prompt.final_prompt).not.toContain("wintry horror");
    expect(plan.jobs[0]?.prompt.final_prompt).not.toContain("wintry mountains");
    expect(plan.jobs[0]?.prompt.final_prompt).toContain("sunny tropical celestial shrine");
  });

  it("preserves job state when rebuilding a resumable plan", () => {
    const first = createGenerationPlan({ manifest: manifest(), artBible: bible, now: "2026-08-25T00:00:00.000Z" });
    const floor = first.jobs[0]!;
    floor.status = "rejected";
    floor.attempts.push({
      at: "2026-08-25T00:01:00.000Z",
      action: "rejected",
      note: "visible seam",
      execution: {
        provider: "openai",
        model: "gpt-image-2",
        quality: "low",
        request_id: "image-request-1",
        input_text_tokens: 252,
        output_image_tokens: 196,
        estimated_cost_usd: 0.00714,
      },
    });

    const rebuilt = createGenerationPlan({
      manifest: manifest(), artBible: bible, existingPlan: first, now: "2026-08-25T00:02:00.000Z",
    });

    expect(rebuilt.jobs[0]).toEqual(floor);
    expect(rebuilt.created_at).toBe(first.created_at);
    expect(rebuilt.updated_at).toBe("2026-08-25T00:02:00.000Z");
  });

  it("refreshes prompts from an edited art bible without losing retry history", () => {
    const first = createGenerationPlan({ manifest: manifest(), artBible: bible });
    first.jobs[0]!.status = "rejected";
    first.jobs[0]!.attempts.push({ at: "2026-08-25T00:01:00.000Z", action: "rejected", note: "too dark" });
    const editedBible = { ...bible, pack_local_theme: "A luminous coral observatory." };

    const rebuilt = createGenerationPlan({ manifest: manifest(), artBible: editedBible, existingPlan: first });

    expect(rebuilt.jobs[0]!.prompt.final_prompt).toContain("luminous coral observatory");
    expect(rebuilt.jobs[0]!.status).toBe("rejected");
    expect(rebuilt.jobs[0]!.attempts).toEqual(first.jobs[0]!.attempts);
  });

  // The schema allows 8-64 floors and 1-3 doorways; bounding the addressable set by
  // `min` made every variant above the minimum impossible to author.
  it("can target any variant the schema allows, not only the required minimum", () => {
    const plan = createGenerationPlan({
      manifest: manifest(),
      artBible: bible,
      selectedSlotIds: ["floor:15", "doorwayH:2"],
    });

    expect(plan.jobs.map((job) => job.id)).toEqual(["floor:15", "doorwayH:2"]);
    expect(enumerateSchemaSlots(false).filter((slot) => slot.category === "floor")).toHaveLength(8);
    expect(enumerateSchemaSlots(true).filter((slot) => slot.category === "floor")).toHaveLength(64);
  });

  it("can target one optional or existing schema slot explicitly", () => {
    const plan = createGenerationPlan({
      manifest: manifest(),
      artBible: bible,
      selectedSlotIds: ["objectChest:0"],
    });

    expect(plan.jobs.map((job) => job.id)).toEqual(["objectChest:0"]);
  });
});

it("encodes runtime wall geometry independently of visual style", () => {
  expect(slotMechanics({ category: "wallSegmentH", variant: 0 })).toMatchObject({
    footprint: "centered-horizontal-edge",
    alpha: "transparent-outside-footprint",
    tileable_edges: ["E", "W"],
  });
});

// wallJoint is full-cell and opaque, and the renderer draws it as a small square
// on the grid intersection. Asking for arms reaching the declared edges put that
// request in the same prompt as "fill the complete square canvas".
it("asks for a filled canvas on wallJoint, matching its own mechanics", () => {
  const plan = createGenerationPlan({
    manifest: manifest(),
    artBible: bible,
    selectedSlotIds: ["wallJoint:CROSS:0"],
  });
  const job = plan.jobs[0]!;

  expect(job.mechanics).toMatchObject({ footprint: "full-cell", alpha: "opaque" });
  expect(job.prompt.category_request).toContain("fills the entire canvas");
  expect(job.prompt.category_request).not.toContain("only the declared");
  expect(job.prompt.constraints).toContain("fill the complete square canvas and tile continuously on every declared tileable edge");
});

it("adds a normalized slot at its canonical manifest URL", () => {
  const draft = manifest();
  upsertManifestSlot(draft, { category: "wallSegmentH", variant: 0 }, 1234);

  expect(draft.assets.wallSegmentH).toEqual([{ variant: 0, url: "wallSegmentH/0.webp", byteSize: 1234 }]);
});

describe("categoryRequest coverage (#902)", () => {
  /** Every legal slot, one per (category, side), planned in one go. */
  function everyCategoryPlan() {
    const slots = enumerateSchemaSlots(true);
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const slot of slots) {
      const key = `${slot.category}:${slot.side ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ids.push(slotId(slot));
    }
    return createGenerationPlan({
      manifest: createDraftManifest({ packId: "t", name: "T", description: "d", packVersion: 1 }),
      artBible: bible,
      selectedSlotIds: ids,
    });
  }

  /**
   * The regression #902 is about. Every optional category used to share one
   * fallback branch, so neighbouring categories differed by a single noun —
   * `rubble` and `debris` generated as the same picture, and 23 glyphs that a
   * DM must tell apart were described identically.
   */
  it("gives every category its own art direction, with none left on the fallback", () => {
    const jobs = everyCategoryPlan().jobs;
    const fallback = jobs.filter((job) => / overlay centred in one tile\./.test(job.prompt.category_request));
    expect(fallback.map((job) => job.id), "categories still sharing the generic fallback branch").toEqual([]);
  });

  it("never describes two different categories the same way", () => {
    const byRequest = new Map<string, string[]>();
    for (const job of everyCategoryPlan().jobs) {
      // Strip the per-variant sentence; it varies by number, not by subject.
      const subject = job.prompt.category_request.replace(/Variant \d+;.*$/, "").trim();
      byRequest.set(subject, [...(byRequest.get(subject) ?? []), job.id]);
    }
    const collisions = [...byRequest.entries()].filter(([, ids]) => new Set(ids.map((i) => i.split(":")[0])).size > 1);
    expect(collisions.map(([, ids]) => ids), "distinct categories sharing one description").toEqual([]);
  });

  it("keeps the pairs that were being confused apart in words", () => {
    const by = new Map(everyCategoryPlan().jobs.map((job) => [job.id.split(":")[0], job.prompt.category_request]));
    // Each pair reads as the same thing unless the prompt says otherwise.
    expect(by.get("rubble")).not.toBe(by.get("debris"));
    expect(by.get("featureRubble")).toMatch(/mound|heap/i);
    expect(by.get("rubble")).toMatch(/scatter|loose/i);
    expect(by.get("objectStatue")).toMatch(/obelisk|plinth/i);
    expect(by.get("featureStatue")).toMatch(/humanoid|robed/i);
    expect(by.get("featureCache")).toMatch(/no lid|no box|buried|mound/i);
    expect(by.get("hazardFlameJet")).toMatch(/no bowl|no housing|bare/i);
  });
});

describe("rotation-derived slots", () => {
  const plan = (ids: string[]) => createGenerationPlan({
    manifest: createDraftManifest({ packId: "t", name: "T", description: "d", packVersion: 1 }),
    artBible: bible,
    selectedSlotIds: ids,
  });

  it("plans the horizontal source when the vertical is asked for", () => {
    expect(plan(["wallSegmentV:0"]).jobs.map((j) => j.id)).toEqual(["wallSegmentH:0"]);
    expect(plan(["doorwayV:0"]).jobs.map((j) => j.id)).toEqual(["doorwayH:0"]);
  });

  it("plans one job when both a source and its rotation are selected", () => {
    expect(plan(["wallSegmentH:0", "wallSegmentV:0"]).jobs.map((j) => j.id)).toEqual(["wallSegmentH:0"]);
  });

  it("collapses all four stair directions onto the north original", () => {
    const ids = plan(["stairsUp:N:0", "stairsUp:E:0", "stairsUp:S:0", "stairsUp:W:0"]).jobs.map((j) => j.id);
    expect(ids).toEqual(["stairsUp:N:0"]);
  });

  it("never lists a derived slot as its own source", () => {
    for (const [id, spec] of Object.entries(ROTATION_DERIVED)) {
      expect(spec.from, `${id} derives from itself`).not.toBe(id);
      expect(rotationFor(spec.from), `${spec.from} is both a source and derived`).toBeNull();
    }
  });

  it("names only slots the schema actually defines", () => {
    const known = new Set(enumerateSchemaSlots(true).map(slotId));
    for (const [id, spec] of Object.entries(ROTATION_DERIVED)) {
      expect(known.has(id), `${id} is not a schema slot`).toBe(true);
      expect(known.has(spec.from), `${spec.from} is not a schema slot`).toBe(true);
    }
  });

  it("round-trips: every derived slot is listed by its source", () => {
    for (const [id, spec] of Object.entries(ROTATION_DERIVED)) {
      expect(rotationsOf(spec.from).map((r) => r.id)).toContain(id);
    }
  });
});

describe("every category states its viewpoint in the subject line (#902)", () => {
  /**
   * The shared rendering conventions and the constraints both say "exact
   * orthographic top-down view", and the doors ignored both — because the
   * PRIMARY REQUEST, the line naming the subject, said only "a closed door",
   * and an unqualified door is a front-facing door to an image model. Every
   * other category restated the viewpoint; the doors were the sole omission
   * and the sole category generating elevations.
   */
  it("names the viewpoint in every category_request", () => {
    const plan = createGenerationPlan({
      manifest: createDraftManifest({ packId: "t", name: "T", description: "d", packVersion: 1 }),
      artBible: bible,
      selectedSlotIds: enumerateSchemaSlots(true).map(slotId),
    });
    const silent = plan.jobs
      .filter((job) => !/seen from directly above|top-down|viewed directly from above/i.test(job.prompt.category_request))
      .map((job) => job.id);
    expect(silent, "categories whose subject line never says where the camera is").toEqual([]);
  });

  it("asks for one leaf, never a pair, and an empty doorway with no door in it", () => {
    const plan = createGenerationPlan({
      manifest: createDraftManifest({ packId: "t", name: "T", description: "d", packVersion: 1 }),
      artBible: bible,
      selectedSlotIds: ["doorwayH:0", "doorLeaf:0"],
    });
    const doorway = plan.jobs.find((job) => job.id === "doorwayH:0")!.prompt.category_request;
    const leaf = plan.jobs.find((job) => job.id === "doorLeaf:0")!.prompt.category_request;
    expect(leaf).toMatch(/one leaf, never a pair/i);
    expect(doorway).toMatch(/empty/i);
    expect(doorway).toMatch(/no door/i);
  });

  it("gives the leaf an edge footprint without tiling, and the new categories their mechanics", () => {
    const leaf = slotMechanics({ category: "doorLeaf", variant: 0 });
    expect(leaf.footprint).toBe("centered-horizontal-edge");
    expect(leaf.alpha).toBe("transparent-outside-footprint");
    expect(leaf.tileable_edges).toEqual([]);
    expect(slotMechanics({ category: "edgeGrateV", variant: 0 }).footprint).toBe("centered-vertical-edge");
    expect(slotMechanics({ category: "curbH", variant: 0 }).footprint).toBe("centered-horizontal-edge");
    expect(slotMechanics({ category: "terrainWater", variant: 0 }).tileable_edges).toEqual(["N", "E", "S", "W"]);
    expect(slotMechanics({ category: "terrainWater", variant: 0 }).alpha).toBe("opaque");
    expect(slotMechanics({ category: "curbPost", variant: 0 }).footprint).toBe("centered-overlay");
    expect(slotMechanics({ category: "wallDecal", variant: 0 }).footprint).toBe("centered-overlay");
  });
});

describe("what each slot's tile must do at its edges", () => {
  const tileable = (category: PackCategory, side?: string) =>
    slotMechanics({ category, variant: 0, ...(side ? { side } : {}) }).tileable_edges;

  it("runs a horizontal strip east-west and a vertical one north-south, and a ground tile on all four", () => {
    expect(slotMechanics({ category: "wallSegmentV", variant: 0 })).toMatchObject({ footprint: "centered-vertical-edge", tileable_edges: ["N", "S"] });
    expect(slotMechanics({ category: "wallSegmentH", variant: 0 }).tileable_edges).toEqual(["E", "W"]);
    expect(tileable("floor")).toEqual(["N", "E", "S", "W"]);
    expect(tileable("doorLeaf")).toEqual([]);
  });

  it("lets a wall joint continue along the arms it joins: the two of an L, all but the missing one of a T, all of a cross", () => {
    expect(tileable("wallJoint", "CROSS")).toEqual(["N", "E", "S", "W"]);
    expect(tileable("wallJoint", "L_NE")).toEqual(["N", "E"]);
    expect(tileable("wallJoint", "L_SW")).toEqual(["S", "W"]);
    // T_N is the joint with no wall to the north (edges.ts classifyJoint), so it continues east, south and west
    expect(tileable("wallJoint", "T_N")).toEqual(["E", "S", "W"]);
    expect(tileable("wallJoint", "T_W")).toEqual(["N", "E", "S"]);
  });

  it("asks for a transparent background only where the tile is a strip or an overlay", () => {
    const constraintsOf = (id: string) =>
      createGenerationPlan({ manifest: manifest(), artBible: bible, selectedSlotIds: [id] }).jobs[0]!.prompt.constraints;
    expect(constraintsOf("floor:0")).toContain("fully opaque output");
    expect(constraintsOf("floor:0").join(" ")).not.toContain("transparent");
    expect(constraintsOf("wallSegmentH:0").join(" ")).toContain("transparent background");
    expect(constraintsOf("wallSegmentH:0").join(" ")).not.toContain("opaque output");
  });
});

describe("what a slot's prompt asks the model to draw", () => {
  const requestOf = (id: string): string =>
    createGenerationPlan({ manifest: manifest(), artBible: bible, selectedSlotIds: [id] }).jobs[0]!.prompt.category_request;

  it("runs a wall along the horizontal axis (a vertical one is this tile turned, never drawn itself)", () => {
    expect(requestOf("wallSegmentH:0")).toMatch(/horizontal axis/);
  });

  it("asks for stairs that go the way their name says", () => {
    expect(requestOf("stairsUp:N:0")).toMatch(/ascending/);
    expect(requestOf("stairsDown:N:0")).toMatch(/descending/);
  });
});

describe("enumerateSchemaSlots", () => {
  it("lists the minimum for a complete pack, or every variant the schema allows, per category", () => {
    for (const include of [false, true]) {
      const slots = enumerateSchemaSlots(include);
      for (const category of Object.keys(TILE_PACK_SCHEMA.categories) as PackCategory[]) {
        const def = categoryDef(category);
        const variants = slots.filter((s) => s.category === category).length;
        if (def.kind === "random") expect(variants, category).toBe(include ? def.max : def.min);
        else if (def.kind === "optional") expect(variants, category).toBe(include ? def.max : 0);
        else expect(variants, category).toBe(include || !def.optional ? def.sides.length * (def.variantsPerSide ?? 1) : 0);
      }
    }
  });
});

describe("upsertManifestSlot", () => {
  it("replaces a slot it already holds instead of adding a second, and keeps the others in side-then-variant order", () => {
    const draft = manifest();
    upsertManifestSlot(draft, { category: "stairsUp", side: "S", variant: 0 }, 10);
    upsertManifestSlot(draft, { category: "stairsUp", side: "N", variant: 1 }, 10);
    upsertManifestSlot(draft, { category: "stairsUp", side: "N", variant: 0 }, 10);
    upsertManifestSlot(draft, { category: "stairsUp", side: "S", variant: 0 }, 99);
    expect(draft.assets.stairsUp!.map((s) => `${s.side}${s.variant}:${s.byteSize}`)).toEqual(["N0:10", "N1:10", "S0:99"]);
  });
});

describe("outdoor bound slots (#1465)", () => {
  it.each(["boundFence", "boundHedge", "boundCliff", "boundPier"] as const)(
    "plans %s as a transparent strip that runs east to west",
    (category) => {
      expect(slotMechanics({ category, variant: 0 })).toMatchObject({
        footprint: "centered-horizontal-edge",
        alpha: "transparent-outside-footprint",
        tileable_edges: ["E", "W"],
      });
    },
  );

  // The rows are the design's table for #1465: a cliff hangs below its line, so "centred narrow band" would be wrong.
  it("tells the model which rows of the tile a cliff may paint", () => {
    const job = createGenerationPlan({ manifest: manifest(), artBible: bible, selectedSlotIds: ["boundCliff:0"] }).jobs[0]!;
    expect(job.prompt.constraints.join(" ")).toContain("from 38% to 88% of the canvas height");
    expect(job.prompt.constraints.join(" ")).not.toContain("narrow band through the exact vertical centre");
    expect(job.prompt.category_request).toMatch(/cliff/i);
  });
});
