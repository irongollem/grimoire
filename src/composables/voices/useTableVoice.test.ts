import { beforeEach, describe, expect, it, vi } from "vitest";
import { textsOfUrls, useBlobUrls } from "@/test/blobUrls";
import { createPinia, setActivePinia } from "pinia";
import type { User } from "@supabase/supabase-js";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { safeLocalStorage } from "@/lib/safeLocalStorage";
import { useAuthStore } from "@/stores/auth";
import { useTableVoice, VOICE_CHANGE_PAUSE_MS, type VoiceRequest } from "./useTableVoice";
import type { VoicePlayer } from "@/composables/voices/useClipQueue";

const ok = (audio = "AAAA") => new Response(audio, { status: 200, headers: { "content-type": "audio/mpeg" } });
const line = (text: string) => ({ role: "character" as const, speakerId: "n1", speakerName: "Honeycomb", text, how: null, key: `k:${text}` });

/** A player whose clips end only when the test says so, and which records what was played and what was cut short. */
function manualPlayer() {
  const played: string[] = [];
  const stopped: string[] = [];
  const finish: Array<() => void> = [];
  const player: VoicePlayer = (src) => {
    played.push(src);
    let end!: () => void;
    const done = new Promise<void>((resolve) => { end = resolve; });
    finish.push(end);
    return { done, stop: () => { stopped.push(src); end(); } };
  };
  return { player, played, stopped, finish };
}

function setUp() {
  setActivePinia(createPinia());
  useAuthStore().user = { id: "u1" } as User;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  safeLocalStorage().clear();
  setUp();
});

