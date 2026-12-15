import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { AskProposal } from "@edge-shared/agent/askContract";

const mocks = vi.hoisted(() => ({ generate: vi.fn() }));
const state = vi.hoisted(() => ({ canGenerate: true, affordable: true, busy: false, multiplier: 1.5 }));

vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => ({
    get canGenerate() { return state.canGenerate; },
    activeCampaign: { name: "Sugarwell" },
    activeCampaignId: "c1",
  }),
}));
vi.mock("@/composables/ai/useAiCredits", () => ({
  useAiCredits: () => ({ costOf: () => 3, affordable: () => state.affordable }),
}));
vi.mock("@/composables/ai/useProviderConfig", () => ({ useProviderConfig: () => ({ audioMultiplierFor: () => state.multiplier }) }));
vi.mock("@/composables/ai/useCampaignProviders", () => ({
  useCampaignProviders: () => ({
    imageProvider: ref("openai"),
    textCredits: (base: number) => base, imageCredits: (base: number) => base,
  }),
}));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => true }) }));
vi.mock("@/ai/aiGeneratorRegistry", () => ({ isAnyAiGenerating: { get value() { return state.busy; } } }));
const music = vi.hoisted(() => ({ error: { value: null as string | null }, completedEntityId: { value: null as string | null } }));
vi.mock("@/ai/useMusicGeneration", () => ({
  useMusicGeneration: () => ({ generate: mocks.generate, error: music.error, completedEntityId: music.completedEntityId }),
}));

// The people and places a description names: what the card's @ resolves to (read by `parseSceneEntities`, tested there).
// `byText` answers per description, as the real resolver does; `entities` and `loading` are the default for any other.
type Mentioned = { label: string; portraitUrl: string | null; textDescription: string | null };
const scene = vi.hoisted(() => ({ entities: [] as Mentioned[], loading: false, byText: {} as Record<string, { entities: Mentioned[]; loading: boolean }> }));
vi.mock("@/ai/ask/askSceneMentions", () => ({
  useAskSceneResolver: () => ({
    resolve: (text: string) => scene.byText[text] ?? { entities: text.includes("@") ? scene.entities : [], loading: text.includes("@") && scene.loading },
  }),
}));

const { useMusicTrackAskAdapter } = await import("./musicTrackAskAdapter");
const { useMusicTrackQuote } = await import("@/composables/ai/quotes/musicTrackQuote");

const proposal = (inputs: Record<string, unknown> = {}, concept = "Rain on a tavern roof"): AskProposal => ({
  proposalId: "p1", generator: "music_track", concept, inputs,
});

