import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, reactive, ref, type Ref } from "vue";
import { useRollSession } from "@/mapwright/composables/useRollSession";
import { useAppUiStore } from "@/stores/ui/app";

const env = vi.hoisted(() => ({
  route: null as unknown as { params: { id: string } },
  place: null as unknown as { value: Record<string, unknown> },
  places: null as unknown as { value: unknown[] | undefined },
  replace: vi.fn(),
  leave: [] as ((to: unknown) => Promise<boolean>)[],
  refetch: vi.fn(async () => {}),
  confirm: vi.fn(async () => false),
  children: [] as string[],
}));
vi.mock("vue-router", () => ({
  useRoute: () => env.route,
  useRouter: () => ({ replace: env.replace }),
  onBeforeRouteLeave: (guard: (to: unknown) => Promise<boolean>) => env.leave.push(guard),
  onBeforeRouteUpdate: vi.fn(),
}));
vi.mock("@/composables/locations/useLocations", () => ({
  getPinnableDescendants: (id: string) => (id === "p" ? env.children.map((name) => ({ id: name, name })) : []),
  useLocation: () => ({ data: env.place, isPending: ref(false), refetch: env.refetch }),
  useAllLocations: () => ({ data: env.places, isPending: ref(false) }),
}));
vi.mock("@/composables/useConfirm", () => ({ useConfirm: () => ({ confirm: env.confirm }) }));

function host({ offers = true } = {}) {
  const keeper = { keeping: ref(false), changed: ref<string | null>(null), discard: vi.fn(async (_ask: () => Promise<boolean>) => false) };
  const preview = { result: ref<unknown>(null), busy: ref(false), failure: ref<string | null>(null), draw: vi.fn(), close: vi.fn() };
  const screen = { key: "a" as string | null, pending: false, blocked: false, opened: 0, paid: null as string | null, holding: ref(false) };
  const maker = { forget: vi.fn(), leavePlace: vi.fn() };
  let started!: ReturnType<ReturnType<typeof useRollSession>["start"]>;
  let roll!: ReturnType<typeof useRollSession>;
  const wrapper = mount(
    defineComponent({
      setup() {
        roll = useRollSession({ keeper, offers: () => offers });
        started = roll.start({
          prepare: () => ({ key: "a", open: () => void (screen.opened += 1) }),
          key: () => screen.key,
          pending: () => screen.pending,
          blocked: () => screen.blocked,
          leaveQuestion: () => screen.paid,
          holding: () => screen.holding.value,
          preview,
          ...maker,
        });
        return () => h("div");
      },
    }),
  );
  return { wrapper, keeper, preview, screen, maker, session: started, roll };
}
/** Whether leaving asked first: the DM in these tests always says stay. */
const asks = async (keeper: { discard: unknown }) => {
  const discard = keeper.discard as ReturnType<typeof vi.fn>;
  discard.mockClear();
  await env.leave.at(-1)?.({ path: "/elsewhere" });
  return discard.mock.calls.length > 0;
};

beforeEach(() => {
  setActivePinia(createPinia());
  env.route = reactive({ params: { id: "p" } });
  env.places = ref<unknown[] | undefined>([]);
  env.place = ref({ id: "p" });
  env.leave.length = 0;
  env.replace.mockClear();
  env.refetch.mockClear();
  env.confirm.mockClear();
  env.children = [];
});

