import { DOMWrapper, flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EntityCombobox from "@/components/common/controls/EntityCombobox.vue";
import { useQuickCreate } from "../useQuickCreate";
import QuickCreateSheet from "./QuickCreateSheet.vue";

const mocks = vi.hoisted(() => ({
  npc: vi.fn(),
  quest: vi.fn(),
  note: vi.fn(),
  encounter: vi.fn(),
  location: vi.fn(),
  full: new Set<string>(),
  push: vi.fn(),
  route: { path: "/dashboard" },
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/composables/npcs/useNpcs", () => ({ useCreateNpc: () => ({ mutateAsync: mocks.npc }) }));
vi.mock("@/composables/quests/useQuests", () => ({ useCreateQuest: () => ({ mutateAsync: mocks.quest }) }));
vi.mock("@/composables/notes/useNotes", () => ({ useCreateNote: () => ({ mutateAsync: mocks.note }) }));
vi.mock("@/composables/encounters/useEncounters", () => ({
  useCreateEncounter: () => ({ mutateAsync: mocks.encounter }),
}));
vi.mock("@/composables/locations/useLocations", async () => {
  const { computed } = await import("vue");
  return {
    useCreateLocation: () => ({ mutateAsync: mocks.location }),
    useLocationTree: () => ({ locationOptions: computed(() => [{ id: "mill", name: "Mill", depth: 0 }]) }),
  };
});
vi.mock("@/composables/billing/useQuota", async () => {
  const { computed } = await import("vue");
  return { useQuota: (resource: string) => ({ canCreate: computed(() => !mocks.full.has(resource)) }) };
});
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ success: mocks.success, error: mocks.error, fromError: (e: Error) => e.message }),
}));
vi.mock("vue-router", async (original) => ({
  ...(await original<typeof import("vue-router")>()),
  useRouter: () => ({ push: mocks.push }),
  useRoute: () => mocks.route,
}));

/** Stands in for the paywall, which reads plans and prices; it says which cap it is up for. */
const PaywallStub = defineComponent({
  props: { modelValue: Boolean, resource: { type: String, required: true } },
  template: `<div v-if="modelValue" data-paywall>{{ resource }}</div>`,
});

const quickCreate = useQuickCreate();
let wrapper: VueWrapper | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.full.clear();
  for (const create of [mocks.npc, mocks.quest, mocks.note, mocks.encounter, mocks.location]) {
    create.mockResolvedValue({ id: "new" });
  }
});

afterEach(() => {
  wrapper?.unmount();
  quickCreate.close();
  document.body.innerHTML = "";
});

async function openSheet(...args: Parameters<typeof quickCreate.open>) {
  quickCreate.open(...args);
  wrapper = mount(QuickCreateSheet, {
    attachTo: document.body,
    global: { stubs: { transition: false, PaywallModal: PaywallStub } },
  });
  await flushPromises();
  return wrapper;
}

// The sheet is teleported to the body, where a component wrapper cannot look.
const page = () => new DOMWrapper(document.body);
const field = (name: "name" | "line") => page().get<HTMLInputElement>(`input[name="${name}"]`);

async function fill(name: string, line = "") {
  await field("name").setValue(name);
  await field("line").setValue(line);
}

async function save() {
  await page().get("form").trigger("submit");
  await flushPromises();
}

const pickType = (label: string) => page().get(`button[aria-label="${label}"]`).trigger("click");
const pickPlace = async (w: VueWrapper) => {
  w.getComponent(EntityCombobox).vm.$emit("update:modelValue", "mill");
  await nextTick();
};
const fullForm = () => page().get('button[aria-label="Full form"]').trigger("click");

