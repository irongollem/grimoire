import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const mocks = vi.hoisted(() => ({ update: vi.fn() }));
const party = ref<{ id: string }[] | undefined>([{ id: "pm1" }, { id: "pm2" }]);
vi.mock("@/composables/canon/useCanonEntries", () => ({ useUpdateCanonEntry: () => ({ mutate: mocks.update }) }));
const session = ref<{ id: string } | null>({ id: "sess1" });
vi.mock("@/composables/campaign/useCampaignSession", () => ({ useCampaignSession: () => ({ session }) }));
vi.mock("@/composables/party/useParty", () => ({ useParty: () => ({ data: party }) }));

import { useRevealSecret } from "./useRevealSecret";

describe("useRevealSecret", () => {
  beforeEach(() => {
    mocks.update.mockReset();
    party.value = [{ id: "pm1" }, { id: "pm2" }];
    session.value = { id: "sess1" };
  });

  // Bug caught: the secret was stamped revealed but shared with some or none of the party, so a player never read it; or
  // shared as today's list of characters, so one who joins later never does.
  it("reveals to the party itself and stamps the time", () => {
    expect(useRevealSecret().revealSecret("s1")).toBe(true);
    const call = mocks.update.mock.calls[0]![0] as { id: string; patch: { revealed_at: string; audience: string; audience_members: string[] } };
    expect(call.id).toBe("s1");
    expect(call.patch.audience).toBe("party");
    expect(call.patch.audience_members).toEqual([]);
    expect(Number.isNaN(Date.parse(call.patch.revealed_at))).toBe(false);
  });

  // Bug caught: revealing before the party loaded wrote an empty audience, sharing the secret with nobody, silently.
  it("writes nothing while the party has not loaded", () => {
    party.value = undefined;
    const { ready, revealSecret } = useRevealSecret();
    expect(ready.value).toBe(false);
    expect(revealSecret("s1")).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  // Bug caught (#1258 item 23): "Reveal to…" shared with the whole party instead of the members chosen.
  it("reveals only to the members chosen, stamping the open session", () => {
    expect(useRevealSecret().revealSecret("s1", ["pm2"])).toBe(true);
    const { patch } = mocks.update.mock.calls[0]![0] as { patch: { audience: string; audience_members: string[]; revealed_session_id: string | null } };
    expect(patch.audience).toBe("members");
    expect(patch.audience_members).toEqual(["pm2"]);
    expect(patch.revealed_session_id).toBe("sess1");
  });

  // Bug caught: no session running wrote a made-up session id (or failed the write) instead of null, as a Found clue does.
  it("stamps no session when none is running", () => {
    session.value = null;
    useRevealSecret().revealSecret("s1");
    expect((mocks.update.mock.calls[0]![0] as { patch: { revealed_session_id: string | null } }).patch.revealed_session_id).toBeNull();
  });

  // Bug caught: an empty choice stamped the secret revealed with an audience of nobody, so the DM saw "revealed" and no player read it.
  it("writes nothing when no one is chosen", () => {
    expect(useRevealSecret().revealSecret("s1", [])).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  // Bug caught (#1279 item 4): widening restamped the time and session, or dropped members who already had it.
  it("widens a reveal by writing only the audience, the readers' union", () => {
    expect(useRevealSecret().widenReveal("s1", { audience: "members", audience_members: ["pm1"] }, ["pm1", "pm2"])).toBe(true);
    // Everyone named is the party, so the row stays shown to a character who joins later.
    expect(mocks.update).toHaveBeenCalledWith({ id: "s1", patch: { audience: "party", audience_members: [] } });
  });

  // Bug caught: unticking someone in the widen picker took them off the secret.
  it("never takes a reader off", () => {
    party.value = [{ id: "pm1" }, { id: "pm2" }, { id: "pm3" }, { id: "pm4" }];
    useRevealSecret().widenReveal("s1", { audience: "members", audience_members: ["pm1", "pm2"] }, ["pm3"]);
    expect((mocks.update.mock.calls[0]![0] as { patch: { audience_members: string[] } }).patch.audience_members).toEqual(["pm1", "pm2", "pm3"]);
  });

  // Bug caught: a widen that adds no one still wrote.
  it("writes nothing when no one new is added", () => {
    expect(useRevealSecret().widenReveal("s1", { audience: "members", audience_members: ["pm1"] }, ["pm1"])).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  // Bug caught: widening a secret already shown to the party rewrote it as a list, taking a later joiner back out.
  it("writes nothing for a secret already shown to the party", () => {
    expect(useRevealSecret().widenReveal("s1", { audience: "party", audience_members: [] }, ["pm1"])).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
