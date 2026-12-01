/**
 * Speaks a Reel's lines in the app's own voices: `npm run promo:speak -- <voice> "<line>" --budget <n> [--yes]`.
 *
 * ElevenLabs bills by the character, so nothing is made without `--yes` after the maintainer approved a proposal
 * (1 Dec 2026), a line already made is never made again, and a render that would pass the approved budget is refused.
 * `--budget` is that proposal's character cap, counted over everything the ledger holds since `--since`.
 *
 * The voices are the table's: the Reels sound like the Narrator and Ooru the players already know. The ids mirror the
 * `speech_voices` bindings in production; a voice id names a voice and is not a secret.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { DEFAULT_ELEVEN_MODEL, synthesizeSpeech } from "../../supabase/functions/_shared/speech.ts";
import { NARRATOR_CUE } from "../../supabase/functions/_shared/narratorVoice.ts";

export const PROMO_VOICES: Record<string, { id: string; cue: string | null }> = {
  narrator: { id: "uT0AExtVkYtYQMNBHqmV", cue: NARRATOR_CUE },
  ooru: { id: "kGl89T0PY344jeMOzVyf", cue: null },
  // From the table's cast: the prisoner in Turnkey's cell nine, who sounds as if he is going to cross you (chosen by ear, 1 Dec 2026).
  callum: { id: "N2lVS1w4EtoT3dr4eOWO", cue: null },
  // The Crossing's cast, chosen by ear on 1 Dec 2026: Tippin, Mayor Pim, the voice in the kettle, Crumble.
  tippin: { id: "FGY2WhTYpPnrIDTdsKH5", cue: null },
  pim: { id: "fJ6WxrQ2OJfbyLOgB9TA", cue: null },
  kettle: { id: "Iw1Hi2QNIinufz838gvL", cue: null },
  crumble: { id: "IKne3meq5aSn9XLyUdCD", cue: null },
};

export interface LedgerRow {
  at: string;
  voice: string;
  text: string;
  chars: number;
  file: string;
}

/** What the service is sent, and so what it bills: the cue counts. */
export function spoken(voice: string, line: string, cue?: string): string {
  const v = PROMO_VOICES[voice];
  if (!v) throw new Error(`No voice "${voice}"; there is ${Object.keys(PROMO_VOICES).join(", ")}.`);
  const how = cue === undefined ? v.cue : cue;
  return how === null ? line : `[${how}] ${line}`;
}

/** The file a line is kept under: the same model, voice, words and take always name the same one. */
export function clipName(model: string, voice: string, text: string, take: number): string {
  return `${voice}-${createHash("sha256").update([model, voice, text, take].join("\n")).digest("hex").slice(0, 12)}.mp3`;
}

/** Characters spent since `since`, out of the ledger. */
export function spentSince(rows: LedgerRow[], since: string): number {
  return rows.filter((r) => r.at >= since).reduce((n, r) => n + r.chars, 0);
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { budget: { type: "string" }, since: { type: "string", default: "2026-12-01" }, take: { type: "string", default: "1" }, cue: { type: "string" }, yes: { type: "boolean", default: false } },
  });
  const [voice, line] = positionals;
  const budget = Number(values.budget);
  if (!voice || !line || !(budget > 0)) throw new Error('Usage: npm run promo:speak -- <voice> "<line>" --budget <approved characters> [--take n] [--cue "..."] [--yes]');
  const text = spoken(voice, line, values.cue);
  const dir = join("promo-out", "voices");
  const ledger = join(dir, "ledger.jsonl");
  const rows = existsSync(ledger) ? readFileSync(ledger, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as LedgerRow) : [];
  const file = join(dir, clipName(DEFAULT_ELEVEN_MODEL, voice, text, Number(values.take)));
  if (existsSync(file)) return console.log(`already made: ${file}`);
  const spent = spentSince(rows, values.since);
  console.log(`${text.length} characters; ${spent} of ${budget} spent`);
  if (spent + text.length > budget) throw new Error("That passes the approved budget: make a new proposal first.");
  if (!values.yes) return console.log("Nothing was made. Add --yes once the proposal is approved.");
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set.");
  const audio = await synthesizeSpeech({ elevenKey: key, inworldKey: undefined, elevenModel: DEFAULT_ELEVEN_MODEL }, { service: "elevenlabs", id: PROMO_VOICES[voice].id }, text);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, audio);
  appendFileSync(ledger, JSON.stringify({ at: new Date().toISOString(), voice, text, chars: text.length, file } satisfies LedgerRow) + "\n");
  console.log(`made ${file}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
