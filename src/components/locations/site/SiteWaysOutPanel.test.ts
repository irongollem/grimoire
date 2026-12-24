import { mount, RouterLinkStub } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SiteWaysOutPanel from "./SiteWaysOutPanel.vue";
import { useLocationsUiStore } from "@/stores/ui/locations";
import type { SiteDoorWithSpaces } from "@/composables/locations/useSiteDoors";

function door(overrides: Partial<SiteDoorWithSpaces> = {}): SiteDoorWithSpaces {
  return {
    id: "d1",
    user_id: "dm-1",
    from_location_id: "nave",
    to_location_id: "cell", leads_out: false,
    label: "",
    is_one_way: false,
    door_kind: "door",
    // Placed by default (#884) — most fixtures are testing an ordinary,
    // fully-resolved door; the "unplaced"/"one-sided" tests below override
    // this explicitly rather than every other test needing to.
    edge_key: "0,0:N",
    segment: null,
    derived_from: "dm",
    dungeon_feature_id: null,
    library_dungeon_feature_id: null,
    starts_locked: false,
    lock_note: null,
    is_secret: false,
    sort_order: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    from_location: { id: "nave", name: "Nave", location_type: "room" },
    to_location: { id: "cell", name: "Abbot's Cell", location_type: "room" },
    ...overrides,
  };
}

const doorsRef = ref<SiteDoorWithSpaces[]>([]);

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/composables/locations/useSiteDoors", () => ({
  useSiteDoors: () => ({ data: doorsRef, isLoading: ref(false) }),
}));
vi.mock("@/composables/locations/useLocationDoors", () => ({
  useCreateLocationDoor: () => ({ mutate: mocks.create, isPending: ref(false) }),
  useUpdateLocationDoor: () => ({ mutate: mocks.update }),
  useDeleteLocationDoor: () => ({ mutate: mocks.remove }),
}));
vi.mock("@/composables/dungeon-features/useDungeonFeatures", () => ({
  useDungeonFeatureIndex: () => ({ data: ref([]) }),
  useDungeonFeature: () => ({ data: ref(null), isLoading: ref(false) }),
  useLibraryDungeonFeature: () => ({ data: ref(null), isLoading: ref(false) }),
}));

const SPACES = [
  { id: "nave", name: "Nave", location_type: "room" as const },
  { id: "cell", name: "Abbot's Cell", location_type: "room" as const },
  { id: "level2", name: "Level 2", location_type: "dungeon" as const },
];

function mountPanel(props: Partial<InstanceType<typeof SiteWaysOutPanel>["$props"]> = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  return mount(SiteWaysOutPanel, {
    props: { siteId: "site-1", spaces: SPACES, ...props },
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  });
}

async function openForm(wrapper: ReturnType<typeof mountPanel>) {
  await findButton(wrapper, "Add a way").trigger("click");
}

function findButton(wrapper: ReturnType<typeof mountPanel>, label: string) {
  const button = wrapper.findAllComponents({ name: "AppButton" }).find((b) => b.props("label") === label);
  if (!button) throw new Error(`no AppButton labelled "${label}"`);
  return button;
}

