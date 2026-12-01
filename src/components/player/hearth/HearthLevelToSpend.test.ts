import { mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const chars = ref<unknown[]>([]);
vi.mock("@/composables/party/usePlayableCharacters", () => ({ usePlayableCharacters: () => ({ characters: chars }) }));

import HearthLevelToSpend from "./HearthLevelToSpend.vue";

const own = (id: string, unspent: number) => ({ kind: "own", member: { id, name: `Hero ${id}`, level: 5, unspent_levels: unspent } });
const mountIt = () => mount(HearthLevelToSpend, { global: { stubs: { RouterLink: RouterLinkStub } } });

describe("HearthLevelToSpend", () => {
  // Bug caught: a Hearth with nothing owed still drew an empty "A level to spend" paper.
  it("draws nothing when no character holds a level", () => {
    chars.value = [own("m1", 0)];
    expect(mountIt().text()).toBe("");
  });

  // Bug caught: frame Return's block lost its words or listed a character that has nothing to spend.
  it("names each character that holds a level, with the way in", () => {
    chars.value = [own("m1", 1), own("m2", 0)];
    const text = mountIt().text();
    expect(text).toContain("A level to spend");
    expect(text).toContain("Hero m1, level 5");
    expect(text).toContain("Choose what it brings");
    expect(text).not.toContain("Hero m2");
  });

  // Bug caught: a character the player only minds was offered their level.
  it("leaves out a character the player is minding", () => {
    chars.value = [{ kind: "minding", member: { id: "m9", name: "Minded", level: 5, unspent_levels: 1 } }];
    expect(mountIt().text()).toBe("");
  });
});
