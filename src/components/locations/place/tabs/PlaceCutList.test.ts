// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import PlaceCutList from "./PlaceCutList.vue";

const mountWith = (n: number) =>
  mount(PlaceCutList, {
    props: { items: Array.from({ length: n }, (_, i) => `p${i}`), cutKey: "inside", match: () => true },
    slots: { default: `<template #default="{ shown }"><i v-for="p in shown" :key="p">{{ p }}</i></template>` },
  });

beforeEach(() => setActivePinia(createPinia()));

describe("PlaceCutList", () => {
  // Bug: "Show all 5" and a filter box over a list that is already whole.
  it("offers neither filter nor Show all at exactly five", () => {
    const five = mountWith(5);
    expect(five.text()).not.toContain("Show all");
    expect(five.find("input").exists()).toBe(false);
  });

  // Bug: the rows past the fifth unreachable.
  it("shows the rest of a longer list on Show all", async () => {
    const six = mountWith(6);
    expect(six.findAll("i")).toHaveLength(5);
    await six.findAll("button").find((b) => b.text() === "Show all 6")!.trigger("click");
    expect(six.findAll("i")).toHaveLength(6);
  });
});
