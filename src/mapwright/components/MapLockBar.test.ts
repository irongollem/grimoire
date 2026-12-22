import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { computed, ref } from "vue";
import MapLockBar, { LAND_LOCK_COPY, LAND_LOCK_STILL, type LockCopy } from "@/mapwright/components/MapLockBar.vue";
import type { LockRefusal, MapLocks } from "@/mapwright/composables/useMapLocks";

const bar = (refused: LockRefusal, copy?: LockCopy) => {
  const locks = {
    pending: ref(false),
    refused: ref(refused),
    canUndo: computed(() => false),
    selectedId: computed(() => null),
    draft: ref(null),
  } as unknown as MapLocks;
  return mount(MapLockBar, { props: copy ? { locks, copy } : { locks } });
};

describe("MapLockBar", () => {
  it("speaks of a town unless given other words", () => {
    // Bug: the land's words becoming the default, on every town.
    const w = bar("nothing");
    expect(w.text()).toContain("streets, houses and names");
    expect(w.get('[role="status"]').text()).toBe("Nothing stands there to lock.");
  });

  it("speaks of a border with the land's words, and says the second line only when given one", () => {
    // Bug: the copy taken for the hint and not for the refusals, or the dial's line always shown.
    const w = bar("nothing", LAND_LOCK_COPY);
    expect(w.text()).toContain("stretch of border");
    expect(w.get('[role="status"]').text()).toBe("No border runs through that ring.");
    expect(w.text()).not.toContain(LAND_LOCK_STILL);
    expect(bar("nothing", { ...LAND_LOCK_COPY, aside: LAND_LOCK_STILL }).text()).toContain(LAND_LOCK_STILL);
  });

  it("says a kept ring holds nothing once the border has left it (bug: a hold that silently does nothing)", () => {
    const locks = { pending: ref(false), refused: ref(null), canUndo: computed(() => false), selectedId: computed(() => null), draft: ref(null) } as unknown as MapLocks;
    const text = (idle: number) => mount(MapLockBar, { props: { locks, copy: LAND_LOCK_COPY, idle } }).text();
    expect(text(0)).not.toContain("holds nothing");
    expect(text(1)).toContain("One held ring touches no border now, so it holds nothing.");
    expect(text(2)).toContain("2 held rings touch no border now, so they hold nothing.");
  });
});
