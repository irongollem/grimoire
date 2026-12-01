/**
 * Films a promo episode: `npm run promo:record -- <episode id> [--shot <id>]`.
 *
 * Writes `promo-out/<id>/` with one silent clip per shot, `manifest.json` for
 * the assembler, and `script.md` for whoever records the voice-over. Needs the
 * local stack (`npm run db:start`, `npm run dev:auth`, `npm run dev:demo`); it
 * starts its own app server. See docs/promo-videos.md.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { EPISODES } from "./episodes/index.ts";
import { checkFootageShot, filmFootage } from "./footage.ts";
import { formatCanvas } from "./layouts.ts";
import { validateShotRules } from "./shotRules.ts";
import { demoCampaignId, settleAiChoice } from "./setup/demo.ts";
import { kindCountryCampaignId } from "./setup/kind-country.ts";
import { startPromoServer } from "./server.ts";
import { DEVICES } from "./devices.ts";
import { launch, launchOffstage, openOffstage, openStage, type Stage } from "./stage.ts";
import type { Account, Device, EpisodeManifest, Offstage, RecordedShot, Shot } from "./types.ts";
import type { Browser } from "playwright";

/** Words a narrator says per second at an easy pace; sizes the target length in the script. */
const WORDS_PER_SECOND = 2.5;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { shot: { type: "string" }, root: { type: "string", default: "promo-out" } },
});
const id = positionals[0];
const episode = EPISODES.find((e) => e.id === id);
if (!episode) {
  console.error(`Usage: npm run promo:record -- <episode> [--shot <id>]\nEpisodes: ${EPISODES.map((e) => e.id).join(", ")}`);
  process.exit(1);
}
// A Reel opens on its hook (docs/promo-videos.md, "The hook"); a scene opens on its story lines instead.
if ((episode.format ?? "reel") === "reel" && episode.hook === undefined) {
  console.warn(`${episode.id} has no hook: it will open on the brand card, where Instagram's first viewers decide to swipe on.`);
}
if (episode.hook !== undefined && !episode.shots.some((s) => s.id === episode.hook?.shot)) {
  console.error(`${episode.id}: the hook names shot ${episode.hook.shot}, which the episode does not have.`);
  process.exit(1);
}
for (const s of episode.shots.filter((x) => x.hookOnly)) {
  if (episode.hook?.shot !== s.id || s.narration.trim() !== "") {
    console.error(`${episode.id}: shot ${s.id} is hook-only, so the hook must name it and it has no narration.`);
    process.exit(1);
  }
}