describe("SiteWaysOutPanel", () => {
  beforeEach(() => {
    mocks.create.mockReset();
    mocks.update.mockReset();
    mocks.remove.mockReset();
    doorsRef.value = [];
  });

  it("lights the way of the row picked, and offers nothing on a way not drawn on the plan (#1460, frame 27)", async () => {
    // Bug: the button lighting the first way whatever row it sits in, or offered where the bar has no edge to draw.
    doorsRef.value = [door({ id: "d1" }), door({ id: "d2", from_location_id: "cell", to_location_id: "nave", leads_out: false }), door({ id: "d3", edge_key: null })];
    const wrapper = mountPanel();
    const buttons = wrapper.findAllComponents({ name: "AppButton" }).filter((b) => b.props("tooltip") === "Show on the plan");
    expect(buttons).toHaveLength(2);
    // Rows list in title order: "Abbot's Cell → Nave" (d2) comes before "Nave → Abbot's Cell" (d1).
    await buttons[0].trigger("click");
    expect(useLocationsUiStore().atlasLitWayId).toBe("d2");
  });

  it("titles a horizontal door with the right-arrow join of its two spaces", () => {
    doorsRef.value = [door({ id: "d1", from_location_id: "nave", to_location_id: "cell", leads_out: false })];
    const wrapper = mountPanel();
    expect(wrapper.text()).toContain("Nave → Abbot's Cell");
  });

  it("titles a vertical door with the down-arrow join, and shows its stair chip", () => {
    doorsRef.value = [
      door({
        id: "d2",
        door_kind: "stair",
        from_location_id: "nave",
        to_location_id: "level2", leads_out: false,
        to_location: { id: "level2", name: "Level 2", location_type: "dungeon" },
      }),
    ];
    const wrapper = mountPanel();
    expect(wrapper.text()).toContain("Nave ↓ Level 2");
    expect(wrapper.text()).toContain("Stair");
  });

  it("shows a secret door's chip and subtitle", () => {
    doorsRef.value = [door({ id: "d1", is_secret: true, label: "behind the ash-screen" })];
    const wrapper = mountPanel();
    expect(wrapper.text()).toContain("secret");
    expect(wrapper.text()).toContain("Secret · behind the ash-screen");
  });

  it("counts every door in the header chip", () => {
    doorsRef.value = [
      door({ id: "d1", from_location_id: "nave", to_location_id: "cell", leads_out: false }),
      door({ id: "d2", door_kind: "stair", from_location_id: "nave", to_location_id: "level2", leads_out: false }),
    ];
    expect(mountPanel().get("header").text()).toMatch(/Ways out\s*2$/);
    doorsRef.value = [door({ id: "d1" })];
    expect(mountPanel().get("header").text()).toMatch(/Ways out\s*1$/);
  });

  it("lists the ways out in title order, whatever order they were stored in", () => {
    doorsRef.value = [
      door({ id: "d1", from_location_id: "nave", to_location_id: "cell", leads_out: false }),
      door({ id: "d2", from_location_id: "cell", to_location_id: "nave", leads_out: false, from_location: { id: "cell", name: "Abbot's Cell", location_type: "room" }, to_location: { id: "nave", name: "Nave", location_type: "room" } }),
    ];
    const titles = mountPanel().findAll("[data-testid='way-title']").map((t) => t.text());
    expect(titles).toEqual(["Abbot's Cell → Nave", "Nave → Abbot's Cell"]);
  });

  describe("verticalOnly", () => {
    it("keeps only stair/shaft doors and hides the add form", () => {
      doorsRef.value = [
        door({ id: "d1", door_kind: "door", from_location_id: "nave", to_location_id: "cell", leads_out: false }),
        door({
          id: "d2",
          door_kind: "stair",
          from_location_id: "nave",
          to_location_id: "level2", leads_out: false,
          to_location: { id: "level2", name: "Level 2", location_type: "dungeon" },
        }),
      ];
      const wrapper = mountPanel({ verticalOnly: true });

      expect(wrapper.text()).toContain("Nave ↓ Level 2");
      expect(wrapper.text()).not.toContain("Nave → Abbot's Cell");
      expect(wrapper.text()).not.toContain("Add");
      expect(wrapper.findAllComponents({ name: "EntityCombobox" })).toHaveLength(0);
    });

    it("renders the frame-06 heading", () => {
      const wrapper = mountPanel({ verticalOnly: true });
      expect(wrapper.text()).toContain("Vertical ways out");
    });
  });

  describe("inline add", () => {
    it("creates a door from the picked spaces, kind, and flags", async () => {
      const wrapper = mountPanel({ editable: true });
      await openForm(wrapper);

      const comboboxes = wrapper.findAllComponents({ name: "EntityCombobox" });
      expect(comboboxes).toHaveLength(2); // from, to — no row is expanded to add a third
      await comboboxes[0]!.vm.$emit("update:modelValue", "nave");
      await comboboxes[1]!.vm.$emit("update:modelValue", "level2");

      const kindSelect = wrapper.findComponent({ name: "AppSelect" });
      await kindSelect.vm.$emit("update:modelValue", "stair");

      await findButton(wrapper, "Add").trigger("click");

      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({
          from_location_id: "nave",
          to_location_id: "level2", leads_out: false,
          door_kind: "stair",
          label: "",
          is_one_way: false,
          starts_locked: false,
          is_secret: false,
          lock_note: null,
        }),
        expect.anything(),
      );
    });

    it("does not create a door when from and to are the same space", async () => {
      const wrapper = mountPanel({ editable: true });
      await openForm(wrapper);
      const comboboxes = wrapper.findAllComponents({ name: "EntityCombobox" });
      await comboboxes[0]!.vm.$emit("update:modelValue", "nave");
      await comboboxes[1]!.vm.$emit("update:modelValue", "nave");

      expect(findButton(wrapper, "Add").props("disabled")).toBe(true);
    });
  });

  describe("read-only vs editable surface (#1125)", () => {
    it("hides the add form and every edit affordance on a read-only surface", () => {
      doorsRef.value = [door({ id: "d1", starts_locked: true, is_secret: true })];
      const wrapper = mountPanel();

      expect(wrapper.findAllComponents({ name: "EntityCombobox" })).toHaveLength(0);
      expect(wrapper.text()).not.toContain("Add");
      // The three facts still read, as badges rather than toggles.
      expect(wrapper.text()).toContain("secret");
      expect(wrapper.text()).toContain("locked");
    });

    // Frame 27: the form is folded behind "+ Add a way", so an open form never pushes the journey off a phone.
    it("keeps the add form folded until Add a way is pressed, then offers it with the footer note", async () => {
      const wrapper = mountPanel({ editable: true });
      expect(wrapper.findAllComponents({ name: "EntityCombobox" })).toHaveLength(0);
      expect(wrapper.text()).toContain("Kind, one way, locked with a key note, secret, label and remove open on a row.");
      await openForm(wrapper);
      expect(wrapper.findAllComponents({ name: "EntityCombobox" })).toHaveLength(2);
    });
  });

  describe("unplaced and one-sided doors (#884)", () => {
    it("on the editable surface offers no Place it: placing a door is the Plan's own Door tool (#884 S11)", () => {
      doorsRef.value = [door({ id: "d1", edge_key: null })];
      const wrapper = mountPanel({ editable: true });
      expect(wrapper.findAllComponents(RouterLinkStub)).toHaveLength(0);
      expect(wrapper.text()).toContain("Not placed");
    });

    // #1125 frame 02: the Overview's read-only list says so, and points at the editor's Plan.
    it("read-only, says an unplaced way out is not on the map and links Place it to this site's Plan", () => {
      doorsRef.value = [door({ id: "d1", edge_key: null })];
      const wrapper = mountPanel({ siteId: "site-1" });
      expect(wrapper.text()).toContain("not on the map");
      const link = wrapper.findComponent(RouterLinkStub);
      expect(link.text()).toBe("Place it");
      expect(link.props("to")).toBe("/locations/site-1/map?layer=zoning");
    });

    it("read-only, does not flag a placed way out as off the map", () => {
      doorsRef.value = [door({ id: "d1", edge_key: "0,0:N" })];
      const wrapper = mountPanel();
      expect(wrapper.text()).not.toContain("not on the map");
      expect(wrapper.findAllComponents(RouterLinkStub)).toHaveLength(0);
    });

    it("titles a one-sided door with 'leads nowhere yet' instead of the far room's name, and chips it", () => {
      doorsRef.value = [door({ id: "d1", edge_key: "0,0:N", to_location_id: null, leads_out: false, to_location: null })];
      const wrapper = mountPanel();
      expect(wrapper.text()).toContain("Nave → leads nowhere yet");
      expect(wrapper.text()).toContain("leads nowhere yet");
    });
  });
});

