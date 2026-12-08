import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";

const { fake } = await vi.hoisted(async () => {
  const { createSupabaseFake } = await import("@/test/supabaseFake");
  return { fake: createSupabaseFake() };
});
vi.mock("@/lib/supabase", () => ({ supabase: fake.client }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: ref([{ id: "m1", name: "Ilra" }, { id: "m2", name: "Bram" }]) }) }));
vi.mock("@/composables/npcs/useNpcs", () => ({
  useNpcs: () => ({
    data: ref([
      { id: "n1", name: "Corvin", disguise_name: null, disguise_portrait_url: null, is_revealed: true },
      { id: "n2", name: "The Baron", disguise_name: "Mr Grey", disguise_portrait_url: null, is_revealed: false },
    ]),
  }),
}));

import { useCampaignStore } from "@/stores/campaign";
import AcquaintancePicker from "./AcquaintancePicker.vue";

const row = (id: string, npc: string, member: string, campaign = "c1") => ({ id, campaign_id: campaign, npc_id: npc, party_member_id: member, created_at: "2026-12-08T10:00:00Z" });

function mountPicker() {
  return mount(AcquaintancePicker, { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }]], stubs: { teleport: true } }, attachTo: document.body });
}
const find = (testid: string) => document.body.querySelector<HTMLElement>(`[data-testid="${testid}"]`);

beforeEach(() => {
  fake.reset();
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = "c1";
});
afterEach(() => {
  document.body.innerHTML = "";
});

describe("AcquaintancePicker", () => {
  // Bug caught: marks listed under the wrong party member, or a disguised character listed by their true name.
  it("lists, per party member, who knows them, by disguise name where disguised", async () => {
    fake.seed("character_acquaintances", [row("a1", "n1", "m1"), row("a2", "n2", "m2")]);
    mountPicker();
    await flushPromises();
    expect(find("acquaintances-m1")!.textContent).toContain("Ilra");
    expect(find("acquaintances-m1")!.textContent).toContain("Corvin");
    expect(find("acquaintances-m1")!.textContent).not.toContain("Mr Grey");
    expect(find("acquaintances-m2")!.textContent).toContain("Mr Grey");
    expect(find("acquaintances-m2")!.textContent).not.toContain("The Baron");
  });

  // Bug caught: a party member nobody knows rendering as a blank row.
  it("says so when nobody knows a party member yet", async () => {
    mountPicker();
    await flushPromises();
    expect(find("acquaintances-m1")!.textContent).toContain("Nobody yet");
  });

  // Bug caught: the remove control deleting nothing, or another pair.
  it("removes a mark when its remove button is pressed", async () => {
    fake.seed("character_acquaintances", [row("a1", "n1", "m1"), row("a2", "n2", "m2")]);
    mountPicker();
    await flushPromises();
    find("acquaintance-a1")!.querySelector<HTMLButtonElement>("button")!.click();
    await flushPromises();
    expect(fake.rows("character_acquaintances").map((r) => r.id)).toEqual(["a2"]);
  });

  // Bug caught: the add writing the pair against the wrong party member, or offering someone already listed.
  it("adds the picked character for that party member and does not offer those already listed", async () => {
    fake.seed("character_acquaintances", [row("a1", "n1", "m1")]);
    mountPicker();
    await flushPromises();
    const input = find("acquaintances-m1")!.querySelector<HTMLInputElement>("input")!;
    input.focus();
    input.click();
    await flushPromises();
    const options = [...document.body.querySelectorAll("li")].map((li) => li.textContent?.trim());
    expect(options).not.toContain("Corvin ×");
    const mr = [...document.body.querySelectorAll<HTMLElement>("ul.fixed li")];
    expect(mr.map((li) => li.textContent?.trim())).toEqual(["Mr Grey"]);
    mr[0].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    await flushPromises();
    expect(fake.rows("character_acquaintances").filter((r) => r.id !== "a1")).toMatchObject([{ campaign_id: "c1", npc_id: "n2", party_member_id: "m1" }]);
  });
});
