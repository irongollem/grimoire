// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { mount } from "@vue/test-utils";
import type { RolledItem } from "@/composables/ask/askItems";

const phone = ref(false);
vi.mock("@/composables/useBreakpoint", () => ({ useIsMobile: () => phone, useIsTouch: () => ref(false) }));
const isDm = ref(true);
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ get isDM() { return isDm.value; }, get isPlayer() { return !isDm.value; } }) }));
vi.mock("vue-router", async () => ({ RouterLink: (await import("@/test/routerLinkStub")).RouterLinkStub }));

import AskRolledCard from "./AskRolledCard.vue";

const row = (key: string, value: string, over: Record<string, unknown> = {}) => ({ key, label: key[0].toUpperCase() + key.slice(1), value, source: `Grimoire Tables · ${key}`, rollable: true, pinned: false, ...over });
const base = (over: Partial<RolledItem> = {}): RolledItem => ({
  kind: "rolled", id: 5, source: { kind: "proposal", proposalItemId: 1 }, phase: "ready", fallbackTitle: "NPC", noun: "NPC", createLabel: "Create NPC", titleKey: "name", actions: [], canFleshOut: false,
  parts: [row("name", "Mirela Voss"), row("occupation", "Net-mender"), row("quirk", "Counts the bells before she answers", { pinned: true }), row("species", "Human", { rollable: false, source: null })],
  doneActions: {}, actionErrors: {},
  ...over,
});
const card = (item: RolledItem, props: { fleshCredits?: number | null; aiOff?: boolean } = {}) => mount(AskRolledCard, { props: { item, ...props }, global: { stubs: { RouterLink: true } } });
const last = (w: ReturnType<typeof card>) => w.emitted("press")?.at(-1)?.[0];

