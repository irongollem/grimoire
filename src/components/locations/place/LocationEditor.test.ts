import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushPromises, shallowMount } from "@vue/test-utils";
import { reactive, ref } from "vue";
import LocationEditor from "./LocationEditor.vue";
import type { Location, LocationType } from "@/types/location.types";

/**
 * #596: a brand-new location used to be forced into the active campaign at
 * the composable level with no way to opt out (`useCreateLocation` always
 * overrode `campaign_id`), so there was no accidental-global bug here the way
 * there was for items/spells/species — but there was also no way for a DM to
 * deliberately make a location available everywhere. Adding that choice back
 * in via CampaignScopeField risked reintroducing the *other* bug this story
 * keeps finding: `props.location?.campaign_id ?? activeCampaignId.value`
 * can't tell "no location yet" apart from "location has no campaign", so it
 * would silently re-scope an existing global location into the active
 * campaign the moment someone opened and saved it. These tests cover the new
 * default (active campaign for a new location, global with no active
 * campaign) and that regression.
 */

const activeCampaignId = ref<string | null>("campaign-1");
const allLocationsRef = ref<Partial<Location>[]>([]);

// reactive(), not a plain object with a getter: LocationEditor reads this
// store through Pinia's storeToRefs, which only picks up properties that are
// themselves refs/reactive — a plain getter is invisible to it.
vi.mock("@/stores/campaign", () => ({
  useCampaignStore: () => reactive({ activeCampaignId, activeCampaign: ref(null) }),
}));
vi.mock("vue-router", () => ({
  useRoute: () => ({ query: mocks.query.value }),
  useRouter: () => ({ push: mocks.push, replace: vi.fn() }),
}));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: mocks.confirm }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({ useNpcs: () => ({ data: ref([]) }) }));

// LocationEditor now passes @mention items to its description RichTextEditor
// (epic #932, story 3); mocked at this boundary rather than pulling in the
// five composables useEntityMentionItems fans out to (party/npcs/monsters/
// locations/factions), none of which this file otherwise sets up.
vi.mock("@/composables/notes/useEntityMentionItems", () => ({
  useEntityMentionItems: () => ({ mentionItems: ref([]) }),
}));

const ui = vi.hoisted(() => ({ wide: true }));
vi.mock("@/stores/ui/locations", async () => {
  const { reactive } = await import("vue");
  const store = reactive({ atlasWritingWide: ui.wide });
  return { useLocationsUiStore: () => store };
});
// The picture controller has its own tests; what matters here is where a picture it delivers ends up.
vi.mock("@/composables/locations/usePlaceArt", () => ({
  usePlaceArt: (source: { save: (id: string | null, url: string | null) => void }) => {
    mocks.art.save = source.save;
    return {};
  },
}));

const canCreate = ref(true);
vi.mock("@/composables/billing/useQuota", () => ({ useQuota: () => ({ canCreate }) }));

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  create: vi.fn().mockResolvedValue({ id: "new-location" }),
  update: vi.fn().mockResolvedValue({ id: "existing-location" }),
  del: vi.fn().mockResolvedValue(undefined),
  confirm: vi.fn().mockResolvedValue(true),
  art: { save: (_id: string | null, _url: string | null) => {} },
  query: { value: { edit: "true", tab: "details" } as Record<string, string> },
}));
vi.mock("@/composables/locations/useLocations", () => ({
  useLocations: () => ({ data: ref([]) }),
  useAllLocations: () => ({ data: allLocationsRef }),
  useCreateLocation: () => ({ mutateAsync: mocks.create }),
  useUpdateLocation: () => ({ mutateAsync: mocks.update }),
  useDeleteLocation: () => ({ mutateAsync: mocks.del }),
}));

const stubs = {
  AtlasPictureSquare: true,
  AtlasPictureActions: true,
  LocationEditorFacts: false,
  AutosaveStatus: true,
  TabBar: true,
  DmNoteBox: true,
  RichTextEditor: true,
  TagInput: true,
  EntityCombobox: true,
  ThemeField: true,
  CampaignScopeField: true,
  LocationHierarchyPanel: true,
  SiteLevelAssignment: true,
  LocationResidents: true,
  AppSelect: true,
  AppInput: true,
  EntityCalendarSection: true,
  PaywallModal: true,
};

function mountEditor(location: Location | null = null, inCard = false, initialType?: LocationType, fullScreen = false) {
  return shallowMount(LocationEditor, { props: { location, inCard, initialType, fullScreen }, global: { stubs } });
}

