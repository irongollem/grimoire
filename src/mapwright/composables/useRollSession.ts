/**
 * The place behind a "Roll a map" screen (#1456), whichever maker draws it: loading it, opening it once, the
 * guard over unkept changes, and leaving after Keep. Two steps, because the maker's own composables need the
 * place before the maker can say how to open it: call `useRollSession`, then `start`.
 */
import { computed, onBeforeUnmount, shallowRef, watch, type Ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getPinnableDescendants, useAllLocations, useLocation } from "@/composables/locations/useLocations";
import { useConfirm } from "@/composables/useConfirm";
import { useUnsavedGuard } from "@/composables/useUnsavedGuard";
import { placeRoute } from "@/lib/locations/placeRoute";
import { namesBeneath } from "@/lib/locations/tree";
import type { ChildPlace } from "@/mapwright/lib/place/pins";
import type { generatorFor } from "@/mapwright/public/placeRecipe";
import { useAppUiStore } from "@/stores/ui/app";
import type { View } from "@/mapwright/public/types";
import type { Location } from "@/types/location.types";

/** Why a place has no map to roll, whichever maker was about to. */
const ROLL_REFUSAL = "A map can be rolled for a land, a settlement or a district that is not a battle map and has no drawing or plan.";

export type Maker = NonNullable<ReturnType<typeof generatorFor>>;

/** Letters that NFD leaves whole, read as the letters they sort beside. */
const FOLDED: Record<string, string> = { æ: "ae", ø: "o", œ: "oe", ß: "ss", đ: "d", ł: "l", þ: "th" };

/** Ordinal, not by locale: nothing in src/mapwright may follow the machine's (`lib/determinism.test.ts`). */
const sortKey = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[æøœßđłþ]/g, (letter) => FOLDED[letter] ?? letter);

export interface RollKeeper {
  /** A Keep is being written. */
  keeping: Ref<boolean>;
  /** Why Keep was refused because the place changed elsewhere. */
  changed: Ref<string | null>;
  discard: (ask: () => Promise<boolean>) => Promise<boolean>;
}

export interface RollMaker {
  /** The place's recipe, stored or first-built; `key` marks it as unchanged. Null while it cannot be built yet. */
  prepare: (place: Location) => { key: string; open: () => void } | null;
  /** The key of what is on screen; null with nothing on it. */
  key: () => string | null;
  /** Unkept work the recipe's key does not show. */
  pending: () => boolean;
  /** What leaving would lose besides unkept work (a painting), in the words to ask with; null when nothing. */
  leaveQuestion?: () => string | null;
  /** A painting is open: the screen stays even if the place stops taking a rolled map, so it can be saved. */
  holding?: () => boolean;
  /** Histories and selections belong to the place as loaded. */
  forget: () => void;
  /** Puts the tools away when the screen turns to another place. */
  leavePlace?: () => void;
  preview: {
    result: Ref<unknown>;
    busy: Ref<boolean>;
    /** A maker that shows its map growing says when the canvas holds that and not the picture. */
    sketching?: Ref<boolean>;
    failure: Ref<string | null>;
    draw: () => unknown;
    close: () => void;
  };
  /** What `prepare` needs is still being read; it is asked again when this changes. */
  waiting?: () => boolean;
  /** Something else is still being worked out, so not yet to be kept. */
  blocked?: () => boolean;
}

/**
 * Rolling through a window (decision 7): the session works on the ancestor, whose recipe every mark lands on, and
 * the DM goes back to the window's own place.
 */
export interface WindowSession {
  hostId: string;
  placeId: string;
  placeName: string;
  /** The line under the name on the window's title plate. */
  sentence: string;
  view: View;
}

