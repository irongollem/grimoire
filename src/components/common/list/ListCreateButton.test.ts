// @vitest-environment happy-dom
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import ListCreateButton from "./ListCreateButton.vue";
import { barCreateAction } from "@/composables/useBarCreate";

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));

enableAutoUnmount(afterEach);

describe("ListCreateButton", () => {
  // Bug caught: the type dropped on the way to the bar, so "+" on a quick page runs the full form.
  it("lends its quick-create type with the action", () => {
    mount(ListCreateButton, { props: { label: "New Note", quick: "note" }, global: { stubs: { ListActionButton: true } } });
    expect(barCreateAction.value?.quick).toBe("note");
  });
});