describe("SiteWaysOutPanel — editable surface", () => {
  const byTooltip = (w: ReturnType<typeof mountPanel>, tooltip: string) =>
    w.findAllComponents({ name: "AppButton" }).find((b) => b.props("tooltip") === tooltip)!;
  const fill = async (w: ReturnType<typeof mountPanel>, from = "nave", to = "cell") => {
    await openForm(w);
    const boxes = w.findAllComponents({ name: "EntityCombobox" });
    await boxes[0]!.vm.$emit("update:modelValue", from);
    await boxes[1]!.vm.$emit("update:modelValue", to);
  };

  beforeEach(() => {
    mocks.create.mockReset();
    mocks.update.mockReset();
    mocks.remove.mockReset();
    doorsRef.value = [door({ id: "d1", starts_locked: true, lock_note: "brass key", label: "iron grille" })];
  });

  it("offers no expand or remove read-only, nor on the vertical rail", () => {
    for (const props of [{}, { editable: true, verticalOnly: true }]) {
      const w = mountPanel(props);
      expect(w.findAllComponents({ name: "AppButton" }).some((b) => b.props("tooltip") === "Remove this way out"), JSON.stringify(props)).toBe(false);
      expect(w.findAllComponents({ name: "AppButton" }).some((b) => b.props("tooltip") === "Edit this way out"), JSON.stringify(props)).toBe(false);
    }
  });

  it("removes a way out by its id", async () => {
    await byTooltip(mountPanel({ editable: true }), "Remove this way out").trigger("click");
    expect(mocks.remove).toHaveBeenCalledWith("d1", expect.anything());
  });

  it("flips the one-way, locked and secret flags from the edit drawer", async () => {
    const w = mountPanel({ editable: true });
    await byTooltip(w, "Edit this way out").trigger("click");
    await byTooltip(w, "Passable only from this side").trigger("click");
    await byTooltip(w, "Starts locked: brass key").trigger("click");
    await byTooltip(w, "Secret: hidden until the party finds it").trigger("click");
    expect(mocks.update.mock.calls.map((c) => c[0])).toEqual([
      { id: "d1", update: { is_one_way: true } },
      { id: "d1", update: { starts_locked: false } },
      { id: "d1", update: { is_secret: true } },
    ]);
  });

  it("changes the kind from the drawer", async () => {
    const w = mountPanel({ editable: true });
    await byTooltip(w, "Edit this way out").trigger("click");
    await w.findAllComponents({ name: "AppSelect" })[0]!.vm.$emit("update:modelValue", "stair");
    expect(mocks.update).toHaveBeenCalledWith({ id: "d1", update: { door_kind: "stair" } }, expect.anything());
  });

  it("trims a label and the lock note, clears a blank note to null, and ignores an unchanged one", async () => {
    const w = mountPanel({ editable: true });
    await byTooltip(w, "Edit this way out").trigger("click");
    const [lockNote, label] = w.findAllComponents({ name: "PlacementNoteInput" });
    label!.vm.$emit("commit", "  portcullis ");
    label!.vm.$emit("commit", "iron grille");
    lockNote!.vm.$emit("commit", "   ");
    lockNote!.vm.$emit("commit", "brass key");
    expect(mocks.update.mock.calls.map((c) => c[0])).toEqual([
      { id: "d1", update: { label: "portcullis" } },
      { id: "d1", update: { lock_note: null } },
    ]);
  });

  it("adds the way out with its label trimmed, the lock note only when locked, then empties the form", async () => {
    mocks.create.mockImplementation((_payload, opts) => opts.onSuccess());
    const w = mountPanel({ editable: true });
    await fill(w);
    await w.findComponent({ name: "AppInput" }).vm.$emit("update:modelValue", "  iron grille ");
    const [oneWay, locked] = w.findAllComponents({ name: "AppCheckbox" });
    await oneWay!.vm.$emit("update:modelValue", true);
    await locked!.vm.$emit("update:modelValue", true);
    const inputs = w.findAllComponents({ name: "AppInput" });
    await inputs[1]!.vm.$emit("update:modelValue", " the brass key ");
    await findButton(w, "Add").trigger("click");
    expect(mocks.create).toHaveBeenCalledWith(
      { from_location_id: "nave", to_location_id: "cell", leads_out: false, label: "iron grille", is_one_way: true, starts_locked: true, lock_note: "the brass key", is_secret: false, door_kind: "door" },
      expect.anything(),
    );
    // Stored, the form folds and the next open starts empty.
    expect(w.findAllComponents({ name: "EntityCombobox" })).toHaveLength(0);
    await openForm(w);
    const boxes = w.findAllComponents({ name: "EntityCombobox" });
    expect(boxes[0]!.props("modelValue")).toBe("");
    expect(boxes[1]!.props("modelValue")).toBe("");
    expect(w.findAllComponents({ name: "AppCheckbox" })[0]!.props("modelValue")).toBe(false);
  });

  it("drops a lock note that was typed and then unlocked", async () => {
    const w = mountPanel({ editable: true });
    await fill(w);
    const locked = w.findAllComponents({ name: "AppCheckbox" })[1]!;
    await locked.vm.$emit("update:modelValue", true);
    await w.findAllComponents({ name: "AppInput" })[1]!.vm.$emit("update:modelValue", "the brass key");
    await locked.vm.$emit("update:modelValue", false);
    await findButton(w, "Add").trigger("click");
    expect(mocks.create.mock.calls[0]![0]).toMatchObject({ starts_locked: false, lock_note: null });
  });

  it("keeps the form filled in when the add fails", async () => {
    mocks.create.mockImplementation((_payload, opts) => opts.onError(new Error("guard")));
    const w = mountPanel({ editable: true });
    await fill(w);
    await findButton(w, "Add").trigger("click");
    expect(w.findAllComponents({ name: "EntityCombobox" })[0]!.props("modelValue")).toBe("nave");
  });

  it("cannot pick the from space as the to space", async () => {
    const w = mountPanel({ editable: true });
    await openForm(w);
    await w.findAllComponents({ name: "EntityCombobox" })[0]!.vm.$emit("update:modelValue", "nave");
    const toOptions = w.findAllComponents({ name: "EntityCombobox" })[1]!.props("options") as { id: string }[];
    expect(toOptions.map((o) => o.id)).not.toContain("nave");
  });
});

