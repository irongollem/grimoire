import { describe, it, expect, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { reactive } from "vue";
import LocationCreateView from "./LocationCreateView.vue";

const route = reactive<{ query: Record<string, string> }>({ query: {} });
vi.mock("vue-router", () => ({ useRoute: () => route }));

function typeFor(query: Record<string, string>): unknown {
  route.query = query;
  const w = shallowMount(LocationCreateView, { global: { stubs: { PageHeader: { template: "<div><slot /></div>" } } } });
  return w.findComponent({ name: "LocationEditor" }).props("initialType");
}

describe("LocationCreateView ?type=", () => {
  // Bug: the type in the URL never reaching the form.
  it("presets a valid type", () => {
    expect(typeFor({ parent: "p", type: "store" })).toBe("store");
  });
  // Bug: an unknown value coerced into the form, or "toString" read off the labels' prototype.
  it("ignores an unknown type", () => {
    expect(typeFor({ type: "castle-of-doom" })).toBeUndefined();
    expect(typeFor({ type: "toString" })).toBeUndefined();
    expect(typeFor({})).toBeUndefined();
  });
});
