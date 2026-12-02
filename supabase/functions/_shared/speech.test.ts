import { afterEach, describe, expect, it, vi } from "vitest";
import { hasSpeechService, SPEECH_IDLE_MS, speechEnvFrom, streamSpeech, synthesizeSpeech, VoicesSpent, voicesOn } from "./speech.ts";

const noEnv = () => undefined;

describe("speechEnvFrom (#1021): the admin's keys turn voices on", () => {
  it("an Inworld key alone does not turn voices on, but Inworld can speak", () => {
    const env = speechEnvFrom({ inworld: "iw" }, noEnv);
    expect(voicesOn(env)).toBe(false);
    expect(hasSpeechService(env, "inworld")).toBe(true);
    expect(hasSpeechService(env, "elevenlabs")).toBe(false);
  });

  it("an ElevenLabs key turns voices on without Inworld", () => {
    const env = speechEnvFrom({ elevenlabs: "el" }, noEnv);
    expect(voicesOn(env)).toBe(true);
    expect(hasSpeechService(env, "inworld")).toBe(false);
  });
});

describe("streamSpeech (#1021): refusals throw before any byte is promised", () => {
  afterEach(() => vi.unstubAllGlobals());
  const env = speechEnvFrom({ elevenlabs: "el", inworld: "iw" }, noEnv);
  const voice = { service: "elevenlabs" as const, id: "v1" };
  const streamOf = (...pieces: string[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const p of pieces) controller.enqueue(new TextEncoder().encode(p));
        controller.close();
      },
    });

  // Bug caught: calling the non-streaming endpoint, so the first byte still waits for the whole clip.
  it("asks ElevenLabs' stream endpoint and hands back its body unread", async () => {
    const fetchMock = vi.fn(async () => new Response(streamOf("A", "B"), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const stream = await streamSpeech(env, voice, "hello");
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe("https://api.elevenlabs.io/v1/text-to-speech/v1/stream?output_format=mp3_44100_128");
    expect(await new Response(stream).text()).toBe("AB");
  });

  // Bug caught: a spent allowance handed on as an audio stream, which the table then shows as a broken line.
  it("throws VoicesSpent for quota_exceeded and a plain error for any other failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: { status: "quota_exceeded" } }), { status: 401 })));
    await expect(streamSpeech(env, voice, "hi")).rejects.toBeInstanceOf(VoicesSpent);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    await expect(streamSpeech(env, voice, "hi")).rejects.not.toBeInstanceOf(VoicesSpent);
  });

  // Bug caught: Inworld's whole-clip answer dropped or not decoded when it is passed on as a stream.
  it("hands Inworld's whole clip back as one chunk of its decoded bytes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ audioContent: btoa("WHOLE") }), { status: 200 })));
    const stream = await streamSpeech(env, { service: "inworld", id: "i1" }, "hi");
    expect(await new Response(stream).text()).toBe("WHOLE");
  });

  // Bug caught (review): the request's timer cleared once the headers came, so a service that sent a few bytes and went
  // quiet held the line, and the table "still reading", until the runtime killed the function; and a note read whole hung.
  it("errors the stream when the service stalls after its first bytes", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("A"));
            // A real fetch errors its body when its signal aborts; then nothing more ever comes.
            init.signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
          },
        });
        return new Response(body, { status: 200 });
      }));
      const reader = (await streamSpeech(env, voice, "hi")).getReader();
      expect(new TextDecoder().decode((await reader.read()).value)).toBe("A");
      const next = reader.read();
      next.catch(() => {});
      await vi.advanceTimersByTimeAsync(SPEECH_IDLE_MS + 1);
      await expect(next).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  // Bug caught: the note reader (a caller that needs every byte) losing the tail when it moved onto the stream.
  it("synthesizeSpeech reads the stream to its end", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(streamOf("one", "two", "three"), { status: 200 })));
    expect(new TextDecoder().decode(await synthesizeSpeech(env, voice, "hi"))).toBe("onetwothree");
  });
});