describe("useMusicTrackAskAdapter", () => {
  beforeEach(() => {
    mocks.generate.mockReset().mockResolvedValue(true);
    music.error.value = null;
    music.completedEntityId.value = "s9";
    scene.entities = [];
    scene.loading = false;
    scene.byText = {};
    Object.assign(state, { canGenerate: true, affordable: true, busy: false, multiplier: 1.5 });
  });

  it("quotes the Generate tab's price: the row times the audio multiplier, rounded up", () => {
    const adapter = useMusicTrackAskAdapter();
    expect(adapter.quote(proposal()).total).toBe(useMusicTrackQuote()().total);
    expect(adapter.quote(proposal()).total).toBe(5);
  });

  it("blocks on AI off, a short balance, and an empty description", () => {
    const adapter = useMusicTrackAskAdapter();
    state.canGenerate = false;
    expect(adapter.quote(proposal()).block?.reason).toBe("system");
    state.canGenerate = true;
    state.affordable = false;
    expect(adapter.quote(proposal()).block?.reason).toBe("credits");
    state.affordable = true;
    expect(adapter.quote(proposal({}, "  ")).block?.reason).toBe("missing");
  });

  // Bug caught: the Generate tab's price and request left the card half-read; each choice of the card reaches the server's body.
  it("sends what the card holds: name, section, one of the three lengths, vocals, and lyrics only when it sings", async () => {
    await useMusicTrackAskAdapter().run(proposal({ name: "Weir at dusk", category: "music", length_seconds: "180", vocals: "vocals", lyrics: "[Verse 1]\nRise" }));
    expect(mocks.generate.mock.calls[0][0]).toMatchObject({
      soundName: "Weir at dusk",
      category: "music",
      request: { description: "Rain on a tavern roof", lengthSeconds: 180, vocals: "vocals", lyrics: "[Verse 1]\nRise", imageCount: 0 },
      imageUrls: [],
    });
    await useMusicTrackAskAdapter().run(proposal({ vocals: "choir", lyrics: "x", category: "bagpipes", length_seconds: "100" }));
    const input = mocks.generate.mock.calls[1][0];
    expect(input.request).toMatchObject({ lengthSeconds: 60, vocals: "choir" });
    expect(input.request.lyrics).toBeUndefined();
    expect(input.category).toBe("ambient");
    expect(input.soundName).toBe("Rain on a tavern roof");
  });

  // Bug caught: the three-word vocals became the old yes or no, so a choir was sent as instrumental.
  it("reads the three-word vocals and treats an old yes or no as instrumental", async () => {
    await useMusicTrackAskAdapter().run(proposal({ vocals: true }));
    expect(mocks.generate.mock.calls[0][0].request.vocals).toBe("instrumental");
    expect(useMusicTrackAskAdapter().quote(proposal({ vocals: "choir" })).lines.find((l) => l.label === "Vocals")?.value).toBe("A wordless choir");
  });

  // Bug caught: a mention reached Lyria as its @-token, and its picture and lore never did.
  it("hands the mentioned people's pictures and lore to the job and the description without its tokens", async () => {
    scene.entities = [
      { label: "Vesper", portraitUrl: "https://cdn/v.png", textDescription: "Vesper: a pale ranger" },
      { label: "The weir", portraitUrl: null, textDescription: "The weir" },
    ];
    await useMusicTrackAskAdapter().run(proposal({}, "the grove at night, @Vesper waiting"));
    const input = mocks.generate.mock.calls[0][0];
    expect(input.imageUrls).toEqual(["https://cdn/v.png"]);
    expect(input.request).toMatchObject({
      description: "the grove at night, Vesper waiting",
      imageCount: 1,
      mentions: [{ label: "Vesper", description: "Vesper: a pale ranger" }, { label: "The weir", description: "The weir" }],
    });
    expect(useMusicTrackAskAdapter().quote(proposal({}, "@Vesper")).lines.find((l) => l.label === "Lyria will read")?.value).toBe("1 picture: Vesper");
  });

  it("blocks over ten pictures, over-long lyrics, and while the names are still being read", () => {
    const adapter = useMusicTrackAskAdapter();
    scene.entities = Array.from({ length: 11 }, (_, i) => ({ label: `P${i}`, portraitUrl: `https://cdn/${i}.png`, textDescription: null }));
    expect(adapter.quote(proposal({}, "@P0")).block?.reason).toBe("missing");
    scene.entities = [];
    expect(adapter.quote(proposal({ vocals: "vocals", lyrics: "la ".repeat(1000) })).block?.reason).toBe("missing");
    scene.loading = true;
    expect(adapter.quote(proposal({}, "@Vesper")).block?.reason).toBe("missing");
  });

  // Bug caught: the adapter held one text for every card, so two music cards with different @-mentions rewrote each
  // other's text, quoted each other's pictures, and a run resolved against whichever text was set last.
  it("quotes and runs each card's own @-mentions when two cards are on screen", async () => {
    scene.byText = {
      "@Vesper at the weir": { entities: [{ label: "Vesper", portraitUrl: "https://cdn/v.png", textDescription: "Vesper" }], loading: false },
      "@Orrin in the keep": { entities: [{ label: "Orrin", portraitUrl: "https://cdn/o.png", textDescription: "Orrin" }], loading: false },
    };
    const adapter = useMusicTrackAskAdapter();
    const first = { ...proposal({}, "@Vesper at the weir"), proposalId: "p1" };
    const second = { ...proposal({}, "@Orrin in the keep"), proposalId: "p2" };
    expect(adapter.quote(first).lines.find((l) => l.label === "Lyria will read")?.value).toBe("1 picture: Vesper");
    expect(adapter.quote(second).lines.find((l) => l.label === "Lyria will read")?.value).toBe("1 picture: Orrin");
    expect(adapter.quote(first).lines.find((l) => l.label === "Lyria will read")?.value).toBe("1 picture: Vesper");
    await adapter.run(first);
    expect(mocks.generate.mock.calls[0][0].imageUrls).toEqual(["https://cdn/v.png"]);
  });

  // Bug caught: the card quoted ready while the lore its own text names was still being read.
  it("blocks only the card whose own mentions are still loading", () => {
    scene.byText = {
      "@Vesper at the weir": { entities: [], loading: true },
      "@Orrin in the keep": { entities: [], loading: false },
    };
    const adapter = useMusicTrackAskAdapter();
    expect(adapter.quote(proposal({}, "@Vesper at the weir")).block?.reason).toBe("missing");
    expect(adapter.quote(proposal({}, "@Orrin in the keep")).block).toBeNull();
  });

  // Bug caught: the route was the bare board, the page the DM asked from, so "Open track" went nowhere.
  it("waits for the track and opens the soundboard's library on it", async () => {
    const result = await useMusicTrackAskAdapter().run(proposal());
    expect(result).toMatchObject({ route: "/soundboard?sound=s9", record: { id: "s9" } });
    expect(result.parts[0]).toMatchObject({ ok: true, credits: 5 });
  });

  it("a failed job or another generation running is a failed part, not a throw", async () => {
    mocks.generate.mockResolvedValueOnce(false);
    music.error.value = "Lyria refused the prompt";
    expect((await useMusicTrackAskAdapter().run(proposal())).parts[0]).toMatchObject({ ok: false, error: "Lyria refused the prompt" });
    state.busy = true;
    mocks.generate.mockClear();
    expect((await useMusicTrackAskAdapter().run(proposal())).parts[0].ok).toBe(false);
    expect(mocks.generate).not.toHaveBeenCalled();
  });
});