for (const width of ["desktop", "phone"] as const) {
  describe(`AskRolledCard (${width})`, () => {
    beforeEach(() => { phone.value = width === "phone"; isDm.value = true; });

    // Bug caught: the eyebrow or the headline missing, so a rolled card reads as a saved one or has no name to look at.
    it("says it is not saved, and heads the card with the part that names it", () => {
      const w = card(base());
      expect(w.text()).toContain("Rolled · not saved yet");
      expect(w.get('[data-testid="ask-rolled-title"]').text()).toBe("Mirela Voss");
    });

    // Bug caught: a tavern's two name rows showing as "Tavern" (or one half) because the headline could only be one row.
    it("heads the card with a template made of several rows", () => {
      const w = card(base({ titleKey: null, titleTemplate: "The {name} {occupation}", fallbackTitle: "Tavern" }));
      expect(w.get('[data-testid="ask-rolled-title"]').text()).toBe("The Mirela Voss Net-mender");
    });

    // Bug caught: a draft that names no part showing an empty headline.
    it("falls back to the generator's name when no part names the thing", () => {
      expect(card(base({ titleKey: null, fallbackTitle: "Trinket" })).get('[data-testid="ask-rolled-title"]').text()).toBe("Trinket");
    });

    // Bug caught: a row drawn without its source, so the DM cannot tell which table to edit; or a typed-by-the-DM row inventing one.
    it("draws a row per part with its source in small print, and none where the row has no table", () => {
      const w = card(base());
      expect(w.findAll('[data-testid^="ask-rolled-row-"]')).toHaveLength(4);
      expect(w.get('[data-testid="ask-rolled-row-occupation"]').text()).toContain("Grimoire Tables · occupation");
      expect(w.get('[data-testid="ask-rolled-row-species"]').find('[data-testid="ask-rolled-source"]').exists()).toBe(false);
    });

    // Bug caught: a row's creature named in small print but not reachable, or a link drawn on rows that have none.
    it("draws a row's link under its source, and only where the row has one", () => {
      const w = card(base({ parts: [row("name", "Mirela Voss", { link: { label: "Open Yeti", to: "/monsters/yeti" } }), row("quirk", "Counts bells")] }));
      expect(w.get('[data-testid="ask-rolled-row-name"] [data-testid="ask-rolled-link"]').html()).toContain("/monsters/yeti");
      expect(w.get('[data-testid="ask-rolled-row-quirk"]').find('[data-testid="ask-rolled-link"]').exists()).toBe(false);
    });

    // Bug caught: a die on every row, so pressing the species one rolled something the DM picked; or the die not naming its row.
    it("draws a die on a rollable row only, and says which row it rerolls", async () => {
      const w = card(base());
      expect(w.get('[data-testid="ask-rolled-row-species"]').find('[data-testid="ask-rolled-die"]').exists()).toBe(false);
      await w.get('[data-testid="ask-rolled-row-occupation"] [data-testid="ask-rolled-die"]').trigger("click");
      expect(last(w)).toEqual({ type: "reroll", key: "occupation" });
      expect(w.get('[data-testid="ask-rolled-row-occupation"] [data-testid="ask-rolled-die"]').attributes("aria-label")).toBe("Reroll Occupation");
    });

    // Bug caught: the pin not saying whether it holds (a toggle drawn without aria-pressed), or the wrong row's key.
    it("draws a pin per row that says whether it holds, and toggles it", async () => {
      const w = card(base());
      const quirk = w.get('[data-testid="ask-rolled-row-quirk"] [data-testid="ask-rolled-pin"]');
      expect(quirk.attributes("aria-pressed")).toBe("true");
      expect(quirk.attributes("aria-label")).toBe("Keep Quirk");
      expect(w.get('[data-testid="ask-rolled-row-name"] [data-testid="ask-rolled-pin"]').attributes("aria-pressed")).toBe("false");
      await quirk.trigger("click");
      expect(last(w)).toEqual({ type: "pin", key: "quirk" });
    });

    // Bug caught: a value that cannot be typed over, or typing that does not reach the conversation.
    it("types over a value in place and reports every change", async () => {
      const w = card(base());
      await w.get('[data-testid="ask-rolled-row-occupation"] [data-testid="ask-rolled-value"]').trigger("click");
      const input = w.get('[data-testid="ask-rolled-input"]');
      await input.setValue("Ferryman");
      expect(last(w)).toEqual({ type: "edit", key: "occupation", value: "Ferryman" });
    });

    // Bug caught: an emptied title row leaving a live Create (a nameless record saved) with no word about why.
    it("disables Create on an emptied title row and names it", () => {
      const w = card(base({ parts: [row("name", "  "), row("quirk", "Taps coins")] }));
      expect(w.get('[data-testid="ask-rolled-create"]').attributes("disabled")).toBeDefined();
      expect(w.get('[data-testid="ask-rolled-empty"]').text()).toBe("Name is empty. Type something or roll it again.");
    });

    // Bug caught: an empty species row (a campaign with no peoples) reading "Empty" with a die and a pin that can do nothing.
    it("reads Not set, with no die and no pin, on a row nothing can fill", () => {
      const w = card(base({ parts: [row("name", "Mirela Voss"), row("species", "", { rollable: false, source: null })] }));
      const species = w.get('[data-testid="ask-rolled-row-species"]');
      expect(species.get('[data-testid="ask-rolled-value"]').text()).toBe("Not set");
      expect(species.find('[data-testid="ask-rolled-die"]').exists()).toBe(false);
      expect(species.find('[data-testid="ask-rolled-pin"]').exists()).toBe(false);
      expect(w.get('[data-testid="ask-rolled-create"]').attributes("disabled")).toBeUndefined();
    });

    // Bug caught: an empty species row (a campaign with none) blocking Create for every NPC.
    it("keeps Create live when another row is empty", () => {
      const w = card(base({ parts: [row("name", "Mirela Voss"), row("quirk", "  ")] }));
      expect(w.get('[data-testid="ask-rolled-create"]').attributes("disabled")).toBeUndefined();
    });

    // Bug caught: Create, Roll again or Discard emitting the wrong press; Roll again not saying how many rows it will touch.
    it("has Create, Roll again (counting what it will reroll) and Discard", async () => {
      const w = card(base());
      expect(w.get('[data-testid="ask-rolled-create"]').text()).toBe("Create NPC");
      // Name and Occupation are loose; the quirk is pinned and the species has no die.
      expect(w.get('[data-testid="ask-rolled-again"]').text()).toBe("Roll again · 2 rows");
      await w.get('[data-testid="ask-rolled-create"]').trigger("click");
      await w.get('[data-testid="ask-rolled-again"]').trigger("click");
      await w.get('[data-testid="ask-rolled-discard"]').trigger("click");
      expect(w.emitted("press")).toEqual([[{ type: "create" }], [{ type: "again" }], [{ type: "discard" }]]);
    });

    // Bug caught: Roll again live with nothing loose, doing nothing visibly.
    it("disables Roll again when every row is pinned or has no die", () => {
      const w = card(base({ parts: [row("name", "Mirela Voss", { pinned: true })] }));
      expect(w.get('[data-testid="ask-rolled-again"]').attributes("disabled")).toBeDefined();
    });

    // Bug caught: a draft with no create (a rumour) still drawing a Create that does nothing.
    it("draws no Create for a draft that makes no record", () => {
      const w = card(base({ createLabel: null }));
      expect(w.find('[data-testid="ask-rolled-create"]').exists()).toBe(false);
      expect(w.find('[data-testid="ask-rolled-discard"]').exists()).toBe(true);
    });

    // Bug caught: Create pressable while the save runs (a second record), or its label not saying it is saving.
    it("shows Saving and blocks every press while the save runs", () => {
      const w = card(base({ phase: "saving" }));
      expect(w.get('[data-testid="ask-rolled-create"]').text()).toBe("Saving…");
      for (const id of ["ask-rolled-create", "ask-rolled-again", "ask-rolled-discard"]) expect(w.get(`[data-testid="${id}"]`).attributes("disabled"), id).toBeDefined();
      expect(w.get('[data-testid="ask-rolled-row-name"] [data-testid="ask-rolled-die"]').attributes("disabled")).toBeDefined();
    });

    // Bug caught: the extra button staying pressable once done, or the label not changing; a failure invisible.
    it("turns an extra button into its done label and shows a failure under it", async () => {
      const actions = [{ label: "Copy", doneLabel: "Copied" }, { label: "Pin to a notice board", doneLabel: "Pinned" }];
      const w = card(base({ actions, doneActions: { 0: "done", 1: "failed" }, actionErrors: { 1: "No board." } }));
      const buttons = w.findAll('[data-testid="ask-rolled-action"]');
      expect(buttons[0].text()).toBe("Copied");
      expect(buttons[0].attributes("disabled")).toBeDefined();
      expect(buttons[1].text()).toBe("Pin to a notice board");
      expect(buttons[1].attributes("disabled")).toBeUndefined();
      expect(w.get('[data-testid="ask-rolled-action-error"]').text()).toBe("No board.");
      await buttons[1].trigger("click");
      expect(last(w)).toEqual({ type: "action", index: 1 });
    });

    // Bug caught: the AI hand-off drawn (or greyed) at No AI or Smart search only, or without a price, or on a draft with no AI route.
    it("draws Flesh this out only with an AI route, a price and a campaign that may ask", async () => {
      const flesh = (w: ReturnType<typeof card>) => w.find('[data-testid="ask-rolled-flesh"]');
      expect(flesh(card(base({ canFleshOut: true }), { fleshCredits: 1 })).text()).toBe("Flesh this out with AI · 1 credit");
      expect(flesh(card(base({ canFleshOut: true }), { fleshCredits: 3, aiOff: true })).exists()).toBe(false);
      expect(flesh(card(base({ canFleshOut: false }), { fleshCredits: 1 })).exists()).toBe(false);
      expect(flesh(card(base({ canFleshOut: true }), { fleshCredits: null })).exists()).toBe(false);
      const w = card(base({ canFleshOut: true }), { fleshCredits: 1 });
      await flesh(w).trigger("click");
      expect(last(w)).toEqual({ type: "flesh" });
    });

    // Bug caught: a price anywhere on a free card.
    it("shows no price when the hand-off is not offered", () => {
      expect(card(base({ canFleshOut: true }), { fleshCredits: 3, aiOff: true }).text()).not.toContain("credit");
    });

    // Bug caught: the missing-tables state offering a button to a player, or giving no way out, or hiding why it failed.
    it("says the book is not switched on and offers Switch it on to the DM, with its loading and failure", async () => {
      const w = card(base({ phase: "needs-book", parts: [], needsBook: { slug: "grimoire-tables", title: "Grimoire Tables" } }));
      expect(w.text()).toContain("Grimoire Tables isn't switched on for this campaign.");
      await w.get('[data-testid="ask-rolled-switch-on"]').trigger("click");
      expect(last(w)).toEqual({ type: "switch-on" });
      const busy = card(base({ phase: "needs-book", parts: [], needsBook: { slug: "b", title: "B" }, switching: true }));
      expect(busy.get('[data-testid="ask-rolled-switch-on"]').text()).toBe("Switching on…");
      const failed = card(base({ phase: "needs-book", parts: [], needsBook: { slug: "b", title: "B" }, switchFailed: true }));
      expect(failed.get('[data-testid="ask-rolled-switch-failed"]').text()).toBe("It could not be switched on. Try again.");
      isDm.value = false;
      expect(card(base({ phase: "needs-book", parts: [], needsBook: { slug: "b", title: "B" } })).find('[data-testid="ask-rolled-switch-on"]').exists()).toBe(false);
    });

    // Bug caught: a save of unknown outcome offering Create again (a duplicate), or no way to check the list.
    it("after a save of unknown outcome offers the list and Discard, and no Create", () => {
      const w = card(base({ phase: "failed", error: "It may have been saved. Check the list before making it again.", listRoute: "/npcs" }));
      expect(w.find('[data-testid="ask-rolled-create"]').exists()).toBe(false);
      expect(w.find('[data-testid="ask-rolled-again"]').exists()).toBe(false);
      expect(w.find('[data-testid="ask-rolled-list"]').exists()).toBe(true);
      expect(w.get('[data-testid="ask-rolled-error"]').text()).toContain("It may have been saved");
    });

    // Bug caught: a saved card staying on screen under its own result card; a discarded one leaving a card of buttons.
    it("is gone once saved, and a line once discarded or handed to the AI card", () => {
      expect(card(base({ phase: "saved" })).html()).not.toContain("ask-rolled");
      expect(card(base({ phase: "discarded" })).get('[data-testid="ask-rolled-discarded"]').text()).toBe("Discarded. Nothing was saved.");
      expect(card(base({ phase: "discarded", handedOff: true })).get('[data-testid="ask-rolled-discarded"]').text()).toContain("Handed to the AI card");
    });
  });
}