try {
  validateShotRules(episode.shots, episode.format, episode.hook?.shot);
  for (const s of episode.shots) checkFootageShot(s);
} catch (e) {
  console.error(`${episode.id}: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}

const dir = resolve(values.root, episode.id);
mkdirSync(join(dir, "shots"), { recursive: true });
mkdirSync(join(dir, "vo"), { recursive: true });

// Re-filming one shot keeps the others from the last full run.
const manifestPath = join(dir, "manifest.json");
const previous: EpisodeManifest | null =
  values.shot && existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, "utf8")) as EpisodeManifest) : null;
if (values.shot && !episode.shots.some((s) => s.id === values.shot)) {
  console.error(`No shot "${values.shot}" in ${episode.id}: ${episode.shots.map((s) => s.id).join(", ")}`);
  process.exit(1);
}

settleAiChoice(demoCampaignId());
await episode.setup?.();
const campaignId = episode.campaign === "kind-country" ? kindCountryCampaignId() : demoCampaignId();
// PROMO_BASE_URL films an app server you run yourself; by default the take gets its own (see server.ts).
const external = process.env.PROMO_BASE_URL;
const server = external === undefined ? await startPromoServer() : null;
const base = server?.base ?? external ?? "";
const seed = episode.seed ?? 1;
const filmedAs = episode.account;

// A headed Chrome renders at one device scale per browser, so a browser is launched
// for each scale the episode uses, and a signed-in stage for each device, on first need.
const browsers = new Map<number, Browser>();
// Keyed by account and device: a shot may film the DM's laptop and the next the player's own phone.
const stages = new Map<string, Stage>();
const offstages = new Map<Account, Offstage>();
let quiet: Browser | null = null;

async function stageFor(device: Device, account: Account): Promise<Stage> {
  const key = `${account}:${device}`;
  const have = stages.get(key);
  if (have) return have;
  const scale = DEVICES[device].scale;
  let browser = browsers.get(scale);
  if (!browser) {
    browser = await launch(scale);
    browsers.set(scale, browser);
  }
  const stage = await openStage(browser, { base, account, device, campaignId, seed, scratch: join(dir, ".scratch"), offstage });
  stages.set(key, stage);
  return stage;
}

/** The other person at the table, signed in as the other account; opened by the first shot that asks. */
async function offstage(account: Account): Promise<Offstage> {
  const have = offstages.get(account);
  if (have) return have;
  quiet ??= await launchOffstage();
  const actor = await openOffstage(quiet, { base, account, campaignId, seed });
  offstages.set(account, actor);
  return actor;
}

const recorded: RecordedShot[] = [];
try {
  await episode.prepare?.({ offstage });
  for (const shot of episode.shots) {
    if (shot.footage) {
      // Real camera footage is cut from its file, not filmed: no page, no stage, no sound cues.
      const out = join(dir, "shots", `${shot.id}.mp4`);
      console.log(`cutting ${shot.id} (footage ${shot.footage.file})`);
      const { duration, size } = filmFootage(dir, shot.footage, formatCanvas(episode.format), out);
      recorded.push({ ...recordedFields(shot), file: `shots/${shot.id}.mp4`, device: "footage", size, duration, cues: [] });
      continue;
    }
    if (!shot.run) throw new Error(`Shot "${shot.id}" has no run and no footage.`);
    const run = shot.run;
    const device = shot.device ?? episode.device ?? "phone";
    const account = shot.account ?? filmedAs;
    const stage = await stageFor(device, account);
    // A shot continues from the state the previous one left, so every shot
    // before the chosen one still runs; only the filming is skipped.
    if (shot.startAt) await stage.open(shot.startAt);
    else if (stage.page.url() === "about:blank") throw new Error(`Shot "${shot.id}" is the first on the ${account}'s ${device} and needs a startAt.`);
    await shot.ready?.(stage.page);
    const out = join(dir, "shots", `${shot.id}.mp4`);
    const keep = values.shot && values.shot !== shot.id ? previous?.shots.find((s) => s.id === shot.id) : undefined;
    console.log(`${keep ? "running" : "filming"} ${shot.id} (${account}, ${device})`);
    const { duration, size, camera, cues } = await stage.film(keep ? join(dir, ".scratch", "discard.mp4") : out, run);
    recorded.push(
      keep
        ? { ...keep, ...recordedFields(shot) }
        : {
            ...recordedFields(shot),
            file: `shots/${shot.id}.mp4`,
            device,
            size,
            ...(camera.length > 0 ? { camera } : {}),
            duration,
            cues,
          },
    );
  }
} finally {
  // Teardown puts the local app back as it was (an open session left behind
  // makes the next take hit "session already open"), so nothing before it may
  // skip it: a browser that already died rejects its close. It runs after the
  // pages are shut, so none of them writes again behind the sweep.
  try {
    for (const browser of [...browsers.values(), ...(quiet ? [quiet] : [])]) await browser.close().catch(() => undefined);
    await server?.close();
  } finally {
    await episode.teardown?.();
  }
}

const manifest: EpisodeManifest = {
  id: episode.id,
  title: episode.title,
  pairedWith: episode.pairedWith ?? null,
  account: episode.account,
  ...(episode.format === undefined ? {} : { format: episode.format }),
  ...(episode.brand === false ? { brand: false as const } : {}),
  ...(episode.carryCues ? { carryCues: true as const } : {}),
  ...(episode.hook === undefined ? {} : { hook: episode.hook }),
  recordedAt: new Date().toISOString(),
  shots: recorded,
};
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
writeFileSync(join(dir, "script.md"), scriptMarkdown(manifest));
console.log(`\nWrote ${dir}\nRecord the narration into vo/<shot id>.m4a (or .wav/.mp3), then: npm run promo:assemble -- ${episode.id}`);

/** What a recorded shot says about itself, whether it was filmed or cut from footage. */
function recordedFields(shot: Shot): Pick<RecordedShot, "id" | "hookOnly" | "splitOnly" | "split" | "pops" | "caption" | "narration" | "chapter"> {
  return {
    id: shot.id,
    ...(shot.hookOnly ? { hookOnly: true as const } : {}),
    ...(shot.splitOnly ? { splitOnly: true as const } : {}),
    ...(shot.split ? { split: shot.split } : {}),
    ...(shot.pops ? { pops: shot.pops } : {}),
    caption: shot.caption,
    narration: shot.narration,
    chapter: shot.chapter,
  };
}

function scriptMarkdown(m: EpisodeManifest): string {
  const lines = [`# ${m.title}`, "", `Episode \`${m.id}\`${m.pairedWith ? `, paired with \`${m.pairedWith}\`` : ""}. One take per shot, saved as \`vo/<shot>.m4a\`.`, ""];
  for (const s of m.shots) {
    const words = s.narration.split(/\s+/).filter(Boolean).length;
    lines.push(
      `## ${s.id}`,
      ...(s.chapter === undefined ? [] : [`### Chapter: ${s.chapter}`, ""]),
      "",
      `On screen: "${s.caption}"`,
      "",
      `> ${s.narration}`,
      "",
      `About ${Math.ceil(words / WORDS_PER_SECOND)} s spoken; the clip is ${s.duration.toFixed(1)} s (the picture holds if you run longer).`,
      "",
    );
  }
  return lines.join("\n");
}