export function useRollSession({ keeper, offers, through }: { keeper: RollKeeper; offers: (place: Location) => boolean; through?: WindowSession }) {
  const route = useRoute();
  const router = useRouter();
  const { confirm } = useConfirm();

  const appUi = useAppUiStore();
  appUi.editorFocus = true;

  const routeId = computed(() => (typeof route.params.id === "string" ? route.params.id : ""));
  const placeId = computed(() => through?.hostId ?? routeId.value);
  const { data: place, isPending, refetch } = useLocation(placeId);
  // The place's own campaign: a place opened by link may not be in the active one.
  const { data: places, isPending: placesPending } = useAllLocations(
    () => !!place.value,
    () => place.value?.campaign_id ?? null,
  );
  const loading = computed(() => !!placeId.value && isPending.value);
  const offered = computed(() => !!place.value && offers(place.value));
  const backTo = computed(() => (place.value ? placeRoute(through?.placeId ?? placeId.value) : "/locations"));
  // A district is a place of its own and also holds places: one made inside it has its pin on this map.
  const children = computed<ChildPlace[]>(() => {
    const all = places.value ?? [];
    const own = getPinnableDescendants(placeId.value, all);
    const inDistricts = own.filter((child) => child.location_type === "district").flatMap((ward) => getPinnableDescendants(ward.id, all));
    return [...own, ...inDistricts]
      .map((child) => ({ child, key: sortKey(child.name) }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(({ child }) => child);
  });

  // What no drawing letters: every place beneath this one, however deep and however many. `children` is what can be
  // pinned here, capped and walking through regions, so it is not the list of names to leave off.
  const unlettered = computed(() => namesBeneath(places.value ?? [], placeId.value));

  /** The place as it was when the screen opened; keeping is refused if it holds something else by then. */
  let opened: { row: Location; key: string } | null = null;
  const openedRow = shallowRef<Location | null>(null);

  let leaving = false;
  onBeforeUnmount(() => {
    leaving = true;
    appUi.editorFocus = false;
  });

  function start(maker: RollMaker) {
    const { preview } = maker;
    const ready = computed(() => preview.result.value !== null);

    // Opened once per place: a later refetch of the row must not undo what the DM is trying.
    function openPlace() {
      const of = place.value;
      if (!of || opened?.row.id === of.id || !offers(of)) return;
      const prepared = maker.prepare(of);
      if (!prepared) return;
      opened = { row: of, key: prepared.key };
      openedRow.value = of;
      prepared.open();
    }
    watch([place, placesPending, () => maker.waiting?.()], openPlace, { immediate: true, flush: "post" });

    function drop() {
      opened = null;
      openedRow.value = null;
      maker.forget();
    }

    async function reload() {
      await refetch();
      keeper.changed.value = null;
      drop();
      preview.close();
      openPlace();
    }

    watch(placeId, () => {
      drop();
      maker.leavePlace?.();
      preview.close();
    });

    /** Unkept work on screen. A Keep in flight counts, changed or not: leaving then decides whether it is saved. */
    function unkept() {
      const key = maker.key();
      return keeper.keeping.value || (!!opened && key !== null && key !== opened.key) || maker.pending();
    }

    const dirty = () => unkept() || !!maker.leaveQuestion?.();

    /** A painting has its own words: it was paid for, which "not kept" does not say. */
    function ask(unkeptQuestion: string) {
      const paid = maker.leaveQuestion?.();
      return paid
        ? confirm(paid, { title: "Leave the painting", confirmLabel: "Leave it" })
        : confirm(unkeptQuestion, { title: "Discard changes", confirmLabel: "Discard" });
    }

    /** Whether what is on screen may be dropped for the other maker's: asked only when something is unkept. */
    async function mayDrop() {
      return !dirty() || ask("This map has not been kept. Switch anyway?");
    }

    /** The DM's tap on the other maker, or on the one already up. */
    async function switchMaker(from: Maker, to: Maker, go: (maker: Maker) => void) {
      if (to !== from && (await mayDrop())) go(to);
    }

    const guard = useUnsavedGuard({
      isDirty: dirty,
      ask: async () => {
        const leave = await keeper.discard(() => ask("This map has not been kept. Leave anyway?"));
        if (leave) leaving = true;
        return leave;
      },
    });

    // A drawing that failed leaves the controls on: changing them is how the DM gets out of it.
    const locked = computed(() => keeper.keeping.value || (!ready.value && !preview.failure.value));
    /** Keep saves what is on screen, so not while a newer drawing is on its way or the last one failed. */
    const canKeep = computed(
      // Without the list of places, the kept picture would letter the ones it must leave off.
      () => places.value !== undefined && ready.value && !preview.busy.value && !preview.failure.value && !keeper.changed.value && !maker.blocked?.(),
    );

    /** Writes the map over the place as opened, then goes back to the place. */
    async function keep(write: (row: Location) => Promise<boolean>) {
      if (!opened) return;
      const { row } = opened;
      const kept = await write(row);
      if (kept) await leaveFor(row.id);
    }

    /** Back to the place once its row has been written; the opened row is stale after that. */
    async function leaveFor(id: string) {
      // A DM already on their way elsewhere is not pulled back to the place.
      if (leaving) return;
      guard.allowLeave();
      await router.replace(placeRoute(through?.placeId ?? id));
    }

    const leaveForPlace = () => (opened ? leaveFor(opened.row.id) : Promise.resolve());

    /** What `RollShell` is told, the same for either maker. */
    const frame = computed(() => ({
      loading: loading.value,
      placeName: through?.placeName ?? place.value?.name ?? null,
      offered: offered.value || !!maker.holding?.(),
      refusal: ROLL_REFUSAL,
      backTo: backTo.value,
      ready: ready.value,
      busy: preview.busy.value,
      sketching: preview.sketching?.value,
      failure: preview.failure.value,
      changed: keeper.changed.value,
      keeping: keeper.keeping.value,
      rerollDisabled: locked.value,
      keepDisabled: !canKeep.value,
      onReload: reload,
      onRetry: () => void preview.draw(),
    }));

    return { frame, ready, locked, canKeep, reload, keep, dirty, unkept, leaveForPlace, mayDrop, switchMaker };
  }

  return { placeId, place, places, placesPending, children, unlettered, loading, offered, backTo, openedRow, start };
}
