// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import RunnerHiddenTag from "./RunnerHiddenTag.vue";

describe("RunnerHiddenTag", () => {
  // Bug caught: the mark rendering with no readable word, so a hidden roll looks like any other.
  it("says hidden", () => {
    expect(mount(RunnerHiddenTag).text()).toBe("hidden");
  });
});
