import { describe, expect, it } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import { reloadIsHeld } from "@/lib/reloadHolds";
import { readVoiceResponse, useClipQueue, type VoicePlayer } from "./useClipQueue";
import type { ClipEnvironment, StreamedClip } from "./streamedClip";

const clipOf = (src: string, release: () => void = () => {}): StreamedClip => ({ src, again: Promise.resolve(src), release });

function manualPlayer() {
  const stopped: string[] = [];
  const player: VoicePlayer = (src) => ({ done: new Promise<void>(() => {}), stop: () => void stopped.push(src) });
  return { player, stopped };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("useClipQueue", () => {
  // Bug caught: a deploy's page load cutting the narrator off mid-sentence, and a closed page holding every later build back.
  it("holds a reload back while a voice reads, and no longer once its page is gone", async () => {
    const scope = effectScope();
    const q = scope.run(() => useClipQueue({ owner: ref("a"), player: manualPlayer().player }))!;
    expect(reloadIsHeld()).toBe(false);
    q.enqueue([{ clip: Promise.resolve(clipOf("clip")), voice: "x" }]);
    await tick();
    expect(reloadIsHeld()).toBe(true);
    scope.stop();
    expect(reloadIsHeld()).toBe(false);
  });

  // Bug caught: one account running out of credits silencing the next account to sign in on the same tab, and the
  // first account's audio playing on after the switch.
  it("forgets the last account's refusals and stops its audio when another account signs in", async () => {
    const owner = ref<string | null>("a");
    const p = manualPlayer();
    const q = useClipQueue({ owner, player: p.player });
    await q.fetchClip(async () => new Response(JSON.stringify({ error: "insufficient_credits" }), { status: 402 }));
    expect(q.broke.value).toBe(true);
    q.enqueue([{ clip: Promise.resolve(clipOf("clip-a")), voice: "x" }]);
    await tick();
    expect(q.speaking.value).toBe(true);

    owner.value = "b";
    await nextTick();
    expect(q.broke.value).toBe(false);
    expect(p.stopped).toEqual(["clip-a"]);
  });

  // Bug caught: two enqueues in the gap while the first clip is still being made starting two loops that play over
  // each other.
  it("plays one clip at a time when a second batch arrives while the first is still being made", async () => {
    const played: string[] = [];
    const finish: Array<() => void> = [];
    const player: VoicePlayer = (src) => {
      played.push(src);
      return { done: new Promise<void>((resolve) => finish.push(resolve)), stop: () => {} };
    };
    const q = useClipQueue({ owner: ref("a"), player });
    let make!: (clip: StreamedClip) => void;
    q.enqueue([{ clip: new Promise<StreamedClip>((resolve) => (make = resolve)), voice: "x" }]);
    q.enqueue([{ clip: Promise.resolve(clipOf("two")), voice: "x" }]);
    make(clipOf("one"));
    await tick();
    expect(played).toEqual(["one"]);
    finish[0]();
    await tick();
    expect(played).toEqual(["one", "two"]);
  });

  // Bug caught: the AI table reading "no voice is speaking" while a reply's first clip was still being made, and the
  // characters going on over lines nobody had heard yet.
  it("is busy while a clip is being made, not only while one plays", async () => {
    const q = useClipQueue({ owner: ref("a"), player: () => ({ done: Promise.resolve(), stop: () => {} }) });
    let make!: (clip: StreamedClip | null) => void;
    q.enqueue([{ clip: new Promise<StreamedClip | null>((resolve) => (make = resolve)), voice: "x" }]);
    expect(q.speaking.value).toBe(false);
    expect(q.busy.value).toBe(true);
    make(null);
    await tick();
    expect(q.busy.value).toBe(false);
  });

  // Bug caught: a one-shot stream URL never freed after its play (a leak per spoken line), or freed while still playing.
  it("frees a clip's one-shot URL once its play is over, and not before", async () => {
    const freed: string[] = [];
    let end!: () => void;
    const player: VoicePlayer = () => ({ done: new Promise<void>((resolve) => (end = resolve)), stop: () => {} });
    const q = useClipQueue({ owner: ref("a"), player });
    q.enqueue([{ clip: Promise.resolve(clipOf("one", () => void freed.push("one"))), voice: "x" }]);
    await tick();
    expect(freed).toEqual([]);
    end();
    await tick();
    expect(freed).toEqual(["one"]);
  });

  // Bug caught: a clip that arrives after the queue was silenced still being played, or its URL left unfreed.
  it("never plays a clip that arrives after stop, and frees it", async () => {
    const freed: string[] = [];
    const p = manualPlayer();
    const q = useClipQueue({ owner: ref("a"), player: p.player });
    let make!: (clip: StreamedClip) => void;
    q.enqueue([{ clip: new Promise<StreamedClip>((resolve) => (make = resolve)), voice: "x" }]);
    q.stop();
    make(clipOf("late", () => void freed.push("late")));
    await tick();
    expect(p.stopped).toEqual([]);
    expect(q.speaking.value).toBe(false);
    expect(freed).toEqual(["late"]);
  });

  // Bug caught (review): clips waiting behind the one playing dropped by stop (a replay, switching voices off) without
  // being freed, so each kept its MediaSource URL and bytes for the life of the page.
  it("frees the clips still waiting when it is stopped", async () => {
    const freed: string[] = [];
    const p = manualPlayer();
    const q = useClipQueue({ owner: ref("a"), player: p.player });
    q.enqueue(["one", "two", "three"].map((src) => ({ clip: Promise.resolve(clipOf(src, () => void freed.push(src))), voice: "x" })));
    await tick();
    q.stop();
    await tick();
    expect(freed).toEqual(expect.arrayContaining(["two", "three"]));
  });
});

const NO_STREAMING: ClipEnvironment = { mediaSource: null, createObjectURL: () => "blob:whole", revokeObjectURL: () => {} };

describe("readVoiceResponse", () => {
  const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  // Bug caught: a refusal read as a clip, or a 402 telling the wrong story (out of credits versus the allowance).
  it.each([
    [503, {}, "unavailable"],
    [402, { error: "insufficient_credits" }, "broke"],
    [402, { error: "quota" }, "spent"],
    [500, {}, "skip"],
  ] as const)("reads a JSON %i refusal as %s", async (status, body, kind) => {
    expect((await readVoiceResponse(json(body, status), NO_STREAMING)).kind).toBe(kind);
  });

  // Bug caught: the old { audio, mime } JSON shape still being accepted, or an error page on a 200 played as audio.
  it("skips a 200 that is not audio", async () => {
    expect((await readVoiceResponse(json({ audio: "QUJD", mime: "audio/mpeg" }, 200), NO_STREAMING)).kind).toBe("skip");
  });

  // Bug caught: an audio answer not turned into a playable clip.
  it("turns an audio/mpeg answer into a clip", async () => {
    const answer = await readVoiceResponse(new Response("ABC", { status: 200, headers: { "content-type": "audio/mpeg" } }), NO_STREAMING);
    expect(answer.kind === "clip" && answer.clip.src).toBe("blob:whole");
  });
});
