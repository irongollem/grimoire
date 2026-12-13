import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, h } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLookupUiStore } from "@/stores/ui/lookup";
import LookupName from "./LookupName.vue";

beforeEach(() => setActivePinia(createPinia()));

describe("LookupName", () => {
  // Bug caught: the name opening nothing, or its click also selecting the row it sits in.
  it("opens Look up on its subject and keeps the click from the row around it", async () => {
    const rowClicked = vi.fn();
    const subject = { kind: "monster" as const, id: "srd_goblin", name: "Goblin" };
    const row = defineComponent(() => () => h("div", { onClick: rowClicked }, [h(LookupName, { subject }, () => "Goblin")]));
    await mount(row).find("button").trigger("click");
    expect(useLookupUiStore().open).toBe(true);
    expect(useLookupUiStore().subject).toEqual(subject);
    expect(rowClicked).not.toHaveBeenCalled();
  });
});