function deferred() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("QuickCreateSheet saving", () => {
  it("fails if a save navigates, stays open or does not say where the record went", async () => {
    const w = await openSheet("npc");
    await fill("  Ada  ", "owes the party money");
    await pickPlace(w);
    await save();

    expect(mocks.npc).toHaveBeenCalledWith(expect.objectContaining({ name: "Ada", location_id: "mill" }));
    expect(mocks.success).toHaveBeenCalledWith("Ada filed under NPCs");
    expect(mocks.push).not.toHaveBeenCalled();
    expect(quickCreate.request.value).toBeNull();
  });

  it("fails if a name of only spaces is filed", async () => {
    await openSheet("npc");
    await fill("   ");
    await save();

    expect(mocks.npc).not.toHaveBeenCalled();
    expect(page().get('button[type="submit"]').attributes("disabled")).toBeDefined();
  });

  it("fails if a note carries the place picked before the type was switched", async () => {
    const w = await openSheet("npc");
    await fill("Recap", "the bridge fell");
    await pickPlace(w);
    await pickType("Note");
    await save();

    expect(mocks.note).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.note.mock.calls[0])).not.toContain("mill");
    expect(mocks.npc).not.toHaveBeenCalled();
  });

  it("fails if a location's place lands anywhere but its parent", async () => {
    const w = await openSheet("location");
    await fill("Cellar");
    await pickPlace(w);
    await save();

    const [row] = mocks.location.mock.calls[0];
    expect(row.parent_id).toBe("mill");
    expect(row).not.toHaveProperty("location_id");
    expect(row).not.toHaveProperty("campaign_id");
  });

  it("fails if an encounter's line is stored as plain text, not a rich document, or its place is dropped", async () => {
    const w = await openSheet("encounter");
    await fill("Ambush", "four goblins");
    await pickPlace(w);
    await save();

    const [row] = mocks.encounter.mock.calls[0];
    expect(row).toMatchObject({ name: "Ambush", location_id: "mill" });
    expect(JSON.parse(row.description)).toEqual({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "four goblins" }] }],
    });
  });

  it("fails if a blank line or an unpicked place is stored as an empty string", async () => {
    await openSheet("encounter");
    await fill("Ambush", "  ");
    await save();

    expect(mocks.encounter.mock.calls[0][0].description).toBeNull();
    expect(mocks.encounter.mock.calls[0][0].location_id).toBeNull();
  });

  it("fails if a second submit while the first is saving files a duplicate", async () => {
    const pending = deferred();
    mocks.quest.mockReturnValue(pending.promise);
    await openSheet("quest");
    await fill("The mill");
    await save();
    await save();

    expect(mocks.quest).toHaveBeenCalledTimes(1);
    pending.resolve();
  });

  it("fails if a save landing late shuts a sheet opened again since", async () => {
    const pending = deferred();
    mocks.npc.mockReturnValue(pending.promise);
    await openSheet("npc");
    await fill("Ada");
    await save();
    quickCreate.close();
    await nextTick();
    quickCreate.open("npc");
    await nextTick();
    pending.resolve();
    await flushPromises();

    expect(quickCreate.request.value).not.toBeNull();
  });
});

describe("QuickCreateSheet refusals", () => {
  it("fails if a full plan still creates instead of showing that cap's paywall", async () => {
    mocks.full.add("quests");
    await openSheet("quest");
    await fill("The mill");
    await save();

    expect(mocks.quest).not.toHaveBeenCalled();
    expect(page().get("[data-paywall]").text()).toBe("quests");
    expect(quickCreate.request.value).not.toBeNull();
  });

  it("fails if the database's quota refusal is toasted instead of opening the paywall", async () => {
    mocks.location.mockRejectedValue({ message: "quota_exceeded" });
    await openSheet("location");
    await fill("Cellar");
    await save();

    expect(page().get("[data-paywall]").text()).toBe("locations");
    expect(mocks.error).not.toHaveBeenCalled();
    expect(quickCreate.request.value).not.toBeNull();
  });

  it("fails if a failed save shuts the sheet, loses what was typed or says nothing", async () => {
    mocks.npc.mockRejectedValue(new Error("offline"));
    await openSheet("npc");
    await fill("Ada", "owes money");
    await save();

    expect(mocks.error).toHaveBeenCalledWith("offline");
    expect(mocks.success).not.toHaveBeenCalled();
    expect(quickCreate.request.value).not.toBeNull();
    expect(field("name").element.value).toBe("Ada");
    expect(field("line").element.value).toBe("owes money");
  });
});

