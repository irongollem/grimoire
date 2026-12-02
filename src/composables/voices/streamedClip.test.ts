import { describe, expect, it } from "vitest";
import { clipFromResponse, reusableClip, type ClipEnvironment, type MediaSourceCtor, type StreamedClip } from "./streamedClip";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const text = (data: ArrayBuffer): string => new TextDecoder().decode(data);

class FakeSourceBuffer {
  updating = false;
  appended: string[] = [];
  throwOnAppend = false;
  private listeners: Array<() => void> = [];
  addEventListener(_type: "updateend", listener: () => void): void {
    this.listeners.push(listener);
  }
  appendBuffer(data: ArrayBuffer): void {
    // The real thing refuses an append while the last one is still being taken in.
    if (this.updating) throw new Error("InvalidStateError");
    if (this.throwOnAppend) throw new Error("detached");
    this.updating = true;
    this.appended.push(text(data));
  }
  /** The browser finishing taking in the last append. */
  finish(): void {
    this.updating = false;
    for (const l of this.listeners) l();
  }
}

class FakeMediaSource {
  static supported = true;
  static last: FakeMediaSource;
  static isTypeSupported(): boolean {
    return FakeMediaSource.supported;
  }
  readyState = "closed";
  buffer = new FakeSourceBuffer();
  ended: Array<string | undefined> = [];
  private opener: (() => void) | null = null;
  constructor() {
    FakeMediaSource.last = this;
  }
  addEventListener(_type: "sourceopen", listener: () => void): void {
    this.opener = listener;
  }
  addSourceBuffer(): FakeSourceBuffer {
    return this.buffer;
  }
  endOfStream(error?: "network" | "decode"): void {
    this.ended.push(error);
    this.readyState = "ended";
  }
  /** The element attaching the URL. */
  open(): void {
    this.readyState = "open";
    this.opener?.();
  }
}

function environment(mediaSource: MediaSourceCtor | null) {
  const revoked: string[] = [];
  const blobs = new Map<string, Blob>();
  const env: ClipEnvironment = {
    mediaSource,
    createObjectURL: (object) => {
      const url = object instanceof Blob ? `blob:whole/${blobs.size}` : "blob:stream";
      if (object instanceof Blob) blobs.set(url, object);
      return url;
    },
    revokeObjectURL: (url) => void revoked.push(url),
  };
  return { env, revoked, blobs };
}

const STREAMING = FakeMediaSource as unknown as MediaSourceCtor;

/** A response whose body the test feeds by hand. */
function liveResponse() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => (controller = c) });
  const enc = new TextEncoder();
  return {
    response: new Response(body, { headers: { "content-type": "audio/mpeg" } }),
    send: (chunk: string) => controller.enqueue(enc.encode(chunk)),
    end: () => controller.close(),
    break: () => controller.error(new Error("network")),
  };
}

/** The clip once its first bytes are here: `clipFromResponse` promises nothing before them. */
async function started(env: ClipEnvironment, first: string) {
  const live = liveResponse();
  const pending = clipFromResponse(live.response, env);
  live.send(first);
  const clip = await pending;
  return { live, clip, source: FakeMediaSource.last };
}

