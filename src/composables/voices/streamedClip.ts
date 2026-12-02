// A voice clip that plays while it is still arriving. `table-voice` answers a voiced line with `audio/mpeg` bytes
// streamed as the speech service makes them (the maintainer asked for this when voices were built); this turns that
// body into something an <audio> element can play now, and keeps the whole clip for hearing it again.
//
// A MediaSource-backed URL can be attached to one element once, so a replay needs its own: the whole clip as a Blob,
// ready when the stream has ended. Without MediaSource (older browsers, a test DOM) the body is read whole and the Blob
// plays directly; the wait is the old one, but there is still no base64.

export interface StreamedClip {
  /** Plays this clip now: a MediaSource URL while it streams, or the Blob's URL where there is no MediaSource. Once only. */
  src: string;
  /** A URL that plays the whole clip as often as wanted, once it has all arrived; null when the stream broke. */
  again: Promise<string | null>;
  /** Frees `src` once its play is over. A reusable URL is never freed: it lives as long as the cache holding it. */
  release(): void;
}

interface SourceBufferLike {
  updating: boolean;
  appendBuffer(data: ArrayBuffer): void;
  addEventListener(type: "updateend", listener: () => void): void;
}

interface MediaSourceLike {
  readyState: string;
  addSourceBuffer(type: string): SourceBufferLike;
  endOfStream(error?: "network" | "decode"): void;
  addEventListener(type: "sourceopen", listener: () => void, options?: { once: boolean }): void;
}

export interface MediaSourceCtor {
  new (): MediaSourceLike;
  isTypeSupported(type: string): boolean;
}

export interface ClipEnvironment {
  mediaSource: MediaSourceCtor | null;
  createObjectURL(object: Blob | MediaSourceLike): string;
  revokeObjectURL(url: string): void;
}

const MIME = "audio/mpeg";

/** The browser's own: Safari's ManagedMediaSource (iOS 17.1+) where the plain one is missing, else none. */
export function browserClipEnvironment(): ClipEnvironment {
  const w = typeof window === "undefined" ? null : (window as unknown as { ManagedMediaSource?: MediaSourceCtor; MediaSource?: MediaSourceCtor });
  const found = w === null ? null : (w.ManagedMediaSource ?? w.MediaSource ?? null);
  return {
    mediaSource: found !== null && found.isTypeSupported(MIME) ? found : null,
    createObjectURL: (object) => URL.createObjectURL(object as Blob),
    revokeObjectURL: (url) => URL.revokeObjectURL(url),
  };
}

/** The clip in an `audio/*` answer, playable at once; null when there is nothing to play. */
export async function clipFromResponse(response: Response, env: ClipEnvironment = browserClipEnvironment()): Promise<StreamedClip | null> {
  const body = response.body;
  if (env.mediaSource === null || body === null) return wholeClip(response, env);

  const source = new env.mediaSource();
  const src = env.createObjectURL(source);
  const chunks: Uint8Array[] = [];
  // Chunks read but not yet appended: a SourceBuffer takes one append at a time.
  const waiting: Uint8Array[] = [];
  let buffer: SourceBufferLike | null = null;
  let finished = false;
  let appending = true;

  function feed(): void {
    if (buffer === null || buffer.updating || !appending) return;
    const next = waiting.shift();
    try {
      if (next !== undefined) buffer.appendBuffer(next.buffer.slice(next.byteOffset, next.byteOffset + next.byteLength) as ArrayBuffer);
      else if (finished && source.readyState === "open") source.endOfStream();
    } catch {
      // Detached (its play was cut short) or refused: playing stops, but the clip is still collected for a replay.
      appending = false;
    }
  }

  source.addEventListener(
    "sourceopen",
    () => {
      try {
        buffer = source.addSourceBuffer(MIME);
        buffer.addEventListener("updateend", feed);
      } catch {
        appending = false;
        return;
      }
      feed();
    },
    { once: true },
  );

  const again = (async (): Promise<string | null> => {
    const reader = body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        waiting.push(value);
        feed();
      }
    } catch {
      appending = false;
      try {
        if (source.readyState === "open") source.endOfStream("network");
      } catch {
        // Already closed: nothing to tell it.
      }
      return null;
    }
    finished = true;
    feed();
    // `chunks` is every byte, and a clip with none has nothing to play.
    if (chunks.length === 0) return null;
    return env.createObjectURL(new Blob(chunks as BlobPart[], { type: MIME }));
  })();

  return { src, again, release: () => env.revokeObjectURL(src) };
}

/** No streaming here: the whole body, then one Blob that plays now and again. */
async function wholeClip(response: Response, env: ClipEnvironment): Promise<StreamedClip | null> {
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch {
    return null;
  }
  if (blob.size === 0) return null;
  const url = env.createObjectURL(blob.type === MIME ? blob : new Blob([blob], { type: MIME }));
  return { src: url, again: Promise.resolve(url), release: () => {} };
}

/**
 * A clip kept for hearing again. The first `take` plays the one-shot `src` (so the line starts while it streams); every
 * later one waits for the whole clip and plays that URL. `onLost` runs when the clip cannot be had (never made, or its
 * stream broke), so the cache holding this can forget the line and ask again next time.
 */
export interface ReusableClip {
  take(): Promise<StreamedClip | null>;
}

export function reusableClip(first: Promise<StreamedClip | null>, onLost: () => void): ReusableClip {
  let taken = false;
  void first.then((clip) => {
    if (clip === null) onLost();
    else void clip.again.then((url) => url === null && onLost());
  });
  return {
    take: async () => {
      // Claimed before the wait, so two takes in the same breath do not both play the one-shot.
      const firstTake = !taken;
      taken = true;
      const clip = await first;
      if (clip === null || firstTake) return clip;
      const url = await clip.again;
      return url === null ? null : { src: url, again: Promise.resolve(url), release: () => {} };
    },
  };
}
