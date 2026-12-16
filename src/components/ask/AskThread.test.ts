// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import type { AskProposal } from "@edge-shared/agent/askContract";
import type { AskItem } from "@/composables/ask/useAskConversation";
vi.mock("@/components/ask/AskGreeting.vue", () => ({ default: { template: '<p data-testid="ask-greeting-stub" />' } }));

import AskThread from "./AskThread.vue";

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const proposal: AskProposal = { proposalId: "p1", generator: "npc", concept: "a ferryman", inputs: {} };
const adapters = { adapterFor: () => undefined, hasAdapter: () => false, loadAdapter: async () => undefined, screenFor: () => undefined };
const stubs = { AskQuoteCard: { template: '<section data-testid="ask-quote" />' }, AskResultCard: { template: '<section data-testid="ask-result" />' } };

function thread(items: AskItem[]) {
  return mount(AskThread, { props: { items, adapters }, global: { stubs } });
}

describe("AskThread", () => {
  // Bug caught: the walk's items drawn as nothing (a kind the chain does not know), or its answers not reaching the panel.
  it("draws the walk's question and block and passes their answers up", async () => {
    const stop = { step: "voice", memberId: null, memberName: null } as const;
    const w = mount(AskThread, {
      props: {
        items: [
          { kind: "walk-question", id: 1, stop, text: "How should it sound?", answered: false },
          { kind: "walk-block", id: 2, stop, answer: "warm", phase: "open" },
        ] satisfies AskItem[],
        adapters,
        walk: { active: true, progress: [{ ...stop, state: "todo", current: true }], pitchWritten: true, speciesKept: true, awaiting: stop, drafted: false, spent: 0 },
      },
      global: { stubs: { AskWalkBlock: { template: '<button data-testid="blk" @click="$emit(\'write\', \'x\'); $emit(\'next\')" />', emits: ["write", "next"] } } },
    });
    expect(w.get("[data-testid=walk-question]").text()).toContain("How should it sound?");
    await w.get("[data-testid=blk]").trigger("click");
    expect(w.emitted("walk-write")).toEqual([[2, "x"]]);
    // Next names its block, so the walk settles that section and not whichever was asked last.
    expect(w.emitted("walk-next")).toEqual([[2]]);
    await w.get("[data-testid=walk-skip-question]").trigger("click");
    expect(w.emitted("walk-skip")?.[0]?.[0]).toMatchObject({ step: "voice" });
  });

  // Bug caught: a confirmed run drawn as a live quote (a second press, or no sign it is under way).
  it("holds a running proposal's place with the pending block, not the quote", () => {
    const w = thread([{ kind: "proposal", id: 1, proposal, state: "running", choices: {} }]);
    expect(w.find('[data-testid="ask-pending"]').exists()).toBe(true);
    expect(w.find('[data-testid="ask-quote"]').exists()).toBe(false);
  });

  // Bug caught: a rolled card drawn as nothing (a kind the chain does not know), or its presses reaching the panel without the card's id.
  it("draws a rolled card and passes its presses up with its id", async () => {
    const rolled = { kind: "rolled", id: 7, source: { kind: "only", generator: "trinket" }, phase: "ready", fallbackTitle: "Trinket", noun: "trinket", createLabel: "Add as item", titleKey: null, actions: [], canFleshOut: false, parts: [{ key: "what", label: "What", value: "A bent key", source: null, rollable: true, pinned: false }], doneActions: {}, actionErrors: {} } satisfies AskItem;
    const w = mount(AskThread, { props: { items: [rolled], adapters }, global: { stubs, plugins: [createPinia()] } });
    await w.get('[data-testid="ask-rolled-again"]').trigger("click");
    expect(w.emitted("roll-press")).toEqual([[7, { type: "again" }]]);
  });

  it("draws a proposal still waiting for the DM as its quote", () => {
    const w = thread([{ kind: "proposal", id: 1, proposal, state: "quote", choices: {} }]);
    expect(w.find('[data-testid="ask-quote"]').exists()).toBe(true);
  });

  // Bug caught: "See it below" scrolling nowhere, or to the wrong block.
  it("names where a finished run landed and scrolls down to that block", async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.getAttribute("data-ask-item") ?? "");
    };
    const w = thread([
      { kind: "proposal", id: 1, proposal, state: "done", choices: {}, landedAt: 3 },
      { kind: "user", id: 2, text: "who else lives at the inn?" },
      { kind: "result", id: 3, name: "Bram Perf", noun: "NPC", review: false, record: null, route: "/npcs/b", parts: [] },
    ]);
    expect(w.get('[data-testid="ask-landed"]').text()).toContain("Bram Perf is ready.");
    await w.get('[data-testid="ask-landed-jump"]').trigger("click");
    expect(scrolled).toEqual(["3"]);
  });

  // Bug caught: Again's price read from the wrong place (or never), so the button named a stale or empty cost.
  it("draws a held generation as its preview card, with Again priced by the adapter's quote of the inputs now", async () => {
    const held = {
      id: "encounter", quote: () => ({ lines: [], total: 3, block: null }), preview: async () => { throw new Error("not called"); },
    };
    const w = mount(AskThread, {
      props: {
        items: [
          { kind: "proposal", id: 1, proposal: { ...proposal, generator: "encounter" }, state: "previewing", choices: {}, credits: 3 },
          { kind: "preview", id: 2, proposalItemId: 1, phase: "ready", shown: { title: "Road Ambush", sections: [] }, rows: {} },
        ] satisfies AskItem[],
        adapters: { adapterFor: () => held, hasAdapter: () => false, loadAdapter: async () => undefined, screenFor: () => undefined },
      },
      global: { stubs },
    });
    expect(w.get('[data-testid="ask-fold"]').text()).toContain("Create encounter");
    expect(w.get('[data-testid="ask-preview-again"]').text()).toBe("Again · 3 credits");
    await w.get('[data-testid="ask-preview-create"]').trigger("click");
    await w.get('[data-testid="ask-preview-again"]').trigger("click");
    await w.get('[data-testid="ask-preview-discard"]').trigger("click");
    expect(w.emitted("create")).toEqual([[2]]);
    expect(w.emitted("again")).toEqual([[2]]);
    expect(w.emitted("discard")).toEqual([[2]]);
  });

  // Bug caught: the main button of a hooks or lines preview reading "Suggest quest hooks", an action that is already done.
  it("words the held generation's main button with the generator's own createAction when it has one", () => {
    const held = { id: "quest_hooks", quote: () => ({ lines: [], total: 3, block: null }), preview: async () => { throw new Error("not called"); } };
    const w = mount(AskThread, {
      props: {
        items: [
          { kind: "proposal", id: 1, proposal: { ...proposal, generator: "quest_hooks" }, state: "previewing", choices: {}, credits: 3 },
          { kind: "preview", id: 2, proposalItemId: 1, phase: "ready", shown: { title: "Hooks", sections: [] }, rows: {} },
        ] satisfies AskItem[],
        adapters: { adapterFor: () => held, hasAdapter: () => false, loadAdapter: async () => undefined, screenFor: () => undefined },
      },
      global: { stubs },
    });
    expect(w.get('[data-testid="ask-preview-create"]').text()).toBe("Done");
  });

  // Bug caught: a card a button opened leaving focus on the button, so a keyboard user had to hunt for the dock.
  it("moves focus into a card a button opened, to its concept box first", async () => {
    const w = mount(AskThread, {
      props: { items: [] as AskItem[], adapters },
      global: { stubs: { AskQuoteCard: { template: '<section><h3>Create</h3><textarea data-testid="concept" /><button>Cancel</button></section>' }, AskResultCard: true } },
      attachTo: document.body,
    });
    // Cards open at the top, so scrolling is not under test here.
    Element.prototype.scrollIntoView = () => undefined;
    await w.setProps({ items: [{ kind: "proposal", id: 1, proposal, state: "quote", choices: {}, origin: "button" }] });
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement?.getAttribute("data-testid")).toBe("concept");
    w.unmount();
  });

  // Bug caught: focus landing on a record picker, which opens its list over the card's Roll button (the Wilderness card's Where).
  it("does not focus a record picker, which would open its list", async () => {
    const w = mount(AskThread, {
      props: { items: [] as AskItem[], adapters },
      global: { stubs: { AskQuoteCard: { template: '<section><div data-field="combobox"><input data-testid="picker" role="combobox" /></div><button data-testid="roll">Roll</button></section>' }, AskResultCard: true } },
      attachTo: document.body,
    });
    Element.prototype.scrollIntoView = () => undefined;
    await w.setProps({ items: [{ kind: "proposal", id: 1, proposal, state: "quote", choices: {}, origin: "button" }] });
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement?.getAttribute("data-testid")).toBe("roll");
    w.unmount();
  });

  // Bug caught: the report card's press not reaching the panel with the draft, so the form opens empty.
  it("draws a report as its card and passes the draft up on review", async () => {
    const report = { kind: "bug", where: "Atlas", action: "a", expected: "b", actual: "c" } as const;
    const w = thread([{ kind: "report", id: 1, report }]);
    await w.get('[data-testid="ask-report-review"]').trigger("click");
    expect(w.emitted("review")?.[0]).toEqual([report]);
  });
});

