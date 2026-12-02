// The speech services, as every function that speaks uses them (#1021): the AI table's lines (`table-voice`) and a
// note read aloud (`note-reading`). One place calls ElevenLabs and Inworld and one place reads what a character of
// speech costs, so a second speaker cannot drift from the first.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CreditCalibration } from "./agent/metering.ts";

export type SpeechService = "elevenlabs" | "inworld";

/** The speech allowance of the stack's own account is used up: nothing is wrong with the request. */
export class VoicesSpent extends Error {}

// Eleven v4 Turbo: half the cost of v4 and two to three times sooner back. The maintainer compared the two by ear on
// three voices (17 Nov 2026): "every turbo is almost identical to the non turbo, unless its for a very specific
// project i think turbo is fine". `TABLE_VOICE_MODEL` names another for such a project (`eleven_v4` for the fuller
// acting); a clip already kept was made by whichever model spoke it first.
export const DEFAULT_ELEVEN_MODEL = "eleven_v4_turbo";
export const INWORLD_MODEL = "inworld-tts-2";
export const SPEECH_TIMEOUT_MS = 30_000;

export interface SpeechEnv {
  elevenKey: string | undefined;
  inworldKey: string | undefined;
  elevenModel: string;
}

/**
 * Whether this stack speaks at all: the first service's key is set. The one reading of it, for the function that
 * speaks a line, the one that reads a note aloud, and a turn of the table deciding whether to key its lines.
 */
export const voicesOn = (env: SpeechEnv): boolean => !!env.elevenKey;

/** The `platform_api_keys` rows the speech services' keys are kept under. */
export const SPEECH_KEY_PROVIDERS = ["elevenlabs", "inworld"] as const;

/**
 * The speech services' keys are the admin's, set in Admin > Providers like every other provider's and kept
 * encrypted in `platform_api_keys`, and read per request through `loadSpeechEnv` (`speechKeys.ts`), so a key set or
 * cleared there takes effect at once; this module stays free of the vault so it can be imported anywhere. There is no separate switch: a key is how voices are turned on, as it is for the
 * judging model, and clearing it turns them off. (They were function secrets plus `TABLE_VOICE_TRIAL=on` while speech
 * was not charged for.) `TABLE_VOICE_MODEL` is still the environment's, to name another ElevenLabs model.
 */
export function speechEnvFrom(keys: { elevenlabs?: string; inworld?: string }, env: (key: string) => string | undefined): SpeechEnv {
  const named = env("TABLE_VOICE_MODEL");
  return { elevenKey: keys.elevenlabs, inworldKey: keys.inworld, elevenModel: named !== undefined && named.trim() !== "" ? named.trim() : DEFAULT_ELEVEN_MODEL };
}

export const hasSpeechService = (env: SpeechEnv, service: SpeechService): boolean => (service === "inworld" ? !!env.inworldKey : !!env.elevenKey);

/** The model a service speaks with, which is also the row its price is kept under. */
export const speechModelOf = (env: SpeechEnv, service: SpeechService): string => (service === "inworld" ? INWORLD_MODEL : env.elevenModel);

export function bytesFromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Speaks the text in the voice and answers the audio (MP3) as a stream, so a caller can pass the first bytes on while
 * the rest is still being made. The text is sent as given: how a cue is put to each service is the caller's
 * (`voicePick.ts`). Every refusal throws BEFORE the stream is returned, so nothing has been promised to anyone when it
 * does: `VoicesSpent` when the account's allowance is used up, an ordinary error when the service fails. ElevenLabs
 * streams; Inworld answers the whole clip in one call, which comes back as a stream of one chunk. The timeout covers
 * the wait for the service's answer only: a long line's audio keeps arriving after it.
 */
