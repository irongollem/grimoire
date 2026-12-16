import { describe, it, expect, beforeEach, vi } from "vitest";
import { mount, shallowMount } from "@vue/test-utils";
import { reactive, ref } from "vue";
import SpellDetail from "./SpellDetail.vue";
import SpellDetailHeader from "./SpellDetailHeader.vue";
import type { Spell } from "@/types/spell.types";
import { createPinia, setActivePinia } from "pinia";
import { useAskFormFillStore } from "@/stores/ui/askFormFill";
import { useAskUiStore } from "@/stores/ui/ask";

/**
 * #596: a brand-new spell used to default to `campaign_id: null` ("every
 * campaign") regardless of which campaign the DM was looking at — the
 * hand-rolled "Campaign-only" checkbox this component used to have only ever
 * *added* a scope, it never started with one. These tests cover the flipped
 * default (new spells land in the active campaign; no active campaign is a
 * genuine global case) and guard the trap that default fix nearly introduced:
 * an existing global spell's campaign_id is null too, and a naive
 * `props.spell?.campaign_id ?? activeCampaignId.value` can't tell "no spell
 * yet" apart from "spell has no campaign" — it would silently re-scope every
 * global spell into the active campaign the next time a DM opened and saved it.
 */

const activeCampaignId = ref<string | null>("campaign-1");

// reactive(), not a plain object with a getter: SpellDetail reads this store
// through Pinia's storeToRefs, which only picks up properties that are
// themselves refs/reactive — a plain getter is invisible to it.
// A DM, not the admin: shared-art edits stay personal overrides and upload to the user's folder.
vi.mock("@/composables/library/useSourceTitles", () => ({
  useSourceTitles: () => ({
    labelFor: (source: string | null | undefined, title?: string | null) => (source ? (title ?? source) : null),
  }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ isAppAdmin: false }),
}));

vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => reactive({ activeCampaignId, canGenerate: false }),
}));
const mockRouterPush = vi.hoisted(() => vi.fn());
const mockRouterReplace = vi.hoisted(() => vi.fn());
vi.mock("vue-router", async () => ({
  useRouter: () => ({ push: mockRouterPush, replace: mockRouterReplace }),
  // SpellDetail itself never renders a RouterLink (shallowMount stubs
  // SpellDetailHeader out entirely), but the "SpellDetailHeader send
  // actions" suite below mounts the real header, which does.
  RouterLink: (await import("@/test/routerLinkStub")).RouterLinkStub,
}));
const spellbookOffered = vi.hoisted(() => ({ value: true }));
vi.mock("@/composables/rules/useGameSystem", () => ({ useGameSystem: () => ({ offers: () => spellbookOffered.value }) }));
const isMobile = vi.hoisted(() => ({ value: false }));
vi.mock("@/composables/useBreakpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/composables/useBreakpoint")>()),
  useIsMobile: () => isMobile,
}));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: vi.fn(() => true) }) }));
vi.mock("@/composables/library/useLibraryArtOverrides", () => ({
  useUpsertLibraryArtOverride: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/scriptorium/public/composables/useScriptorium", () => ({
  useCreateScriptoriumBook: () => ({ mutateAsync: vi.fn() }),
}));

const mocks = vi.hoisted(() => ({
  create: vi.fn().mockResolvedValue({ id: "new-spell" }),
  update: vi.fn().mockResolvedValue({ id: "existing-spell" }),
  toastSuccess: vi.fn(),
}));
vi.mock("@/composables/spells/useSpells", () => ({
  useCreateSpell: () => ({ mutateAsync: mocks.create }),
  useUpdateSpell: () => ({ mutateAsync: mocks.update }),
  useDeleteSpell: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({
    success: mocks.toastSuccess,
    error: vi.fn(),
    fromError: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  }),
}));

const stubs = {
  SpellComponentsSection: true,
  SpellMechanicsSection: true,
  SpellClassesSection: true,
  SpellTimingSection: true,
  SpellDetailHeader: true,
  CampaignScopeField: true,
  CopyToCampaignDialog: true,
  EntityImageBlock: true,
  RichTextEditor: true,
  TagInput: true,
  AppInput: true,
  AppSelect: true,
  AppButton: { props: ["label"], template: "<button>{{ label }}</button>" },
};

function mountDetail(spell: Spell | null = null) {
  return shallowMount(SpellDetail, { props: { spell }, global: { stubs } });
}