describe("AskThread with AI off (#1449)", () => {
  // Bug: a kind of card is left out of the pass-down and keeps its AI button.
  it("tells every card that can ask a model", () => {
    const told = (name: string) => ({ props: ["aiOff"], template: `<i data-card="${name}" :data-off="String(aiOff)" />` });
    const items = [
      { kind: "proposal", id: 1, proposal, state: "quote", choices: {} },
      { kind: "result", id: 2, name: "Mara", noun: "NPC", review: false, record: null, route: null, parts: [] },
      { kind: "ideas", id: 3, ideas: [], handedOff: [] },
      { kind: "preview", id: 4, proposalItemId: 1, phase: "ready", rows: {}, shown: { title: "T", sections: [] } },
      { kind: "walk-block", id: 5, stop: { step: "voice", memberId: null, memberName: null }, answer: "", phase: "open" },
    ] satisfies AskItem[];
    const w = mount(AskThread, {
      props: { items, adapters, aiOff: true },
      global: { stubs: { AskQuoteCard: told("quote"), AskResultCard: told("result"), AskIdeas: told("ideas"), AskPreviewCard: told("preview"), AskWalkBlock: told("walk") } },
    });
    expect(w.findAll("[data-card]").map((c) => [c.attributes("data-card"), c.attributes("data-off")])).toEqual(
      ["quote", "result", "ideas", "preview", "walk"].map((name) => [name, "true"]),
    );
  });

  // Bug caught: a `weather` item falling through the card chain and drawing nothing.
  it("draws the Weather card for a weather item", async () => {
    const WeatherStub = { template: '<section data-testid="weather-stub" />' };
    vi.doMock("@/components/ask/AskWeatherCard.vue", () => ({ default: WeatherStub }));
    const w = mount(AskThread, { props: { items: [{ kind: "weather", id: 1 }] satisfies AskItem[], adapters }, global: { stubs: { AskWeatherCard: WeatherStub } } });
    await new Promise((r) => setTimeout(r));
    expect(w.find('[data-testid="weather-stub"]').exists()).toBe(true);
  });
});