export async function streamSpeech(env: SpeechEnv, voice: { service: SpeechService; id: string }, text: string): Promise<ReadableStream<Uint8Array>> {
  if (voice.service === "inworld") {
    const response = await fetch("https://api.inworld.ai/tts/v1/voice", {
      method: "POST",
      headers: { Authorization: `Basic ${env.inworldKey ?? ""}`, "Content-Type": "application/json" },
      body: JSON.stringify({ modelId: INWORLD_MODEL, text, voiceId: voice.id, audioConfig: { audioEncoding: "MP3" } }),
      signal: AbortSignal.timeout(SPEECH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`inworld answered ${response.status}`);
    const body = (await response.json().catch(() => null)) as { audioContent?: unknown } | null;
    if (!body || typeof body.audioContent !== "string" || body.audioContent === "") throw new Error("inworld answered without audio");
    const bytes = bytesFromBase64(body.audioContent);
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SPEECH_TIMEOUT_MS);
  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice.id)}/stream?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": env.elevenKey ?? "", "Content-Type": "application/json" },
      body: JSON.stringify({ text, model_id: env.elevenModel }),
      signal: controller.signal,
    });
    if (!response.ok) {
      // Only the service's own status word is read, never its message.
      const detail = (await response.json().catch(() => null)) as { detail?: { status?: unknown } } | null;
      if (detail?.detail?.status === "quota_exceeded") throw new VoicesSpent("the speech allowance is used up");
      throw new Error(`speech service answered ${response.status}`);
    }
    if (response.body === null) throw new Error("speech service answered without audio");
    return watched(response.body, controller);
  } finally {
    // The answer has come (or failed): the stream that follows has its own watch (`watched`).
    clearTimeout(timer);
  }
}

/** No new bytes for this long and the service has stalled: a line of speech arrives in a steady flow. */
export const SPEECH_IDLE_MS = 10_000;
/** The longest a whole clip may take to arrive: a narrated paragraph is well under a minute of speech. */
export const SPEECH_DEADLINE_MS = 120_000;

/**
 * The service's audio, aborted when it stalls (`SPEECH_IDLE_MS` without a byte) or runs past `SPEECH_DEADLINE_MS`:
 * then the stream errors, so the listener's player ends the line, `table-voice` keeps and charges nothing, and a note
 * read whole (`synthesizeSpeech`) fails instead of hanging until the runtime kills the function. Without it a service
 * that sent its headers and then went quiet held the line open, and the table "still reading", indefinitely.
 */
function watched(body: ReadableStream<Uint8Array>, request: AbortController): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const stall = (): void => request.abort(new Error("the speech service stalled"));
  let idle = setTimeout(stall, SPEECH_IDLE_MS);
  const deadline = setTimeout(stall, SPEECH_DEADLINE_MS);
  const stopWatching = (): void => {
    clearTimeout(idle);
    clearTimeout(deadline);
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          stopWatching();
          controller.close();
          return;
        }
        clearTimeout(idle);
        idle = setTimeout(stall, SPEECH_IDLE_MS);
        controller.enqueue(value);
      } catch (error) {
        stopWatching();
        controller.error(error);
      }
    },
    cancel(reason) {
      stopWatching();
      return reader.cancel(reason);
    },
  });
}

/** The whole clip: `streamSpeech` read to its end, for the callers that need every byte before they go on (a note read aloud). */
export async function synthesizeSpeech(env: SpeechEnv, voice: { service: SpeechService; id: string }, text: string): Promise<Uint8Array> {
  const stream = await streamSpeech(env, voice, text);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The admin's numbers: what the service's model costs by the character, and what a credit is worth. Null when either is not set. */
export async function loadSpeechRate(admin: SupabaseClient, env: SpeechEnv, service: SpeechService): Promise<{ usdPerMillionChars: number; calibration: CreditCalibration } | null> {
  const [price, calibration] = await Promise.all([
    admin.from("ai_model_pricing").select("cost_per_million_characters_usd").eq("model", speechModelOf(env, service)).maybeSingle(),
    admin.rpc("agent_credit_calibration"),
  ]);
  if (price.error) throw price.error;
  if (calibration.error) throw calibration.error;
  const row = Array.isArray(calibration.data) ? calibration.data[0] : calibration.data;
  const rate = price.data?.cost_per_million_characters_usd;
  if (rate === null || rate === undefined || !row || row.usd_per_credit === null) return null;
  const usdPerMillionChars = Number(rate);
  const usdPerCredit = Number(row.usd_per_credit);
  const margin = Number(row.margin);
  if (!(usdPerMillionChars > 0) || !(usdPerCredit > 0) || !(margin > 0)) return null;
  return { usdPerMillionChars, calibration: { usdPerCredit, margin } };
}