/** The editor's own buttons, by what they say. */
function button(wrapper: ReturnType<typeof mountEditor>, label: string) {
  return wrapper.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === label);
}
const press = (wrapper: ReturnType<typeof mountEditor>, label: string) => button(wrapper, label)!.vm.$emit("click");

describe("LocationEditor scope default", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    activeCampaignId.value = "campaign-1";
    canCreate.value = true;
    mocks.create.mockClear();
    mocks.update.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("creates a new location against the active campaign", async () => {
    const wrapper = mountEditor(null);
    (wrapper.vm as unknown as { name: string }).name = "Tower of the Moon";
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ campaign_id: "campaign-1" }),
    );
  });

  it("creates a global location when there is no active campaign", async () => {
    activeCampaignId.value = null;
    const wrapper = mountEditor(null);
    (wrapper.vm as unknown as { name: string }).name = "Orphaned Keep";
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ campaign_id: null }),
    );
  });

  it("leaves an existing global location's scope alone even with a campaign active", async () => {
    const existing = { id: "loc1", campaign_id: null, name: "The Wandering Inn" } as Location;
    const wrapper = mountEditor(existing);
    (wrapper.vm as unknown as { name: string }).name = "The Wandering Inn II";
    await vi.advanceTimersByTimeAsync(2100);
    // Scope was not touched, so it is not written at all (and certainly not re-scoped).
    const sent = mocks.update.mock.calls[0]![0].update as Record<string, unknown>;
    expect(sent.name).toBe("The Wandering Inn II");
    expect(sent).not.toHaveProperty("campaign_id");
  });
});

// Nadia, 23 Sep 2026: a free DM at the 10-location cap reached this editor from
// a path that never checked the quota, filled in a place, and got a bare
// `quota_exceeded` on save — which read as a bug. The cap must say what it is.
describe("LocationEditor preset type", () => {
  type Vm = { name: string; draft: { locationType: string }; save: () => Promise<void> };
  beforeEach(() => {
    canCreate.value = true;
    mocks.create.mockReset().mockResolvedValue({ id: "new-location" });
  });

  // Bug: the Atlas's chosen type dropped, so a store arrived as "other".
  it("starts a new place on the type it was opened with", async () => {
    const vm = mountEditor(null, false, "store").vm as unknown as Vm;
    vm.name = "The Rusty Nail";
    await vm.save();
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ location_type: "store" }));
  });

  // Bug: the preset re-applied over a type the DM changed afterwards.
  it("keeps the type the DM picks afterwards", async () => {
    const wrapper = mountEditor(null, false, "store");
    const vm = wrapper.vm as unknown as Vm;
    vm.draft.locationType = "tavern";
    await wrapper.setProps({ initialType: "store" as LocationType });
    expect(vm.draft.locationType).toBe("tavern");
  });
});

describe("LocationEditor at the free-tier cap", () => {
  beforeEach(() => {
    activeCampaignId.value = "campaign-1";
    mocks.create.mockReset();
  });

  function paywallOpen(wrapper: ReturnType<typeof mountEditor>): boolean {
    return wrapper.findComponent({ name: "PaywallModal" }).attributes("modelvalue") === "true";
  }

  it("says so on arrival for a new location, before anything is typed", () => {
    canCreate.value = false;
    expect(paywallOpen(mountEditor(null))).toBe(true);
  });

  it("does not interrupt editing an existing location", () => {
    canCreate.value = false;
    const existing = { id: "loc1", campaign_id: "campaign-1", name: "Keep" } as Location;
    expect(paywallOpen(mountEditor(existing))).toBe(false);
  });

  it("turns a refused save into the paywall rather than the raw error", async () => {
    canCreate.value = true;
    mocks.create.mockRejectedValueOnce(new Error("quota_exceeded"));
    const wrapper = mountEditor(null);
    (wrapper.vm as unknown as { name: string }).name = "Eleventh Tower";
    await (wrapper.vm as unknown as { save: () => Promise<void> }).save();
    await wrapper.vm.$nextTick();

    expect(paywallOpen(wrapper)).toBe(true);
    expect((wrapper.vm as unknown as { saveError: string }).saveError).toBe("");
  });
});