describe("QuickCreateSheet opening", () => {
  it("fails if the name is not focused the first time the sheet opens", async () => {
    await openSheet("npc");

    expect(document.activeElement).toBe(field("name").element);
  });

  it("fails if switching type drops the typed text or the next bare open forgets the choice", async () => {
    await openSheet("npc");
    await fill("Ada", "owes money");
    await pickType("Quest");

    expect(field("name").element.value).toBe("Ada");
    expect(field("line").element.value).toBe("owes money");
    quickCreate.close();
    quickCreate.open();
    expect(quickCreate.request.value?.type).toBe("quest");
  });

  it("fails if the last opening's text is still there on the next", async () => {
    const w = await openSheet("npc");
    await fill("Ada", "owes money");
    await pickPlace(w);
    quickCreate.close();
    await nextTick();
    quickCreate.open("npc");
    await nextTick();

    expect(field("name").element.value).toBe("");
    expect(field("line").element.value).toBe("");
    expect(page().get('input[data-field="combobox"]').attributes("placeholder")).toBe("None");
  });

  it("fails if the sheet stays over the page after the route changes", async () => {
    const { reactive } = await import("vue");
    const route = reactive({ path: "/dashboard" });
    mocks.route = route;
    await openSheet("npc");
    route.path = "/billing";
    await nextTick();

    expect(quickCreate.request.value).toBeNull();
  });
});

describe("QuickCreateSheet full form", () => {
  it("fails if the page's own create is not run for the type it was lent for", async () => {
    const pageCreate = vi.fn();
    await openSheet("npc", pageCreate);
    await fullForm();

    expect(pageCreate).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
    expect(quickCreate.request.value).toBeNull();
  });

  it("fails if the page's create runs after the type was switched", async () => {
    const pageCreate = vi.fn();
    await openSheet("npc", pageCreate);
    await pickType("Quest");
    await fullForm();

    expect(pageCreate).not.toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith("/quests/new");
    expect(quickCreate.request.value).toBeNull();
  });

  it("fails if a full plan is sent to a create form it cannot save", async () => {
    mocks.full.add("npcs");
    await openSheet("npc");
    await fullForm();

    expect(mocks.push).not.toHaveBeenCalled();
    expect(page().get("[data-paywall]").text()).toBe("npcs");
  });

  it("fails if Full form on typed work opens a blank editor instead of filing it and opening that record", async () => {
    const pageCreate = vi.fn();
    mocks.npc.mockResolvedValue({ id: "ada-1" });
    await openSheet("npc", pageCreate);
    await fill("Ada", "owes money");
    await fullForm();
    await flushPromises();

    expect(mocks.npc).toHaveBeenCalledWith(expect.objectContaining({ name: "Ada" }));
    expect(mocks.push).toHaveBeenCalledWith("/npcs/ada-1");
    expect(pageCreate).not.toHaveBeenCalled();
    expect(quickCreate.request.value).toBeNull();
  });

  it("fails if a Full form whose save failed navigates away and loses the text", async () => {
    mocks.quest.mockRejectedValue(new Error("offline"));
    await openSheet("quest");
    await fill("The mill");
    await fullForm();
    await flushPromises();

    expect(mocks.push).not.toHaveBeenCalled();
    expect(field("name").element.value).toBe("The mill");
    expect(quickCreate.request.value).not.toBeNull();
  });

  it("fails if a Full form save landing after the sheet was reopened drags the DM to the old record", async () => {
    const pending = deferred();
    mocks.npc.mockReturnValue(pending.promise.then(() => ({ id: "old" })));
    await openSheet("npc");
    await fill("Ada");
    await fullForm();
    quickCreate.close();
    await nextTick();
    quickCreate.open("npc");
    await nextTick();
    pending.resolve();
    await flushPromises();

    expect(mocks.push).not.toHaveBeenCalled();
    expect(quickCreate.request.value).not.toBeNull();
  });
});

describe("QuickCreateSheet backdrop", () => {
  const tapBeside = async () => {
    const overlay = page().get('[role="dialog"]').element.parentElement!;
    await new DOMWrapper(overlay).trigger("mousedown");
  };

  it.each(["name", "line"] as const)("fails if a stray tap discards a typed %s", async (typed) => {
    await openSheet("npc");
    await field(typed).setValue("Ada");
    await tapBeside();

    expect(quickCreate.request.value).not.toBeNull();
  });

  it("fails if an untouched sheet cannot be tapped away", async () => {
    await openSheet("npc");
    await field("name").setValue("   ");
    await tapBeside();

    expect(quickCreate.request.value).toBeNull();
  });
});
