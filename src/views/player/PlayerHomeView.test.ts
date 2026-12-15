import { mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayerHomeView from "./PlayerHomeView.vue";

const mocks = vi.hoisted(() => ({
  characters: undefined as { id: string; campaign_id: string | null }[] | undefined,
  charactersError: null as Error | null,
  campaigns: [] as { id: string; name: string }[],
  seats: [] as { campaign_id: string; role: string; party_member_id: string | null }[],
  seatsError: null as Error | null,
  push: vi.fn(),
  switchTo: vi.fn(),
}));

vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/composables/party/useCharacterPool", () => ({
  useCharacterPool: () => ({ data: ref(mocks.characters), isPending: ref(false), error: ref(mocks.charactersError) }),
}));
vi.mock("@/composables/campaign/useCampaigns", () => ({
  usePlayerCampaigns: () => ({ data: ref(mocks.campaigns), isPending: ref(false), error: ref(null) }),
}));
vi.mock("@/composables/campaign/useCampaignMembers", () => ({
  useMyMemberships: () => ({ data: ref(mocks.seats), isPending: ref(false), error: ref(mocks.seatsError) }),
}));
vi.mock("@/composables/party/useMemberClassLabels", () => ({ useMemberClassLabels: () => ({ labelOf: () => "" }) }));
vi.mock("@/composables/party/useCharacterContentReviews", () => ({
  useCharactersContentReviews: () => ({ data: ref([]) }),
  pendingCountByCharacter: () => new Map(),
}));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ fromError: (_e: unknown, text: string) => text }) }));
vi.mock("@/stores/campaign", () => ({ useCampaignStore: () => ({ switchToCampaign: mocks.switchTo }) }));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => ({ refreshMembership: vi.fn() }) }));

const kind = { id: "c1", name: "Kind Country" };
const late = { id: "c2", name: "Late in the Kind Country" };

function mountHome() {
  return mount(PlayerHomeView, {
    global: {
      stubs: {
        CampaignLensNotice: true,
        CharacterPoolCard: true,
        PlayerBooksPanel: true,
        HomeFallenLink: true,
        InviteJoinForm: true,
        RouterLink: true,
      },
    },
  });
}

const waiting = (w: ReturnType<typeof mountHome>) => w.findAll("[data-testid='waiting-campaign']").map((r) => r.find("p").text());
const sections = (w: ReturnType<typeof mountHome>) => w.findAll("section").map((s) => s.attributes("data-tour"));

describe("PlayerHomeView", () => {
  beforeEach(() => {
    mocks.characters = [{ id: "pm1", campaign_id: "c1" }];
    mocks.charactersError = null;
    mocks.seatsError = null;
    mocks.campaigns = [kind, late];
    mocks.seats = [
      { campaign_id: "c1", role: "player", party_member_id: "pm1" },
      { campaign_id: "c2", role: "player", party_member_id: null },
    ];
    mocks.push.mockReset();
    mocks.switchTo.mockReset();
  });

  it("does not list a campaign that already has a character of mine as waiting for one", () => {
    expect(waiting(mountHome())).toEqual(["Late in the Kind Country"]);
  });

  it("keeps a way into a campaign whose character the DM keeps, without asking for another", async () => {
    mocks.seats[1].party_member_id = "dm-kept";
    const w = mountHome();
    expect(waiting(w)).toEqual([]);
    await w.get("[data-testid='kept-seat'] button").trigger("click");
    await flushPromises();
    expect(mocks.switchTo).toHaveBeenCalledWith(late);
    expect(mocks.push).toHaveBeenCalledWith({ name: "play" });
  });

  it("shows a kept seat to a player whose own pool is empty", () => {
    mocks.characters = [];
    mocks.seats[0].party_member_id = "dm-kept";
    const w = mountHome();
    expect(w.findAll("[data-testid='kept-seat']")).toHaveLength(1);
    expect(w.text()).not.toContain("No characters yet");
  });

  it("opens the waiting campaign's own Hearth, not the pool wizard, to make a character", async () => {
    const w = mountHome();
    await w.get("[data-testid='waiting-campaign'] button").trigger("click");
    await flushPromises();
    expect(mocks.switchTo).toHaveBeenCalledWith(late);
    expect(mocks.push).toHaveBeenCalledWith({ name: "play" });
  });

  it("asks for no character while the characters could not be read", () => {
    mocks.characters = undefined;
    mocks.charactersError = new Error("offline");
    const w = mountHome();
    expect(waiting(w)).toEqual([]);
    expect(w.get("[role='alert']").text()).toBe("Couldn't load your characters.");
    expect(w.text()).not.toContain("No characters yet");
  });

  it("puts the invite first for a player with no campaign, and after the characters otherwise", () => {
    expect(sections(mountHome())).toEqual(["character-pool", "waiting-campaigns", "join-campaign"]);
    mocks.campaigns = [];
    mocks.characters = [];
    expect(sections(mountHome())).toEqual(["join-campaign", "character-pool"]);
  });

  it("still shows a campaign-less player the characters they already have", () => {
    mocks.campaigns = [];
    mocks.characters = [{ id: "pm9", campaign_id: null }];
    expect(mountHome().findAll("character-pool-card-stub")).toHaveLength(1);
  });

  // Bug caught: the seat the account holds as DM elsewhere read as a character kept for it to continue.
  it("reads a kept seat from a player seat only", () => {
    mocks.seats = [
      { campaign_id: "c1", role: "player", party_member_id: "pm1" },
      { campaign_id: "c2", role: "dm", party_member_id: "dm-kept" },
    ];
    const w = mountHome();
    expect(w.findAll("[data-testid='kept-seat']")).toHaveLength(0);
    expect(waiting(w)).toEqual(["Late in the Kind Country"]);
  });

  // Bug caught: a failed read of the seats showing a Home with campaigns silently missing.
  it("says so when the campaigns cannot be read", () => {
    mocks.seatsError = new Error("offline");
    expect(mountHome().get("[role='alert']").text()).toBe("Couldn't load your campaigns.");
  });
});