describe("SiteWaysOutPanel — one room's view (#1460, frame 27)", () => {
  beforeEach(() => {
    mocks.create.mockReset();
    doorsRef.value = [];
  });
  const titles = (w: ReturnType<typeof mountPanel>) => w.findAll("[data-testid='way-title']").map((t) => t.text().replace(/\s+/g, " "));

  // Bug: a way stored the other way round named the room itself on both ends (or the wrong room), so the DM saw "Door" and no destination.
  it("names the room on the other end for a way stored in either direction", () => {
    doorsRef.value = [
      door({ id: "out", from_location_id: "nave", to_location_id: "cell", leads_out: false }),
      door({
        id: "in",
        from_location_id: "level2",
        to_location_id: "nave", leads_out: false,
        from_location: { id: "level2", name: "Level 2", location_type: "dungeon" },
        to_location: { id: "nave", name: "Nave", location_type: "room" },
      }),
    ];
    const w = mountPanel({ roomId: "nave" });
    expect(titles(w)).toEqual(["Nave → Abbot's Cell", "Nave → Level 2"]);
    // The other room's name links to that place, as the old room list did.
    expect(w.findAllComponents(RouterLinkStub).map((l) => l.props("to"))).toEqual(["/locations?at=cell", "/locations?at=level2"]);
  });

  // Bug: the site's whole graph listed on every room, twenty rows that are not this room's.
  it("lists no way that does not touch the room, nor a one-way way into it", () => {
    doorsRef.value = [
      door({ id: "mine" }),
      door({ id: "other", from_location_id: "cell", to_location_id: "level2", leads_out: false, from_location: { id: "cell", name: "Abbot's Cell", location_type: "room" }, to_location: { id: "level2", name: "Level 2", location_type: "dungeon" } }),
      door({ id: "oneway-in", from_location_id: "cell", to_location_id: "nave", leads_out: false, is_one_way: true, from_location: { id: "cell", name: "Abbot's Cell", location_type: "room" }, to_location: { id: "nave", name: "Nave", location_type: "room" } }),
    ];
    expect(titles(mountPanel({ roomId: "nave" }))).toEqual(["Nave → Abbot's Cell"]);
  });

  // Bug: a way added from a room stored with From picked blank or from another room, so it never showed on the room.
  it("adds from the room and never asks for From", async () => {
    const w = mountPanel({ roomId: "nave", editable: true });
    await openForm(w);
    const boxes = w.findAllComponents({ name: "EntityCombobox" });
    expect(boxes).toHaveLength(1);
    expect((boxes[0]!.props("options") as { id: string }[]).map((o) => o.id)).toEqual(["outside", "cell", "level2"]);
    await boxes[0]!.vm.$emit("update:modelValue", "cell");
    await findButton(w, "Add").trigger("click");
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ from_location_id: "nave", to_location_id: "cell", leads_out: false }), expect.anything());
  });
});