useBlobUrls();
describe("useTableVoice", () => {
  // Bug caught: a page that starts talking (and spending) without anyone having asked for it.
  it("voices nothing until the player switches voices on", async () => {
    const sent: VoiceRequest[] = [];
    const p = manualPlayer();
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async (r) => { sent.push(r); return ok(); }, player: p.player });
    voice.say([line("Hello.")]);
    await tick();
    expect(sent).toEqual([]);
    voice.setPart("characters", true);
    voice.say([line("Hello.")]);
    await tick();
    expect(sent).toEqual([{ campaignId: "c1", sessionId: "s1", role: "character", speakerId: "n1", speakerName: "Honeycomb", text: "Hello.", how: null, key: "k:Hello." }]);
  });

  // Bug caught: two characters talking over each other, or the second line playing first.
  it("plays the lines one after another, in the order they were said", async () => {
    const p = manualPlayer();
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async (r) => ok(r.text === "First." ? "ONE" : "TWO"), player: p.player });
    voice.setPart("characters", true);
    voice.say([line("First."), line("Second.")]);
    await tick();
    expect(await textsOfUrls(p.played)).toEqual(["ONE"]);
    p.finish[0]();
    await tick();
    expect(await textsOfUrls(p.played)).toEqual(["ONE", "TWO"]);
  });

  // Bug caught: the second voice only asked for once the first has finished playing, so every line after the first is late.
  it("asks for every line at once, and still plays them in order when the second comes back first", async () => {
    const p = manualPlayer();
    const sent: string[] = [];
    let releaseFirst!: () => void;
    const firstHeld = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const voice = useTableVoice({
      campaignId: () => "c1",
      sessionId: () => "s1",
      transport: async (r) => {
        sent.push(r.text);
        if (r.text === "First.") await firstHeld;
        return ok(r.text === "First." ? "ONE" : "TWO");
      },
      player: p.player,
    });
    voice.setPart("characters", true);
    voice.say([line("First."), line("Second.")]);
    await tick();
    expect(sent).toEqual(["First.", "Second."]);
    expect(await textsOfUrls(p.played)).toEqual([]);
    releaseFirst();
    await tick();
    expect(await textsOfUrls(p.played)).toEqual(["ONE"]);
  });

  // Bug caught: hearing a line again paying for the same voice a second time, or queueing behind what is playing.
  it("says a line again at once, cutting off what was playing, without asking the server for it twice", async () => {
    const p = manualPlayer();
    const sent: string[] = [];
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async (r) => { sent.push(r.text); return ok(r.text); }, player: p.player });
    voice.setPart("characters", true);
    const first = { ...line("First."), key: "k1" };
    const second = { ...line("Second."), key: "k2" };
    voice.say([first, second]);
    await tick();
    voice.replay([first]);
    await tick();
    expect(sent).toEqual(["First.", "Second."]);
    expect(await textsOfUrls(p.stopped)).toEqual(["First."]);
    expect(await textsOfUrls(p.played)).toEqual(["First.", "First."]);
  });

  // Bug caught: a line whose voice failed once staying silent for good, because the failure was kept like a clip.
  it("asks again for a line whose voice could not be made the first time", async () => {
    const p = manualPlayer();
    let n = 0;
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async () => (++n === 1 ? new Response("{}", { status: 502 }) : ok("ONE")), player: p.player });
    voice.setPart("characters", true);
    voice.say([line("First.")]);
    await tick();
    voice.replay([line("First.")]);
    await tick();
    expect(await textsOfUrls(p.played)).toEqual(["ONE"]);
  });

  // Bug caught: muting that lets the line in progress finish, or lets the queued ones start afterwards.
  it("falls silent at once when switched off, and plays nothing that was waiting", async () => {
    const p = manualPlayer();
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async () => ok(), player: p.player });
    voice.setPart("characters", true);
    voice.say([line("First."), line("Second.")]);
    await tick();
    voice.setPart("characters", false);
    await tick();
    expect(await textsOfUrls(p.stopped)).toHaveLength(1);
    expect(await textsOfUrls(p.played)).toHaveLength(1);
  });

  // Bug caught: a server without voices being asked again for every line of the sitting.
  it("stops asking once the server says voices are not switched on", async () => {
    let calls = 0;
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async () => { calls++; return new Response("{}", { status: 503 }); }, player: manualPlayer().player });
    voice.setPart("characters", true);
    voice.say([line("First."), line("Second.")]);
    await tick();
    expect(voice.unavailable.value).toBe(true);
    // Both lines of the turn were asked for together; nothing is asked after the answer.
    const asked = calls;
    voice.say([line("Third.")]);
    await tick();
    expect(calls).toBe(asked);
  });

  // Bug caught: one line the server refuses (or a dropped connection) silencing everything after it.
  it("skips a line that cannot be voiced and goes on with the next", async () => {
    const p = manualPlayer();
    let n = 0;
    const voice = useTableVoice({
      campaignId: () => "c1", sessionId: () => "s1", player: p.player,
      transport: async () => { n++; if (n === 1) return new Response("{}", { status: 404 }); if (n === 2) throw new Error("offline"); return ok("THREE"); },
    });
    voice.setPart("characters", true);
    voice.say([line("One."), line("Two."), line("Three.")]);
    await tick();
    await tick();
    expect(await textsOfUrls(p.played)).toEqual(["THREE"]);
  });

  // Bug caught: the choice kept for the browser instead of the account, so one person's setting speaks for another.
  it("remembers the choice for this account only", () => {
    const mine = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async () => ok(), player: manualPlayer().player });
    // The choice is kept per account in a store the whole module shares: an account no other test has used.
    useAuthStore().user = { id: "u-remembers" } as User;
    mine.setPart("narrator", true);
    expect(mine.parts.value).toEqual({ narrator: true, characters: false, player: false });
    useAuthStore().user = { id: "u2" } as User;
    expect(mine.enabled.value).toBe(false);
  });

  // Bug caught: switching one voice off silencing (or leaving on) the others.
  it("keeps the three switches apart, and is silent only when all are off", () => {
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async () => ok(), player: manualPlayer().player });
    useAuthStore().user = { id: "u-three" } as User;
    voice.setPart("narrator", true);
    voice.setPart("player", true);
    voice.setPart("narrator", false);
    expect(voice.parts.value).toEqual({ narrator: false, characters: false, player: true });
    expect(voice.enabled.value).toBe(true);
    voice.setAllOff();
    expect(voice.enabled.value).toBe(false);
  });

  // Bug caught: a stored line (no key) sent with `key: null`, which the server reads as a malformed key; or two
  // different stored lines sharing one cached clip.
  it("asks for a line without a key by its words alone, each line its own clip", async () => {
    const bodies: string[] = [];
    const p = manualPlayer();
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async (r) => { bodies.push(r.text); return ok(r.text); }, player: p.player });
    voice.setPart("characters", true);
    voice.replay([{ ...line("One."), key: null }]);
    await tick();
    voice.replay([{ ...line("Two."), key: null }]);
    await tick();
    expect(bodies).toEqual(["One.", "Two."]);
    expect(await textsOfUrls(p.played)).toEqual(["One.", "Two."]);
  });

  // Bug caught (heard live): the narrator starting on the heels of a character, as if one speaker; and the other
  // side, a pause put between two lines of the same voice.
  it("takes a breath when the voice changes, and none while the same voice goes on", async () => {
    const pauses: number[] = [];
    const p = manualPlayer();
    useAuthStore().user = { id: "u-breath" } as User;
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async () => ok(), player: p.player, pause: async (ms) => { pauses.push(ms); } });
    voice.setPart("characters", true);
    const narrator = { role: "narrator" as const, speakerId: null, speakerName: "The Narrator", text: "Rain starts.", how: null, key: "k:n" };
    voice.say([line("One."), line("Two."), narrator]);
    for (let i = 0; i < 3; i++) {
      await tick();
      p.finish[i]?.();
    }
    await tick();
    expect(await textsOfUrls(p.played)).toHaveLength(3);
    expect(pauses).toEqual([VOICE_CHANGE_PAUSE_MS]);
  });

  // Bug caught (seen live): with the allowance used up, every new line was still asked for and failed in silence.
  it("stops asking once the allowance is used up, until a voice is switched on again", async () => {
    let calls = 0;
    useAuthStore().user = { id: "u-spent" } as User;
    const voice = useTableVoice({ campaignId: () => "c1", sessionId: () => "s1", transport: async () => { calls += 1; return new Response("{}", { status: 402 }); }, player: manualPlayer().player });
    voice.setPart("characters", true);
    voice.say([line("One.")]);
    await tick();
    expect(voice.spent.value).toBe(true);
    voice.say([line("Two.")]);
    await tick();
    expect(calls).toBe(1);
    voice.setPart("characters", true);
    expect(voice.spent.value).toBe(false);
  });
});