// The Generate button and the form it fills meet in the Ask store (#1270).
beforeEach(() => setActivePinia(createPinia()));

describe("SpellDetail scope default", () => {
  beforeEach(() => {
    activeCampaignId.value = "campaign-1";
    mocks.create.mockClear();
    mocks.update.mockClear();
  });

  it("creates a new spell against the active campaign", async () => {
    const wrapper = mountDetail(null);
    (wrapper.vm as unknown as { name: string }).name = "Fireball";
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ campaign_id: "campaign-1" }),
    );
  });

  it("creates a global spell when there is no active campaign", async () => {
    activeCampaignId.value = null;
    const wrapper = mountDetail(null);
    (wrapper.vm as unknown as { name: string }).name = "Fireball";
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ campaign_id: null }),
    );
  });

  it("leaves an existing global spell's scope alone even with a campaign active", async () => {
    const existing = { id: "sp1", campaign_id: null, name: "Owl's Insight", classes: [], components: [], tags: [] } as unknown as Spell;
    const wrapper = mountDetail(existing);
    (wrapper.vm as unknown as { name: string }).name = "Owl's Sight";
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    // Only the touched column goes out (#946): the scope is neither re-sent
    // nor rewritten to the active campaign.
    expect(mocks.update).toHaveBeenCalledWith({ id: "sp1", update: { name: "Owl's Sight" } });
  });

  it("sends nothing for fields the user did not touch", async () => {
    const existing = { id: "sp1", campaign_id: "campaign-1", name: "Fireball", level: 3, classes: [], components: [], tags: [] } as unknown as Spell;
    const wrapper = mountDetail(existing);
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("SpellDetail saved content", () => {
  type Vm = Record<string, unknown> & { save: () => Promise<void> };
  const aiSpell = {
    id: "sp9", campaign_id: null, name: "Owl's Sight", level: 1, school: "divination", casting_time: "1 action",
    casting_time_custom: null, range: "Self", range_custom: null, duration: "1 hour", duration_custom: null,
    concentration: false, ritual: false, components: ["V"], material: null, description: "", higher_levels: null,
    classes: [], tags: [], source: null, image_url: null, image_focal_point: null, attack_type: null, save_attribute: null,
    save_effect: null, damage_rolls: null, healing_dice: null, target_description: null, aoe_shape: null, aoe_size: null,
    ai_provenance: { model: "gpt", edited: false },
  } as unknown as Spell;
  const edit = async (spell: Spell | null, change: (vm: Vm) => void) => {
    mocks.create.mockClear();
    mocks.update.mockClear();
    const wrapper = mountDetail(spell);
    const vm = wrapper.vm as unknown as Vm;
    change(vm);
    await vm.save();
    return { wrapper, created: mocks.create.mock.calls[0]?.[0], updated: mocks.update.mock.calls[0]?.[0]?.update };
  };

  it("will not save a spell whose name is blank or only spaces", async () => {
    const { created } = await edit(null, (vm) => { vm.name = "   "; });
    expect(created).toBeUndefined();
  });

  it("stores a blank image and source as null on a new spell", async () => {
    const { created } = await edit(null, (vm) => { vm.name = "Fireball"; vm.source = ""; vm.imageUrl = ""; });
    expect(created).toMatchObject({ image_url: null, source: null });
  });

  it("leaves an AI-made spell unmarked when only its tags change", async () => {
    const { updated } = await edit(aiSpell, (vm) => { vm.tags = ["owls"]; });
    expect(updated).toEqual({ tags: ["owls"] });
  });

  it("leaves it unmarked on a tags-only change even when its stored description is null", async () => {
    const { updated } = await edit({ ...aiSpell, description: null } as unknown as Spell, (vm) => { vm.tags = ["owls"]; });
    expect(updated).toEqual({ tags: ["owls"] });
  });

  it.each([
    ["level", (vm: Vm) => { vm.level = 2; }],
    ["source", (vm: Vm) => { vm.source = "Homebrew"; }],
  ])("marks an AI-made spell edited when its %s changes", async (_what, change) => {
    const { updated } = await edit(aiSpell, change);
    expect(updated.ai_provenance).toEqual({ model: "gpt", edited: true });
  });
});

describe("SpellDetail: what the spell does while it lasts (#911 wave 10)", () => {
  type Vm = Record<string, unknown> & { save: () => Promise<void>; saveError: string };
  const SPEED = { kind: "speed", mode: "fly", op: "add", value: [{ kind: "flat", value: 60 }] };
  const stored = { id: "sp7", campaign_id: null, name: "Wings", level: 3, classes: [], components: [], tags: [], while_active: [] } as unknown as Spell;
  const edit = async (spell: Spell, change: (vm: Vm) => void) => {
    mocks.update.mockClear();
    const vm = mountDetail(spell).vm as unknown as Vm;
    change(vm);
    await vm.save();
    return { vm, updated: mocks.update.mock.calls[0]?.[0]?.update };
  };

  // Bug caught: the effect added in the editor never reaching the column, so the spell still did nothing when cast.
  it("saves an effect added to it", async () => {
    const { updated } = await edit(stored, (vm) => { vm.whileActive = [SPEED]; });
    expect(updated).toEqual({ while_active: [SPEED] });
  });

  // Bug caught: the column sent on every save (a stale cached copy writing the old list back over a newer one).
  it("sends nothing when it was not touched", async () => {
    const { updated } = await edit({ ...stored, while_active: [SPEED] } as unknown as Spell, (vm) => { vm.name = "Wings"; });
    expect(updated).toBeUndefined();
  });

  // Bug caught: an unfinished effect saved, which the app then leaves out on read and never says why.
  it("will not save an effect that is not finished, and says which", async () => {
    const { vm, updated } = await edit(stored, (vm) => { vm.whileActive = [{ kind: "speed", mode: "fly", op: "add", value: [{ kind: "flat", value: Number.NaN }] }]; });
    expect(updated).toBeUndefined();
    expect(vm.saveError).toContain("not finished");
  });
});

const advisorInstance = (store: ReturnType<typeof useAskFormFillStore>) => Object.keys(store.forms).find((k) => store.forms[k].generatorId === "advisor_spell_level") ?? "";

describe("SpellDetail level advisor", () => {
  type Vm = Record<string, unknown>;
  const mountWith = (spell: Spell | null, shared = false) => shallowMount(SpellDetail, { props: { spell, isShared: shared }, global: { stubs } });
  const button = (w: ReturnType<typeof mountWith>) => w.find('[data-testid="spell-advise-level"]');
  beforeEach(() => { spellbookOffered.value = true; });

  // Bug caught: the open form not reaching the card, so it opens on its defaults and asks again what the form already says.
  it("hands the card the spell's own fields as its starting point", () => {
    const store = useAskFormFillStore();
    const wrapper = mountWith(null);
    const vm = wrapper.vm as unknown as Vm;
    vm.damageRolls = [{ dice: "8d6", type: "fire" }];
    vm.attackType = "save";
    vm.saveEffect = "half";
    vm.aoeShape = "sphere";
    vm.aoeSize = "20 feet";
    const instance = advisorInstance(store);
    const start = store.fillerFor<unknown, { school: string; fields: Record<string, unknown> }>("advisor_spell_level", instance)!.context();
    expect(start.school).toBe("evocation");
    expect(start.fields).toMatchObject({ effectType: "damage", damageDice: "8d6", saveType: "save_for_half", targetingMode: "aoe_medium" });
  });

  // Bug caught: Apply landing in the card but never in the form (the level, the school or the mechanics left as they were).
  it("Apply writes the level, school, dice and save into the form", () => {
    const store = useAskFormFillStore();
    const wrapper = mountWith(null);
    store.fillerFor("advisor_spell_level", advisorInstance(store))!.apply({
      level: 3,
      school: "necromancy",
      inputs: { effectType: "damage", effectIntensity: "moderate", damageDice: "8d6", targetingMode: "aoe_medium", saveType: "save_negates", durationTier: "instantaneous", hasSecondaryEffect: false, requiresConcentration: true, isRitual: false },
      changed: ["school", "effectType", "damageDice", "targetingMode", "saveType", "requiresConcentration"],
    });
    expect(wrapper.vm).toMatchObject({ level: 3, school: "necromancy", attackType: "save", saveEffect: "negates", concentration: true, aoeShape: "sphere", aoeSize: "20-foot radius" });
  });

  // Bug caught: Apply writing the card's stale copy over what was edited in the form while the card was open (school, concentration, ritual, dice, a blank attack type).
  it("Apply keeps every form field the card did not change", () => {
    const store = useAskFormFillStore();
    const wrapper = mountWith(null);
    const vm = wrapper.vm as unknown as Vm;
    vm.school = "necromancy";
    vm.concentration = true;
    vm.ritual = true;
    vm.damageRolls = [{ dice: "2d8", type: "necrotic" }];
    store.fillerFor("advisor_spell_level", advisorInstance(store))!.apply({
      level: 2,
      school: "evocation",
      inputs: { effectType: "damage", effectIntensity: "moderate", damageDice: "8d6", targetingMode: "single", saveType: "save_for_half", durationTier: "instantaneous", hasSecondaryEffect: false, requiresConcentration: false, isRitual: false },
      changed: [],
    });
    expect(wrapper.vm).toMatchObject({ level: 2, school: "necromancy", concentration: true, ritual: true, attackType: "", damageRolls: [{ dice: "2d8", type: "necrotic" }] });
  });

  // Bug caught: the button missing on an editable spell, or the panel's slot left empty.
  it("shows Advise on level on an editable spell", () => {
    expect(button(mountWith(null)).exists()).toBe(true);
  });

  // Bug caught: a library spell (read-only) offering to rewrite its level.
  it("shows no button on a library spell", () => {
    expect(button(mountWith({ id: "lib1", campaign_id: null, name: "Fireball", level: 3, classes: [], components: [], tags: [] } as unknown as Spell, true)).exists()).toBe(false);
  });

  // Bug caught: a read-only library spell registering as a form the card's Apply could write into.
  it("registers no form for a library spell", () => {
    const store = useAskFormFillStore();
    mountWith({ id: "lib1", campaign_id: null, name: "Fireball", level: 3, classes: [], components: [], tags: [] } as unknown as Spell, true);
    expect(Object.values(store.forms).filter((f) => f.generatorId === "advisor_spell_level")).toHaveLength(0);
  });

  // Bug caught: a system without a spellbook being offered a 5e level advisor.
  it("shows no button where the game system has no spellbook", () => {
    spellbookOffered.value = false;
    expect(button(mountWith(null)).exists()).toBe(false);
  });

  // Bug caught: the wizard no longer opening for a new spell (the card must come up by itself), or opening on every re-render.
  it("opens the Familiar on the card by itself for a new spell, once", () => {
    const ui = useAskUiStore();
    mountWith(null);
    expect(ui.pendingAdvisor?.advisor).toBe("spell-level");
    expect(ui.pendingAdvisor?.target).toMatch(/^form:/);
  });

  // Bug caught: an existing spell hijacking the panel every time it is opened.
  it("does not open the card by itself for an existing spell", () => {
    const ui = useAskUiStore();
    mountWith({ id: "sp9", campaign_id: "campaign-1", name: "Spark", level: 1, classes: [], components: [], tags: [] } as unknown as Spell);
    expect(ui.pendingAdvisor).toBeNull();
  });

  // Bug caught: the auto-open ignoring the game system (a card for a feature the campaign does not have).
  it("does not open by itself where the spellbook is not offered", () => {
    spellbookOffered.value = false;
    const ui = useAskUiStore();
    mountWith(null);
    expect(ui.pendingAdvisor).toBeNull();
  });
});

/**
 * Where the editor leaves to, matching the monster precedent: the sheet over the
 * spellbook on desktop (a child route of the list), the plain list on a phone.
 */
describe("SpellDetail navigation", () => {
  const existing = { id: "sp1", campaign_id: "campaign-1", name: "Fireball", level: 3, classes: [], components: [], tags: [] } as unknown as Spell;
  type Vm = { name: string; save: () => Promise<void>; cancel: () => void; confirmDelete: () => Promise<void> };

  beforeEach(() => {
    isMobile.value = false;
    mockRouterPush.mockClear();
    mockRouterReplace.mockClear();
  });

  it("saving an existing spell lands on the list on desktop, not back on its sheet", async () => {
    const wrapper = mountDetail(existing);
    (wrapper.vm as unknown as Vm).name = "Fireball II";
    await (wrapper.vm as unknown as Vm).save();
    expect(mockRouterPush).toHaveBeenCalledWith("/spells");
  });

  it("saving an existing spell lands on the list on a phone", async () => {
    isMobile.value = true;
    const wrapper = mountDetail(existing);
    (wrapper.vm as unknown as Vm).name = "Fireball II";
    await (wrapper.vm as unknown as Vm).save();
    expect(mockRouterPush).toHaveBeenCalledWith("/spells");
  });

  it("creating a spell lands on the new spell's sheet", async () => {
    const wrapper = mountDetail(null);
    (wrapper.vm as unknown as Vm).name = "Fireball";
    await (wrapper.vm as unknown as Vm).save();
    expect(mockRouterPush).toHaveBeenCalledWith("/spells/new-spell");
    expect(mockRouterReplace).not.toHaveBeenCalled();
  });

  it("deleting goes back to the list", async () => {
    const wrapper = mountDetail(existing);
    await (wrapper.vm as unknown as Vm).confirmDelete();
    expect(mockRouterPush).toHaveBeenCalledWith("/spells");
  });

  it("cancelling an existing spell goes back to its sheet", () => {
    (mountDetail(existing).vm as unknown as Vm).cancel();
    expect(mockRouterReplace).toHaveBeenCalledWith("/spells/sp1");
  });

  it("cancelling a new spell goes to the list", () => {
    (mountDetail(null).vm as unknown as Vm).cancel();
    expect(mockRouterPush).toHaveBeenCalledWith("/spells");
  });
});

/**
 * #598: a spell's own Copy to campaign runs through SpellDetailHeader (its
 * actions do not live in a PageHeader, unlike every sibling entity — see the
 * story spec) and, unlike save/delete, must not navigate on success: the copy
 * lands in another campaign that neither this page nor the Spellbook list can
 * show, so the toast naming the destination is the only confirmation there is.
 */
describe("SpellDetail copy to campaign", () => {
  const existing = {
    id: "sp1",
    campaign_id: "campaign-1",
    name: "Fireball",
    classes: [],
    components: [],
    tags: [],
  } as unknown as Spell;

  beforeEach(() => {
    mocks.toastSuccess.mockClear();
    mockRouterPush.mockClear();
    mockRouterReplace.mockClear();
  });

  it("opens the dialog for this spell when the header emits copyToCampaign", async () => {
    const wrapper = mountDetail(existing);
    wrapper.findComponent({ name: "SpellDetailHeader" }).vm.$emit("copyToCampaign");
    await wrapper.vm.$nextTick();

    const dialog = wrapper.findComponent({ name: "CopyToCampaignDialog" });
    expect(dialog.props("open")).toBe(true);
    expect(dialog.props("ids")).toEqual(["sp1"]);
    expect(dialog.props("table")).toBe("spells");
  });

  it("toasts the destination and closes the dialog on copied, without navigating", async () => {
    const wrapper = mountDetail(existing);
    wrapper.findComponent({ name: "SpellDetailHeader" }).vm.$emit("copyToCampaign");
    await wrapper.vm.$nextTick();

    wrapper.findComponent({ name: "CopyToCampaignDialog" }).vm.$emit("copied", {
      copied: 1,
      targetName: "Icewind Dale",
    });
    await wrapper.vm.$nextTick();

    expect(mocks.toastSuccess).toHaveBeenCalledWith('Copied "Fireball" to Icewind Dale.');
    expect(wrapper.findComponent({ name: "CopyToCampaignDialog" }).props("open")).toBe(false);
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(mockRouterReplace).not.toHaveBeenCalled();
  });
});

/**
 * #895: SpellDetailHeader folds Send to Scriptorium + Copy to campaign… into
 * one EntitySendMenu trigger — but only for an owned spell. A shared
 * (reference) spell has no campaign to copy into, so it keeps standing on
 * its own bare Send to Scriptorium button rather than opening a menu with a
 * single row in it. Mounted directly (not through SpellDetail, which stubs
 * the header) so these assertions see the real conditional template.
 */
describe("SpellDetailHeader send actions", () => {
  const baseProps = {
    hasSpell: true,
    canGenerate: false,
    isSaving: false,
    isDeleting: false,
    isSendingToScriptorium: false,
    canSave: true,
    sourceLabel: null,
  };

  function mountHeader(isShared: boolean) {
    return mount(SpellDetailHeader, { props: { ...baseProps, isShared } });
  }

  it("owned spell: renders the combined Send to… trigger instead of a bare Send to Scriptorium button", () => {
    const wrapper = mountHeader(false);

    expect(wrapper.find('[aria-haspopup="dialog"]').exists()).toBe(true);
    expect(wrapper.text()).toContain("Send to…");
    expect(wrapper.text()).not.toContain("Copy to campaign…");
  });

  it("shared spell: keeps the standalone Send to Scriptorium button and renders no Send to… trigger", () => {
    const wrapper = mountHeader(true);

    expect(wrapper.find('[aria-haspopup="dialog"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("Send to Scriptorium");
    expect(wrapper.text()).not.toContain("Copy to campaign…");
  });

  it("shared spell: clicking the bare button still emits sendToScriptorium", async () => {
    const wrapper = mountHeader(true);

    await wrapper.findAll("button").find((b) => b.text().includes("Send to Scriptorium"))?.trigger("click");

    expect(wrapper.emitted("sendToScriptorium")).toHaveLength(1);
    expect(wrapper.emitted("copyToCampaign")).toBeUndefined();
  });
});

/** #1021 row 5b: a campaign's own spell states what it does in a fight, through the editor's ordinary save. */
describe("SpellDetail condition effect", () => {
  type Vm = Record<string, unknown> & { save: () => Promise<void>; cancel: () => void };
  const hold = {
    verdict: "condition", conditions: ["Paralyzed"], stops_casting: null, speed_zero: false, applies: "failed_save",
    save_ability: "WIS", targets: { kind: "one", count: 1, more_per_slot_above: 0 }, only_kinds: ["humanoid"],
    duration: { unit: "minute", amount: 1, concentration: true }, repeat_save: { when: "end_of_its_turn", ability: "WIS" },
    leaves_play: false, ends_when_harmed: null, break_free: null, must_flee: false,
  };
  const existing = (over: Record<string, unknown> = {}) => ({
    id: "sp1", campaign_id: "campaign-1", name: "Hold Person", level: 2, classes: [], components: [], tags: [],
    condition_effect: hold, ...over,
  }) as unknown as Spell;

  beforeEach(() => {
    mocks.create.mockClear();
    mocks.update.mockClear();
    mockRouterReplace.mockClear();
  });

  // Bug caught: the editor opening a spell without its stored entry, so the next save erases it.
  it("shows the stored entry and sends nothing when it is untouched", async () => {
    const wrapper = mountDetail(existing());
    const vm = wrapper.vm as unknown as Vm;
    expect(vm.conditionEffect).toEqual(hold);
    await vm.save();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  // Bug caught: a change deep inside the entry not counting as an edit, so it is never saved.
  it("saves a change made deep inside the entry, and only that column", async () => {
    const wrapper = mountDetail(existing());
    const vm = wrapper.vm as unknown as Vm;
    vm.conditionEffect = { ...hold, duration: { ...hold.duration, amount: 10 } };
    await vm.save();
    expect(mocks.update).toHaveBeenCalledWith({
      id: "sp1",
      update: { condition_effect: { ...hold, duration: { ...hold.duration, amount: 10 } } },
    });
  });

  // Bug caught: an AI-made spell whose condition was changed staying marked as untouched AI output.
  it("marks an AI-made spell edited when its condition changes", async () => {
    const wrapper = mountDetail(existing({ ai_provenance: { model: "gpt", edited: false } }));
    const vm = wrapper.vm as unknown as Vm;
    vm.conditionEffect = null;
    await vm.save();
    expect(mocks.update.mock.calls[0][0].update).toMatchObject({ condition_effect: null, ai_provenance: { model: "gpt", edited: true } });
  });

  // Bug caught: cancel writing the draft, or the entry being lost without a save.
  it("cancelling leaves the stored entry alone and goes back to the sheet", async () => {
    const wrapper = mountDetail(existing());
    const vm = wrapper.vm as unknown as Vm;
    vm.conditionEffect = null;
    vm.cancel();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mockRouterReplace).toHaveBeenCalledWith("/spells/sp1");
  });

  // Bug caught: the retired free-text field still travelling in the save payload.
  it("sends condition_effect and no condition_inflicted key when creating", async () => {
    const wrapper = mountDetail(null);
    const vm = wrapper.vm as unknown as Vm;
    vm.name = "Hold Person";
    vm.conditionEffect = hold;
    await vm.save();
    const created = mocks.create.mock.calls[0][0];
    expect(created.condition_effect).toEqual(hold);
    expect("condition_inflicted" in created).toBe(false);
  });
});
