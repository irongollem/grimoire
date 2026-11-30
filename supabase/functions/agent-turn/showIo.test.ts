import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseFake } from "@/test/supabaseFake";
import { giveHandout, loadHandouts } from "./showIo";

const C = "c1";

const handout = (id: string, title: string, audience: string, audience_members: string[]) => ({
  id,
  title,
  campaign_id: C,
  kind: "handout",
  audience,
  audience_members,
});

function world() {
  const fake = createSupabaseFake();
  fake.seed("scriptorium_documents", [
    handout("h-nobody", "Unseen", "nobody", []),
    handout("h-party", "For all", "party", []),
    handout("h-named", "Held by Pip", "members", ["pip"]),
    handout("h-other", "Held by Wren", "members", ["wren"]),
  ]);
  fake.onRpc("share_handout", () => ({}));
  return fake;
}
const client = (fake: ReturnType<typeof createSupabaseFake>) => fake.client as unknown as SupabaseClient;
const shared = (fake: ReturnType<typeof createSupabaseFake>) => fake.calls.filter((c) => c.kind === "rpc" && c.target === "share_handout");

describe("loadHandouts", () => {
  // Bug caught: reading the dropped list, a party-held handout (empty audience_members) was offered again and again.
  it("offers only the handouts the character does not hold: not the party's, not their own, but another player's", async () => {
    const titles = (await loadHandouts(client(world()), C, "pip")).map((h) => h.title);
    expect(titles).toEqual(["Held by Wren", "Unseen"]);
  });
});

describe("giveHandout", () => {
  // Bug caught: handing a party-held handout to one character narrowed it from the whole party to that character.
  it("writes nothing for a handout the party already holds", async () => {
    const fake = world();
    await giveHandout(client(fake), C, "h-party", "pip");
    expect(shared(fake)).toHaveLength(0);
  });

  it("writes nothing for a handout the character already holds", async () => {
    const fake = world();
    await giveHandout(client(fake), C, "h-named", "pip");
    expect(shared(fake)).toHaveLength(0);
  });

  // Bug caught: handing a handout to one player replaced the holders instead of adding to them.
  it("adds the character to the members who hold it", async () => {
    const fake = world();
    await giveHandout(client(fake), C, "h-other", "pip");
    expect(shared(fake)[0].payload).toEqual({ p_document_id: "h-other", p_party_member_ids: ["wren", "pip"] });
  });

  it("gives a handout held by no one to this character alone", async () => {
    const fake = world();
    await giveHandout(client(fake), C, "h-nobody", "pip");
    expect(shared(fake)[0].payload).toEqual({ p_document_id: "h-nobody", p_party_member_ids: ["pip"] });
  });
});
