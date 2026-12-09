import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HandoutShareControl from "./HandoutShareControl.vue";
import { useCampaignStore } from "@/stores/campaign";

const present = { name: "PresentControl", props: ["kind", "id"], template: '<i data-testid="present" :data-kind="kind" :data-id="id" />' };
const handout = { id: "d1", title: "T", campaign_id: "c1", audience: "nobody" as const, audience_members: [] as string[], updated_at: "x", theme: "letter" as const };
const dialog = { props: ["open", "handout"], template: '<i data-testid="dialog" :data-open="open" />' };

function mountControl(props: Record<string, unknown> = {}, campaignId: string | null = "c1") {
  setActivePinia(createPinia());
  useCampaignStore().activeCampaignId = campaignId;
  return mount(HandoutShareControl, { props: { handout, ...props }, global: { stubs: { HandoutShareDialog: dialog, PresentControl: present } } });
}
const give = (w: ReturnType<typeof mountControl>) => w.findAll("button").find((b) => b.text().includes("Give to players"))!;

describe("HandoutShareControl", () => {
  beforeEach(() => vi.clearAllMocks());

  it("opens the Give dialog", async () => {
    const w = mountControl();
    await give(w).trigger("click");
    expect(w.get('[data-testid="dialog"]').attributes("data-open")).toBe("true");
  });

  it("saves first, and a save that does not land cancels the give", async () => {
    const prepare = vi.fn().mockResolvedValue(false);
    const w = mountControl({ prepare });
    await give(w).trigger("click");
    await flushPromises();
    expect(prepare).toHaveBeenCalled();
    expect(w.get('[data-testid="dialog"]').attributes("data-open")).toBe("false");
  });

  it("offers Present to the table beside Give, for this handout", () => {
    expect(mountControl().get('[data-testid="present"]').attributes()).toMatchObject({ "data-kind": "handout", "data-id": "d1" });
  });

  // Bug: a document outside the active campaign could be put on the players' screens by a control that could not give it.
  it("cannot give or present a document that is not in the active campaign", () => {
    const w = mountControl({ handout: { ...handout, campaign_id: "other" } });
    expect(w.find('[data-testid="present"]').exists()).toBe(false);
    expect(give(w).attributes("disabled")).toBeDefined();
    expect(w.text()).toContain("Switch to this document's campaign");
  });

  it("offers to move an account-wide document into the active campaign", async () => {
    const w = mountControl({ handout: { ...handout, campaign_id: null }, activeCampaignName: "Sothery" });
    await w.findAll("button").find((b) => b.text().includes("Move it into Sothery"))!.trigger("click");
    expect(w.emitted("moveToCampaign")).toHaveLength(1);
  });
});
