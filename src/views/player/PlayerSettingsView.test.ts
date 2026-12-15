// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowMount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

const { auth } = vi.hoisted(() => ({ auth: { isPlayer: true } }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));

import PlayerSettingsView from "./PlayerSettingsView.vue";

const sections = () => {
  const view = shallowMount(PlayerSettingsView);
  return {
    displayName: view.findComponent({ name: "PlayerSettingsDisplayName" }).exists(),
    appearance: view.findComponent({ name: "PlayerSettingsAppearance" }).exists(),
  };
};

describe("PlayerSettingsView", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // Bug caught: a player with no campaign offered a Display Name whose Save does nothing (#1437 y6).
  it("offers what belongs to a table only to someone at one", () => {
    auth.isPlayer = false;
    expect(sections()).toEqual({ displayName: false, appearance: true });
    auth.isPlayer = true;
    expect(sections()).toEqual({ displayName: true, appearance: true });
  });
});