describe("clipFromResponse: streaming", () => {
  // Bug caught: the page waiting for the whole body before playing, which is the delay streaming exists to remove.
  it("hands the player its URL at the first bytes, while the body is still open, and appends them", async () => {
    const { env } = environment(STREAMING);
    const { clip, source } = await started(env, "AAA");
    expect(clip?.src).toBe("blob:stream");
    source.open();
    expect(source.buffer.appended).toEqual(["AAA"]);
  });

  // Bug caught (review): an empty answer queued and played as silence, a pause and an element for nothing.
  it("has no clip for a stream that ends, or breaks, before a byte", async () => {
    const { env } = environment(STREAMING);
    const empty = liveResponse();
    const pending = clipFromResponse(empty.response, env);
    empty.end();
    expect(await pending).toBeNull();
    const broken = liveResponse();
    const failing = clipFromResponse(broken.response, env);
    broken.break();
    expect(await failing).toBeNull();
  });

  // Bug caught: appending while the SourceBuffer is still updating (InvalidStateError), dropping every chunk after the first.
  it("holds a chunk back until the buffer has taken the last one, then appends it", async () => {
    const { env } = environment(STREAMING);
    const { live, source } = await started(env, "AAA");
    source.open();
    live.send("BBB");
    await tick();
    expect(source.buffer.appended).toEqual(["AAA"]);
    source.buffer.finish();
    expect(source.buffer.appended).toEqual(["AAA", "BBB"]);
  });

  // Bug caught: the stream never being closed, so the element waits for more audio after the last word and never ends.
  it("ends the stream once the last chunk is in, not before", async () => {
    const { env } = environment(STREAMING);
    const { live, source } = await started(env, "AAA");
    source.open();
    live.end();
    await tick();
    expect(source.ended).toEqual([]);
    source.buffer.finish();
    expect(source.ended).toEqual([undefined]);
  });

  // Bug caught: a body that finished before the element attached the URL (a kept clip arrives in one go) never being fed in.
  it("feeds a clip that was fully read before the source opened", async () => {
    const { env } = environment(STREAMING);
    const { live, clip, source } = await started(env, "AAA");
    live.end();
    await clip?.again;
    source.open();
    source.buffer.finish();
    expect(source.buffer.appended).toEqual(["AAA"]);
    expect(source.ended).toEqual([undefined]);
  });

  // Bug caught: a replay being given the one-shot MediaSource URL (attachable once, so the second play is silent) or a
  // truncated copy.
  it("makes a replay URL of the whole clip once it has all arrived, different from the one-shot", async () => {
    const { env, blobs } = environment(STREAMING);
    const { live, clip } = await started(env, "AAA");
    live.send("BBB");
    live.end();
    const again = await clip?.again;
    expect(again).not.toBe(clip?.src);
    expect(await blobs.get(again!)?.text()).toBe("AAABBB");
  });

  // Bug caught: a stream that broke half way being cached as a good clip, so every replay played half a sentence.
  it("gives no replay URL when the stream breaks, and ends the playing stream as a network failure", async () => {
    const { env } = environment(STREAMING);
    const { live, clip, source } = await started(env, "AAA");
    source.open();
    await tick();
    live.break();
    expect(await clip?.again).toBeNull();
    expect(source.ended).toEqual(["network"]);
  });

  // Bug caught (review): a refused append (a full buffer on iOS, bytes it cannot decode) leaving the source open, so the
  // element waits for data forever, fires neither ended nor error, and the table stays "still reading"; or the clip lost.
  it("ends the playing stream as an error when an append is refused, and still collects the whole clip", async () => {
    const { env, blobs } = environment(STREAMING);
    const { live, clip, source } = await started(env, "AAA");
    source.buffer.throwOnAppend = true;
    source.open();
    expect(source.ended).toEqual(["decode"]);
    live.send("BBB");
    live.end();
    expect(await blobs.get((await clip?.again) as string)?.text()).toBe("AAABBB");
  });

  // Bug caught: the one-shot URL never revoked (a leak per line), or the replay URL revoked while a cache still holds it.
  it("release revokes the one-shot URL and leaves the replay URL alone", async () => {
    const { env, revoked } = environment(STREAMING);
    const { live, clip } = await started(env, "AAA");
    live.end();
    await clip?.again;
    clip?.release();
    expect(revoked).toEqual(["blob:stream"]);
  });
});

describe("clipFromResponse: no MediaSource", () => {
  // Bug caught: the fallback re-encoding to base64 or playing nothing; the whole clip must play from one Blob URL that also serves replays.
  it("reads the whole body into one Blob URL that plays now and again", async () => {
    const { env, blobs } = environment(null);
    const clip = await clipFromResponse(new Response("AAABBB", { headers: { "content-type": "audio/mpeg" } }), env);
    expect(await clip?.again).toBe(clip?.src);
    expect(await blobs.get(clip!.src)?.text()).toBe("AAABBB");
  });

  // Bug caught: an empty body played as a clip (a silent line that holds the queue until the element errors).
  it("has no clip for an empty body", async () => {
    const { env } = environment(null);
    expect(await clipFromResponse(new Response("", { headers: { "content-type": "audio/mpeg" } }), env)).toBeNull();
  });
});

describe("reusableClip", () => {
  const made = (again: Promise<string | null>): StreamedClip => ({ src: "oneshot", again, release: () => {} });

  // Bug caught: a cache replaying the one-shot URL (silent the second time) or making the first play wait for the whole clip.
  it("plays the one-shot first and the whole clip after", async () => {
    const entry = reusableClip(Promise.resolve(made(Promise.resolve("whole"))), () => {});
    expect((await entry.take())?.src).toBe("oneshot");
    expect((await entry.take())?.src).toBe("whole");
  });

  // Bug caught: a replay asked for while the first play is still streaming playing the half-arrived one-shot again.
  it("makes a replay wait for the whole clip while the first play is still streaming", async () => {
    let whole!: (url: string) => void;
    const entry = reusableClip(Promise.resolve(made(new Promise<string | null>((resolve) => (whole = resolve)))), () => {});
    await entry.take();
    let got: string | undefined;
    void entry.take().then((c) => (got = c?.src));
    await tick();
    expect(got).toBeUndefined();
    whole("whole");
    await tick();
    expect(got).toBe("whole");
  });

  // Bug caught: two lines asked for in the same breath both playing the one-shot URL, which can attach once.
  it("gives the one-shot to one of two simultaneous takes", async () => {
    const entry = reusableClip(Promise.resolve(made(Promise.resolve("whole"))), () => {});
    const [a, b] = await Promise.all([entry.take(), entry.take()]);
    expect([a?.src, b?.src]).toEqual(["oneshot", "whole"]);
  });

  // Bug caught: a broken stream staying cached, so the line is never asked for again and every replay is skipped.
  it("tells its cache to forget the line when the stream breaks, and skips the replay", async () => {
    let lost = 0;
    const entry = reusableClip(Promise.resolve(made(Promise.resolve(null))), () => void (lost += 1));
    await entry.take();
    await tick();
    expect(lost).toBe(1);
    expect(await entry.take()).toBeNull();
  });

  // Bug caught: a line that could not be voiced staying cached as if it had a clip.
  it("tells its cache to forget the line when there was no clip at all", async () => {
    let lost = 0;
    reusableClip(Promise.resolve(null), () => void (lost += 1));
    await tick();
    expect(lost).toBe(1);
  });
});