describe("AskRolledCard on a phone (20rem)", () => {
  beforeEach(() => { phone.value = true; });

  // Bug caught: a row whose buttons are a small hit target, or a label squeezed beside them so a long value cannot wrap.
  it("gives touch targets and puts the label above the value", () => {
    const w = card(base());
    for (const id of ["ask-rolled-die", "ask-rolled-pin", "ask-rolled-value"]) expect(w.get(`[data-testid="${id}"]`).classes().join(" "), id).toContain("min-h-11");
    for (const id of ["ask-rolled-create", "ask-rolled-again", "ask-rolled-discard"]) expect(w.get(`[data-testid="${id}"]`).classes().join(" "), id).toContain("min-h-11");
    expect(w.get('[data-testid="ask-rolled-row-name"]').classes().join(" ")).toContain("grid-cols-[minmax(0,1fr)_auto]");
    // A long value may break rather than push the row past the sheet.
    expect(w.get('[data-testid="ask-rolled-row-quirk"] [data-testid="ask-rolled-value"]').classes()).toContain("break-words");
  });
});

describe("AskRolledCard for a player", () => {
  beforeEach(() => { phone.value = false; isDm.value = false; });

  // Bugs caught: a player offered a switch only the DM may press, or told nothing about who can.
  it("says the DM has not switched the book on, with no switch", () => {
    const w = card(base({ phase: "needs-book", needsBook: { slug: "grimoire-tables", title: "Grimoire Tables" } }));
    expect(w.text()).toContain("Your DM hasn't switched on Grimoire Tables.");
    expect(w.find('[data-testid="ask-rolled-switch-on"]').exists()).toBe(false);
  });

  // Bug caught: a player told their copy-only roll is "not saved yet", as if something of theirs would be lost.
  it("does not speak of saving", () => {
    const w = card(base({ createLabel: null }));
    expect(w.text()).not.toContain("saved");
    expect(w.find('[data-testid="ask-rolled-create"]').exists()).toBe(false);
  });
});
