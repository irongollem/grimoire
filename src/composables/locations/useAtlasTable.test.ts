// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, nextTick, ref, shallowRef, toValue, type MaybeRefOrGetter, type Ref } from "vue";
import { useAtlasTable } from "./useAtlasTable";
import type { Location } from "@/types/location.types";

// What this reader may have, by id.
const env = vi.hoisted(() => ({ rows: null as unknown as { value: { id: string }[] } }));

vi.mock("@/composables/locations/atlasSource", () => ({
  useAtlasSource: () => ({
    useRoads: () => ({ data: ref([]) }),
    usePlace: (id: MaybeRefOrGetter<string | null>) => ({
      data: computed(() => env.rows.value.find((row) => row.id === toValue(id)) ?? null),
      isError: computed(() => !!toValue(id) && !env.rows.value.some((row) => row.id === toValue(id))),
    }),
  }),
}));
vi.mock("@/composables/locations/useResolvedMap", () => ({
  useResolvedMap: (place: Ref<Location | null>) => ({
    resolved: computed(() => (place.value ? { kind: "own" } : null)),
    mapPlace: place,
    map: { shown: place, isWindow: ref(false), host: ref(null) },
    stack: ref({ primary: null, blank: null }),
    lit: ref(null),
    litRoomId: ref(null),
    putPin: vi.fn(),
    error: ref(null),
  }),
}));

const town = { id: "town", name: "Town", parent_id: null, location_type: "city" } as unknown as Location;

enableAutoUnmount(afterEach);
beforeEach(() => {
  setActivePinia(createPinia());
  env.rows = shallowRef([town, { id: "inn" }]);
});

function table(on: Ref<Location | null>) {
  let state!: ReturnType<typeof useAtlasTable>;
  mount(defineComponent({
    setup() {
      state = useAtlasTable({
        place: () => on.value,
        index: () => ({ byId: new Map(), childIds: new Map(), rootIds: [], descendantCount: new Map() }),
        free: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
        frameSize: () => ({ width: 0, height: 0 }),
        frameOrigin: () => undefined,
        frame: ref(null),
        pinsLayer: ref(null),
        select: vi.fn(),
        usePins: () => ref([]),
      });
      return () => h("div");
    },
  }));
  return state;
}

describe("useAtlasTable: what stays up", () => {
  // Bug: an empty table flashing between two maps.
  it("holds the last map while the next place is only loading", async () => {
    const on = shallowRef<Location | null>(town);
    const state = table(on);
    on.value = null;
    await nextTick();
    expect(state.view.value?.placeId).toBe("town");
    expect(state.place.value?.id).toBe("town");
  });

  // Bug (A4 review): a place hidden from the player stayed on their screen, picture, pins and name.
  it("clears a place the reader can no longer have", async () => {
    const on = shallowRef<Location | null>(town);
    const state = table(on);
    env.rows.value = [{ id: "inn" }];
    on.value = null;
    await nextTick();
    expect([state.place.value, state.view.value, state.row.value]).toEqual([null, null, null]);
  });
});