describe("SiteWaysOutPanel — a way that leads out (#1468)", () => {
  beforeEach(() => {
    doorsRef.value = [];
    mocks.create.mockReset();
    mocks.update.mockReset();
  });

  const out = () => door({ to_location_id: null, to_location: null, leads_out: true, from_location: { id: "nave", name: "Nave", location_type: "room", parent: { id: "site-1", name: "Cup Town" } } });

  it("names where it leads and is not called a way to nowhere", () => {
    doorsRef.value = [out()];
    const w = mountPanel();
    expect(w.text()).toContain("Nave → outside, into Cup Town");
    expect(w.text()).not.toContain("leads nowhere yet");
  });

  it("adds a way out from the add form as the flag, with no far end", async () => {
    const w = mountPanel({ roomId: "nave", editable: true, siteName: "Cup Town" });
    await openForm(w);
    const to = w.findComponent({ name: "EntityCombobox" });
    expect(to.props("options")).toContainEqual({ id: "outside", name: "outside, into Cup Town" });
    await to.vm.$emit("update:modelValue", "outside");
    await findButton(w, "Add").trigger("click");
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ to_location_id: null, leads_out: true }), expect.anything());
  });

  it("lets a way with no far end be turned outward, and one with a far end not", async () => {
    doorsRef.value = [door({ to_location_id: null, to_location: null })];
    const w = mountPanel({ editable: true });
    await w.find('[aria-label="Edit this way out"]').trigger("click");
    const toggle = w.findAll("button").find((b) => b.text() === "Leads outside")!;
    await toggle.trigger("click");
    expect(mocks.update).toHaveBeenCalledWith({ id: "d1", update: { leads_out: true } }, expect.anything());

    doorsRef.value = [door()];
    const two = mountPanel({ editable: true });
    await two.find('[aria-label="Edit this way out"]').trigger("click");
    expect(two.findAll("button").some((b) => b.text() === "Leads outside")).toBe(false);
  });
});