// #958: an existing place saves itself and writes only the record. The map,
// who sees the place and what is shared have their own live writers (Build,
// Reveal), so a stale prop here must never be written back over them.
describe("LocationEditor autosave", () => {
  const existing = {
    id: "loc1",
    campaign_id: "campaign-1",
    name: "Keep",
    location_type: "other",
    description: "Old walls",
    player_summary: null,
    tags: [],
    ai_provenance: { source: "ai", edited: false },
    audience: "members",
    audience_members: ["p1"],
    is_map_shared: true,
    map_url: "m.png",
    map_pins: [{ child_location_id: "x" }],
  } as unknown as Location;

  type Vm = { name: string; description: string; draft: { tags: string[] } };

  beforeEach(() => {
    vi.useFakeTimers();
    canCreate.value = true;
    mocks.update.mockClear();
    mocks.push.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  async function edit(wrapper: ReturnType<typeof mountEditor>, change: (vm: Vm) => void) {
    change(wrapper.vm as unknown as Vm);
    await vi.advanceTimersByTimeAsync(2100);
    await flushPromises();
  }


  it("saves after the debounce with only record fields and does not navigate", async () => {
    const wrapper = mountEditor(existing);
    await edit(wrapper, (vm) => { vm.draft.tags = ["ruin"]; });
    expect(mocks.update).toHaveBeenCalledOnce();
    const sent = mocks.update.mock.calls[0]![0].update as Record<string, unknown>;
    expect(sent.tags).toEqual(["ruin"]);
    for (const key of [
      "audience", "audience_members", "is_map_shared", "map_url", "map_pins", "is_battle_map",
      "is_description_shared", "is_npcs_shared", "is_inventory_shared",
      "source_map_id", "grid_calibration", "notes",
    ]) expect(sent, key).not.toHaveProperty(key);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("sends only the columns that changed, not untouched fields", async () => {
    const wrapper = mountEditor(existing);
    await edit(wrapper, (vm) => { vm.draft.tags = ["ruin"]; });
    expect(mocks.update.mock.calls[0]![0].update).toEqual({ tags: ["ruin"] });
  });

  it("pauses on a blank name and saves nothing", async () => {
    const wrapper = mountEditor(existing);
    await edit(wrapper, (vm) => { vm.name = "  "; });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(wrapper.findComponent({ name: "AutosaveStatus" }).props("status")).toBe("paused");
  });

  it("marks provenance edited only when the content changed", async () => {
    const wrapper = mountEditor(existing);
    await edit(wrapper, (vm) => { vm.draft.tags = ["ruin"]; });
    expect(mocks.update.mock.calls[0]![0].update).not.toHaveProperty("ai_provenance");

    await edit(wrapper, (vm) => { vm.description = "New walls"; });
    expect(mocks.update.mock.calls[1]![0].update.ai_provenance).toMatchObject({ edited: true });
  });

  // Bug caught: the Names pick never reaching the column (the pin silently not saved), or Inherit written as "" instead of null.
  it("saves a picked name culture, and Inherit as null", async () => {
    const wrapper = mountEditor({ ...existing, name_culture_id: null } as Location);
    const field = () => wrapper.findComponent({ name: "LocationNamesField" });
    expect(field().props("modelValue")).toBeNull();
    field().vm.$emit("update:modelValue", "grimoire_names_coastal");
    await vi.advanceTimersByTimeAsync(2100);
    await flushPromises();
    expect(mocks.update.mock.calls[0]![0].update).toEqual({ name_culture_id: "grimoire_names_coastal" });

    field().vm.$emit("update:modelValue", null);
    await vi.advanceTimersByTimeAsync(2100);
    await flushPromises();
    expect(mocks.update.mock.calls[1]![0].update).toEqual({ name_culture_id: null });
  });

  // Bug caught: the saved pin not shown when the place opens, so the next save would blank it.
  it("opens on the pin the place already has", () => {
    const wrapper = mountEditor({ ...existing, name_culture_id: "c1" } as Location);
    expect(wrapper.findComponent({ name: "LocationNamesField" }).props("modelValue")).toBe("c1");
  });

  it("Done leaves edit mode and stays on the place", async () => {
    const wrapper = mountEditor(existing);
    press(wrapper, "Done");
    await flushPromises();
    expect(mocks.push).toHaveBeenCalledWith({ query: { tab: "details" } });
  });
});

// Post-mutation navigation: a created place lands on itself in the Atlas, a
// cancelled new place goes back to where it was opened from, and a delete goes
// to the parent (or the bare Atlas).
describe("LocationEditor create, cancel and delete", () => {
  type Vm = { name: string; draft: { audioTheme: string | null; npcOwnerId: string; playerSummary: string }; save: () => Promise<void> };
  beforeEach(() => {
    canCreate.value = true;
    activeCampaignId.value = "campaign-1";
    mocks.create.mockReset().mockResolvedValue({ id: "new-location" });
    mocks.del.mockClear();
    mocks.push.mockClear();
    mocks.confirm.mockReset().mockResolvedValue(true);
    mocks.query.value = { edit: "true", tab: "details" };
  });

  it("writes nothing for a nameless new place", async () => {
    const vm = mountEditor(null).vm as unknown as Vm;
    vm.name = "   ";
    await vm.save();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("trims the name, turns blanks into nulls, and lands on the new place", async () => {
    const vm = mountEditor(null).vm as unknown as Vm;
    vm.name = "  Tower of the Moon  ";
    vm.draft.audioTheme = "   ";
    vm.draft.npcOwnerId = "";
    vm.draft.playerSummary = "";
    await vm.save();
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Tower of the Moon", audio_theme: null, npc_owner_id: null, player_summary: null }),
    );
    expect(mocks.push).toHaveBeenCalledWith("/locations?at=new-location");
  });

  it("keeps the ambient theme a DM typed, trimmed", async () => {
    const vm = mountEditor(null).vm as unknown as Vm;
    vm.name = "Tower";
    vm.draft.audioTheme = "  windswept ";
    await vm.save();
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ audio_theme: "windswept" }));
  });

  it("shows the failure and stays put when the create fails for another reason", async () => {
    mocks.create.mockRejectedValueOnce(new Error("db is down"));
    const wrapper = mountEditor(null);
    const vm = wrapper.vm as unknown as Vm & { saveError: string };
    vm.name = "Tower";
    await vm.save();
    expect(vm.saveError).toBe("db is down");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("Cancel on a new place returns to the parent it was opened from, or the bare Atlas", async () => {
    mocks.query.value = { parent: "site-9" };
    const withParent = mountEditor(null);
    press(withParent, "Cancel");
    await flushPromises();
    expect(mocks.push).toHaveBeenLastCalledWith("/locations?at=site-9");

    mocks.query.value = {};
    const bare = mountEditor(null);
    press(bare, "Cancel");
    await flushPromises();
    expect(mocks.push).toHaveBeenLastCalledWith("/locations");
  });

  it("does not delete when the DM declines the confirmation", async () => {
    mocks.confirm.mockResolvedValue(false);
    const existing = { id: "loc1", campaign_id: "campaign-1", name: "Keep", parent_id: "p1" } as Location;
    press(mountEditor(existing), "Delete place");
    await flushPromises();
    expect(mocks.del).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("deletes, then goes to the parent place, or to the Atlas for a top-level one", async () => {
    const child = { id: "loc1", campaign_id: "campaign-1", name: "Keep", parent_id: "p1" } as Location;
    press(mountEditor(child), "Delete place");
    await flushPromises();
    expect(mocks.del).toHaveBeenCalledWith("loc1");
    expect(mocks.push).toHaveBeenLastCalledWith("/locations?at=p1");

    const top = { id: "loc2", campaign_id: "campaign-1", name: "World", parent_id: null } as Location;
    press(mountEditor(top), "Delete place");
    await flushPromises();
    expect(mocks.push).toHaveBeenLastCalledWith("/locations");
  });

  it("stays on the place when the delete fails", async () => {
    mocks.del.mockRejectedValueOnce(new Error("no"));
    const existing = { id: "loc1", campaign_id: "campaign-1", name: "Keep", parent_id: "p1" } as Location;
    press(mountEditor(existing), "Delete place");
    await flushPromises();
    expect(mocks.push).not.toHaveBeenCalled();
  });
});

describe("LocationEditor Done with edits that did not save (#958)", () => {
  const existing = { id: "loc1", campaign_id: "campaign-1", name: "Keep", location_type: "other", tags: [] } as unknown as Location;

  beforeEach(() => {
    vi.useFakeTimers();
    canCreate.value = true;
    mocks.update.mockReset();
    mocks.push.mockClear();
    mocks.confirm.mockReset();
    mocks.query.value = { edit: "true", tab: "details" };
  });
  afterEach(() => vi.useRealTimers());

  async function doneAfterFailedEdit() {
    mocks.update.mockRejectedValue(new Error("offline"));
    const wrapper = mountEditor(existing);
    (wrapper.vm as unknown as { draft: { tags: string[] } }).draft.tags = ["ruin"];
    press(wrapper, "Done");
    await vi.advanceTimersByTimeAsync(2100);
    await flushPromises();
  }

  it("asks before leaving, and stays when the DM says no", async () => {
    mocks.confirm.mockResolvedValue(false);
    await doneAfterFailedEdit();
    expect(mocks.confirm).toHaveBeenCalledWith(expect.stringContaining("The last save failed."), expect.anything());
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("leaves, dropping the edits, when the DM confirms", async () => {
    mocks.confirm.mockResolvedValue(true);
    await doneAfterFailedEdit();
    expect(mocks.push).toHaveBeenCalledWith({ query: { tab: "details" } });
  });

  it("does not ask when nothing was edited", async () => {
    const wrapper = mountEditor(existing);
    press(wrapper, "Done");
    await flushPromises();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith({ query: { tab: "details" } });
  });
});

// #1125: which floor a place is moved out of Build into Details. Offered only
// where `guard_location_room_parent` lets `is_level` exist: a site under a site.
describe("LocationEditor level assignment", () => {
  const parentSite = { id: "up", name: "Ashmouth", location_type: "dungeon" } as Partial<Location>;

  beforeEach(() => {
    allLocationsRef.value = [parentSite];
  });

  function level(over: Partial<Location> = {}): Location {
    return { id: "down", name: "Cellar", location_type: "dungeon", parent_id: "up", campaign_id: "campaign-1", ...over } as Location;
  }

  it("offers 'a place or a level' for a site under a site, naming the parent", () => {
    const control = mountEditor(level()).findComponent({ name: "SiteLevelAssignment" });
    expect(control.exists()).toBe(true);
    expect(control.attributes("parentname")).toBe("Ashmouth");
  });

  it("does not offer it for a room, whose parent can never hold levels", () => {
    expect(mountEditor(level({ location_type: "room" })).findComponent({ name: "SiteLevelAssignment" }).exists()).toBe(false);
  });

  it("does not offer it under a parent that is not a site", () => {
    allLocationsRef.value = [{ id: "up", name: "Waterdeep", location_type: "city" }];
    expect(mountEditor(level()).findComponent({ name: "SiteLevelAssignment" }).exists()).toBe(false);
  });

  it("does not offer it for a place with no parent, or a place not created yet", () => {
    expect(mountEditor(level({ parent_id: null })).findComponent({ name: "SiteLevelAssignment" }).exists()).toBe(false);
    expect(mountEditor(null).findComponent({ name: "SiteLevelAssignment" }).exists()).toBe(false);
  });
});

describe("LocationEditor writing card (#1460, frame 04)", () => {
  const existing = { id: "loc1", campaign_id: "campaign-1", name: "Keep", location_type: "other", tags: [] } as unknown as Location;

  beforeEach(() => {
    vi.useFakeTimers();
    canCreate.value = true;
    mocks.update.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  // Bug: a tab drawn with v-if unmounts the other half, losing a half-typed field, a tag box or a picker.
  it("keeps both halves mounted when switching Writing and Facts", async () => {
    const wrapper = mountEditor(existing);
    const hidden = (name: string) => wrapper.get(name).attributes("style")?.includes("display: none") ?? false;
    const facts = () => wrapper.findComponent({ name: "LocationEditorFacts" });
    const description = () => wrapper.findComponent({ name: "RichTextEditor" });
    const before = facts().element;
    expect(description().exists()).toBe(true);
    expect(hidden("[data-testid='editor-writing']")).toBe(false);

    wrapper.findComponent({ name: "TabBar" }).vm.$emit("update:modelValue", "facts");
    await wrapper.vm.$nextTick();
    expect(hidden("[data-testid='editor-writing']")).toBe(true);
    expect(description().exists()).toBe(true);
    expect(facts().element).toBe(before);
  });

  // Bug: a new place offering Done (and no Create) leaves it impossible to save.
  it("offers Create and Cancel on a new place, Done on an existing one", () => {
    const fresh = mountEditor(null);
    expect(button(fresh, "Create")).toBeDefined();
    expect(button(fresh, "Done")).toBeUndefined();
    expect(button(fresh, "Delete place")).toBeUndefined();
    const old = mountEditor(existing);
    expect(button(old, "Done")).toBeDefined();
    expect(button(old, "Create")).toBeUndefined();
  });

  // Bug: the old Atlas mounts its own note box under the editor, so a second one here shows the note twice.
  it("carries the DM note only as the details card", () => {
    expect(mountEditor(existing).findComponent({ name: "DmNoteBox" }).exists()).toBe(false);
    expect(mountEditor(existing, true).findComponent({ name: "DmNoteBox" }).exists()).toBe(true);
    expect(mountEditor(null, true).findComponent({ name: "DmNoteBox" }).exists()).toBe(false);
  });

  it("puts a new picture of this place into the draft, so autosave writes it", async () => {
    mountEditor(existing);
    mocks.art.save("loc1", "https://cdn.example.invalid/new.webp");
    await vi.advanceTimersByTimeAsync(2100);
    await flushPromises();
    expect(mocks.update).toHaveBeenCalledOnce();
    expect(mocks.update.mock.calls[0]![0]).toEqual({ id: "loc1", update: { image_url: "https://cdn.example.invalid/new.webp" } });
  });

  // Bug: a generation started on one place and finished after the DM left it lands on whatever is open now.
  it("writes a late picture to the place it was made for, never to the one open now", async () => {
    const wrapper = mountEditor(existing);
    const save = mocks.art.save;
    await wrapper.setProps({ location: { ...existing, id: "loc2", name: "Elsewhere" } as Location });
    save("loc1", "https://cdn.example.invalid/late.webp");
    await vi.advanceTimersByTimeAsync(2100);
    expect(mocks.update.mock.calls.map((c) => c[0])).toEqual([{ id: "loc1", update: { image_url: "https://cdn.example.invalid/late.webp" } }]);
  });

  it("still writes a picture that arrives after the editor closed", async () => {
    const wrapper = mountEditor(existing);
    const save = mocks.art.save;
    wrapper.unmount();
    save("loc1", "https://cdn.example.invalid/late.webp");
    expect(mocks.update).toHaveBeenCalledWith({ id: "loc1", update: { image_url: "https://cdn.example.invalid/late.webp" } });
  });
});

// The phone's writing screen (README: "writing is a full screen editor"): Back, the name, Done.
describe("LocationEditor as the phone's full screen", () => {
  const existing = { id: "loc1", campaign_id: "campaign-1", name: "Keep", location_type: "other", tags: [] } as unknown as Location;

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.update.mockReset();
    mocks.push.mockClear();
    mocks.confirm.mockReset();
    mocks.query.value = { edit: "true", tab: "details" };
  });
  afterEach(() => vi.useRealTimers());

  // Bug: a Back that only pops the route, dropping edits still waiting for the autosave.
  it.each(["Back", "Done"])("%s saves what is waiting, then leaves edit mode", async (label) => {
    mocks.update.mockResolvedValue({ id: "loc1" });
    // The refetch that clears "unsaved" never comes in a unit test, so the leave is the confirmed one.
    mocks.confirm.mockResolvedValue(true);
    const wrapper = mountEditor(existing, true, undefined, true);
    (wrapper.vm as unknown as { draft: { tags: string[] } }).draft.tags = ["ruin"];
    await wrapper.vm.$nextTick();
    press(wrapper, label);
    await vi.advanceTimersByTimeAsync(2100);
    await flushPromises();
    expect(mocks.update).toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith({ query: { tab: "details" } });
  });

  // Bug: both rows drawn, so the desk's Done sits under the screen's own Done.
  it("has its own top row and not the card's breadcrumb or action row", () => {
    const screen = mountEditor(existing, true, undefined, true);
    expect(screen.find("[data-testid=writing-bar]").exists()).toBe(true);
    expect(button(screen, "Back")).toBeDefined();
    expect(button(screen, "Wider")).toBeUndefined();
    const card = mountEditor(existing, true);
    expect(card.find("[data-testid=writing-bar]").exists()).toBe(false);
    expect(button(card, "Back")).toBeUndefined();
  });

  // Bug: the breadcrumb under the top row, so a phone gets two ways to say where it is and loses the height.
  it("leaves the ancestor breadcrumb to the card", () => {
    allLocationsRef.value = [{ id: "p1", name: "Brightwater", parent_id: null }];
    const child = { ...existing, parent_id: "p1" } as Location;
    expect(mountEditor(child, true).text()).toContain("Brightwater");
    expect(mountEditor(child, true, undefined, true).text()).not.toContain("Brightwater");
    allLocationsRef.value = [];
  });

  it("names the place in the top row as it is typed", async () => {
    const wrapper = mountEditor(existing, true, undefined, true);
    (wrapper.vm as unknown as { name: string }).name = "The Keep";
    await wrapper.vm.$nextTick();
    expect(wrapper.get("[data-testid=writing-bar]").text()).toContain("The Keep");
  });
});