describe("useRollSession", () => {
  // Bug: a place that stopped taking a rolled map unmounted the screen with a paid painting on it.
  it("keeps the screen while a painting is open", () => {
    const { screen, session } = host({ offers: false });
    expect(session.frame.value.offered).toBe(false);
    screen.holding.value = true;
    expect(session.frame.value.offered).toBe(true);
  });

  // Bug: a painting waiting to be accepted was left without a question, or asked as a free unkept change.
  it("asks before leaving a painting, in the painting's own words", async () => {
    const { keeper, screen, session } = host();
    keeper.discard.mockImplementation(async (ask: () => Promise<boolean>) => ask());
    expect(await asks(keeper)).toBe(false);
    screen.paid = "Leave this painting? It is already paid for.";
    expect(await asks(keeper)).toBe(true);
    expect(env.confirm).toHaveBeenLastCalledWith(screen.paid, expect.objectContaining({ confirmLabel: "Leave it" }));
    // The panel's own buttons must not be disabled by the painting they started.
    expect(session.unkept()).toBe(false);
  });

  it("lists places by name as a reader would, accents and Æ included (bug: Éast and Ærin filed after Z)", () => {
    env.children = ["Zell", "Éast", "Ærin", "dun", "Østby", "Fen"];
    let children!: { name: string }[];
    mount(
      defineComponent({
        setup() {
          const keeper = { keeping: ref(false), changed: ref<string | null>(null), discard: vi.fn(async (_ask: () => Promise<boolean>) => false) };
          children = useRollSession({ keeper, offers: () => true }).children.value;
          return () => h("div");
        },
      }),
    );
    expect(children.map((c) => c.name)).toEqual(["Ærin", "dun", "Éast", "Fen", "Østby", "Zell"]);
  });

  // Bug (A4 review): only the pinnable places were left off the picture, so the 61st child and a region holding
  // places of its own were lettered on what players see.
  it("leaves every place beneath this one unlettered, past the pin list's cap and through containers", () => {
    const at = (id: string, parent_id: string | null) => ({ id, name: id, parent_id, location_type: "region", sort_order: null });
    env.places.value = [at("marches", "p"), at("hold", "marches"), ...Array.from({ length: 70 }, (_, n) => at(`farm${n}`, "p")), at("elsewhere", null)];
    const names = host().roll.unlettered.value;
    expect(names).toHaveLength(72);
    expect(names).toEqual(expect.arrayContaining(["marches", "hold", "farm69"]));
  });

  it("opens a place once, however often the row is refetched (bug: a background refetch undoing what the DM is trying)", async () => {
    const { screen } = host();
    env.place.value = { id: "p", name: "again" };
    await flushPromises();
    expect(screen.opened).toBe(1);
  });

  it("opens nothing for a place this maker cannot roll (bug: a map drawn behind the refusal)", async () => {
    const { screen } = host({ offers: false });
    await flushPromises();
    expect(screen.opened).toBe(0);
  });

  it("reloads by forgetting, closing and opening again (bug: the stale recipe and marks left after a refusal)", async () => {
    const { screen, maker, preview, keeper, session } = host();
    (keeper.changed as Ref<string | null>).value = "elsewhere";
    await session.reload();
    expect(env.refetch).toHaveBeenCalled();
    expect(keeper.changed.value).toBeNull();
    expect(maker.forget).toHaveBeenCalled();
    expect(preview.close).toHaveBeenCalled();
    expect(screen.opened).toBe(2);
  });

  it("puts everything away when the screen turns to another place (bug: one place's marks and picture on the next)", async () => {
    const { maker, preview } = host();
    env.route.params.id = "q";
    env.place.value = { id: "q" };
    await flushPromises();
    expect(maker.forget).toHaveBeenCalled();
    expect(maker.leavePlace).toHaveBeenCalled();
    expect(preview.close).toHaveBeenCalled();
  });

  it("asks before leaving for a changed recipe, unkept places or a Keep in flight, and not otherwise (bug: work lost, or a nag)", async () => {
    const { screen, keeper } = host();
    expect(await asks(keeper)).toBe(false);
    screen.key = "b";
    expect(await asks(keeper)).toBe(true);
    screen.key = null;
    expect(await asks(keeper)).toBe(false);
    screen.pending = true;
    expect(await asks(keeper)).toBe(true);
    screen.pending = false;
    keeper.keeping.value = true;
    expect(await asks(keeper)).toBe(true);
  });

  it("asks before another maker takes over unkept work, and passes a clean screen through (bug: a town lost to a tap on Land map)", async () => {
    const { screen, session } = host();
    expect(await session.mayDrop()).toBe(true);
    expect(env.confirm).not.toHaveBeenCalled();
    screen.key = "b";
    expect(await session.mayDrop()).toBe(false);
    env.confirm.mockResolvedValueOnce(true);
    expect(await session.mayDrop()).toBe(true);
    screen.key = "a";
    screen.pending = true;
    expect(session.dirty()).toBe(true);
  });

  it("keeps only a finished, current, unrefused picture (bug: Keep open on a picture that is not what is saved)", () => {
    const { preview, keeper, session } = host();
    expect([session.locked.value, session.canKeep.value]).toEqual([true, false]);
    preview.result.value = {};
    expect([session.locked.value, session.canKeep.value]).toEqual([false, true]);
    preview.busy.value = true;
    expect(session.canKeep.value).toBe(false);
    preview.busy.value = false;
    keeper.changed.value = "elsewhere";
    expect(session.canKeep.value).toBe(false);
    keeper.changed.value = null;
    preview.failure.value = "no";
    expect(session.canKeep.value).toBe(false);
    preview.failure.value = null;
    keeper.keeping.value = true;
    expect(session.locked.value).toBe(true);
  });

  it("is not ready to keep while the maker is still working something out (bug: a map kept without the lock being taken)", () => {
    const { preview, screen, session } = host();
    screen.blocked = true;
    preview.result.value = {};
    expect(session.canKeep.value).toBe(false);
  });

  it("keeps nothing without the list of places (bug: the kept picture letters a hidden place it could not see)", () => {
    env.places.value = undefined;
    const { preview, session } = host();
    preview.result.value = {};
    expect(session.canKeep.value).toBe(false);
    env.places.value = [];
    expect(session.canKeep.value).toBe(true);
  });

  it("leaves the controls on after a drawing that failed (bug: no way out of a recipe that cannot be drawn)", () => {
    const { preview, session } = host();
    preview.failure.value = "no";
    expect(session.locked.value).toBe(false);
  });

  it("goes back to the place only after a Keep that wrote (bug: leaving the screen on a refused Keep)", async () => {
    const { session } = host();
    await session.keep(async () => false);
    expect(env.replace).not.toHaveBeenCalled();
    await session.keep(async () => true);
    expect(env.replace).toHaveBeenCalledTimes(1);
  });

  it("does not pull back a DM who left while Keep was writing (bug: yanked back to the place)", async () => {
    const { wrapper, session } = host();
    await session.keep(async () => {
      wrapper.unmount();
      return true;
    });
    expect(env.replace).not.toHaveBeenCalled();
    expect(useAppUiStore().editorFocus).toBe(false);
  });
});
