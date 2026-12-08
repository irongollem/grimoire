/**
 * What the promo:post command and the recorder's Socials tab share: whether a
 * Reel is ready to post, its caption and schedule on disk, and the post itself.
 *
 * A Reel is ready when every narrated shot has a voice take (else the .mp4 is a
 * silent draft; a painted scene has no narration, its sound is its ambience), the build is newer than every take, the assembler left its cover time
 * (cover.json) and the caption (captions/<id>.txt) is one Instagram would take.
 * A posted Reel leaves promo-out/<id>/posted.json; it is never posted twice
 * unless asked to be.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hostJpeg } from "./cdn";
import { captionProblems, findAccount, postComment, postsLeft, publish, recentMedia, uploadReel, type RecentMedia } from "./instagram";
import { parseSchedule, type ScheduleEntry } from "./schedule";
import type { EpisodeManifest } from "./types";

const HERE = dirname(fileURLToPath(import.meta.url));
export const CAPTIONS_DIR = join(HERE, "captions");
/**
 * A post's first comment, one file per post like its caption, and approved the same way: a question with easy
 * answers, so a viewer who reaches the comments has something to reply to (the maintainer, 9 Dec 2026: no comments,
 * ever). Neither Instagram nor YouTube lets the API pin it; that is a tap in each app.
 */
export const COMMENTS_DIR = join(HERE, "comments");
export const SCHEDULE_FILE = join(HERE, "schedule.json");
const VOICE_EXTS = [".wav", ".m4a", ".mp3", ".aif", ".aiff"];

export interface PostedRecord {
  id: string;
  account: string;
  mediaId: string;
  permalink: string;
  postedAt: string;
  /** The first comment's id, once it is on the post, so it is never left twice. */
  commentId?: string;
}

export interface ReelCheck {
  id: string;
  /** Every reason it cannot be posted as it stands; empty means ready. */
  problems: string[];
  caption: string | null;
  /** Seconds into the video of the cover frame. */
  coverAt: number | null;
  /**
   * The episode's title cover (covers.ts), when it has one: posted as the Reel's
   * cover instead of the frame, so the profile grid says what the Reel is about.
   */
  titleCover: string | null;
  video: string;
  posted: PostedRecord | null;
}

const captionFile = (id: string) => join(CAPTIONS_DIR, `${id}.txt`);
/** A Reel's designed cover beside its video (covers.ts). */
export const TITLE_COVER = "title-cover.jpg";

export function readCaption(id: string): string | null {
  return existsSync(captionFile(id)) ? readFileSync(captionFile(id), "utf8").trimEnd() : null;
}

export function readFirstComment(id: string, dir = COMMENTS_DIR): string | null {
  const file = join(dir, `${id}.txt`);
  if (!existsSync(file)) return null;
  const text = readFileSync(file, "utf8").trim();
  return text === "" ? null : text;
}

/**
 * Leaves the post's first comment, once. It never throws: a post that went up stays up whatever the comment does, and a
 * token without the comment permission costs only the comment.
 */
export async function leaveFirstComment(
  token: string,
  root: string,
  record: PostedRecord,
  log: (line: string) => void,
  comment: string | null = readFirstComment(record.id),
): Promise<PostedRecord> {
  if (!comment || record.commentId) return record;
  try {
    const commentId = await postComment(token, record.mediaId, comment);
    const next = { ...record, commentId };
    writeFileSync(join(root, record.id, "posted.json"), JSON.stringify(next, null, 2) + "\n");
    log(`comment   left (pin it in the app): ${comment}`);
    return next;
  } catch (e) {
    log(`comment   not left: ${e instanceof Error ? e.message : String(e)}`);
    return record;
  }
}

export function writeCaption(id: string, text: string): void {
  writeFileSync(captionFile(id), text.trimEnd() + "\n");
}

export function readPosted(root: string, id: string): PostedRecord | null {
  const f = join(root, id, "posted.json");
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as PostedRecord) : null;
}

export function readSchedule(file = SCHEDULE_FILE): ScheduleEntry[] {
  return existsSync(file) ? parseSchedule(JSON.parse(readFileSync(file, "utf8"))) : [];
}

/** Puts a Reel on the schedule at `at`, moves it, or (`at: null`) takes it off. Kept in time order. */
export function setScheduled(id: string, at: string | null, file = SCHEDULE_FILE): ScheduleEntry[] {
  const rest = readSchedule(file).filter((e) => e.id !== id);
  const next = parseSchedule(at === null ? rest : [...rest, { id, at }]);
  return writeSchedule(next, file);
}

/** Writes the schedule in time order, one Reel per line so a diff reads as what moved. */
export function writeSchedule(entries: ScheduleEntry[], file = SCHEDULE_FILE): ScheduleEntry[] {
  const sorted = [...entries].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  writeFileSync(file, "[\n" + sorted.map((e) => `  ${JSON.stringify(e)}`).join(",\n") + "\n]\n");
  return sorted;
}

export function checkReel(root: string, id: string, captionText: string | null = readCaption(id)): ReelCheck {
  const dir = join(root, id);
  const video = join(dir, `${id}.mp4`);
  const problems: string[] = [];
  const titleCover = existsSync(join(dir, TITLE_COVER)) ? join(dir, TITLE_COVER) : null;
  const result = (coverAt: number | null): ReelCheck => ({ id, problems, caption: captionText, coverAt, titleCover, video, posted: readPosted(root, id) });

  const manifestFile = join(dir, "manifest.json");
  if (!existsSync(manifestFile)) {
    problems.push("not recorded yet (no manifest.json)");
    return result(null);
  }
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as EpisodeManifest;
  if ((manifest.format ?? "reel") !== "reel") problems.push(`a ${manifest.format} video; only Reels go to Instagram`);

  const voDir = join(dir, "vo");
  const takes = existsSync(voDir) ? readdirSync(voDir).filter((f) => VOICE_EXTS.some((e) => f.endsWith(e))) : [];
  const unvoiced = manifest.shots
    .filter((s) => s.narration.trim() !== "" && !takes.some((t) => t.replace(/\.[^.]+$/, "") === s.id))
    .map((s) => s.id);
  if (unvoiced.length > 0) problems.push(`no voice take for ${unvoiced.join(", ")}: the build is a silent draft`);

  if (!existsSync(video)) problems.push("not assembled yet");
  else {
    const builtAt = statSync(video).mtimeMs;
    const stale = takes.filter((t) => statSync(join(voDir, t)).mtimeMs > builtAt);
    if (stale.length > 0) problems.push(`takes newer than the build (${stale.join(", ")}): assemble it again`);
  }

  const coverFile = join(dir, "cover.json");
  const coverAt = existsSync(coverFile) ? (JSON.parse(readFileSync(coverFile, "utf8")) as { at: number }).at : null;
  if (coverAt === null && existsSync(video)) problems.push("no cover time (cover.json): assemble it again");

  if (captionText === null) problems.push(`no caption yet (${captionFile(id)})`);
  else problems.push(...captionProblems(captionText).map((p) => `caption: ${p}`));
  return result(coverAt);
}

/** How far back an unrecorded live post can still be this one's lost answer. A missed post is retried within hours or the next day. */
const LOST_ANSWER_DAYS = 3;

/**
 * The live post that is already `caption`, though no posted.json says so: Instagram published it and the answer was
 * lost (the Mac slept between the two, 29 Nov 2026), so the job believed it failed and `ferry` went out twice. The
 * caption alone is not enough, since two cuts of one scene may share it (cup-town and cup-town-told), so a post any
 * Reel has recorded as its own never matches.
 */
export function lostPost(live: RecentMedia[], caption: string, recorded: ReadonlySet<string>, now: Date): RecentMedia | null {
  const since = now.getTime() - LOST_ANSWER_DAYS * 86_400_000;
  return live.find((m) => m.caption?.trim() === caption.trim() && !recorded.has(m.permalink) && Date.parse(m.timestamp) >= since) ?? null;
}

/** Records a post whose answer was lost and returns it, or null when it really has not been posted. */
export async function recoverLostPost(
  token: string,
  root: string,
  id: string,
  caption: string,
  account: { id: string; username: string },
  log: (line: string) => void,
): Promise<PostedRecord | null> {
  const recorded = new Set(readdirSync(root).flatMap((d) => readPosted(root, d)?.permalink ?? []));
  const found = lostPost(await recentMedia(token, account.id), caption, recorded, new Date());
  if (!found) return null;
  const record: PostedRecord = { id, account: account.username, mediaId: found.id, permalink: found.permalink, postedAt: new Date(found.timestamp).toISOString() };
  writeFileSync(join(root, id, "posted.json"), JSON.stringify(record, null, 2) + "\n");
  log(`already live, recorded instead of posting again: ${found.permalink}`);
  return record;
}

/** Posts a ready Reel at once. Refuses before touching the network if it is not ready, or already posted without `again`. */
export async function postReel(
  token: string,
  root: string,
  id: string,
  log: (line: string) => void,
  opts: { again?: boolean } = {},
): Promise<PostedRecord> {
  const check = checkReel(root, id);
  if (check.posted && !opts.again) throw new Error(`${id} was already posted on ${check.posted.postedAt}: ${check.posted.permalink}`);
  if (check.problems.length > 0) throw new Error(`${id} is not ready to post:\n  ${check.problems.join("\n  ")}`);
  const caption = check.caption as string;
  const coverAt = check.coverAt as number;

  const account = await findAccount(token);
  if (!opts.again) {
    const lost = await recoverLostPost(token, root, id, caption, account, log);
    if (lost) return lost;
  }
  const quota = await postsLeft(token, account.id);
  if (quota.used >= quota.total) throw new Error(`No posts left: ${quota.used} of ${quota.total} used in the last 24 hours.`);
  const bytes = readFileSync(check.video);
  const cover = check.titleCover ? { url: await hostJpeg(id, check.titleCover, TITLE_COVER) } : { atMs: coverAt * 1000 };
  if ("url" in cover) log(`cover ${cover.url}`);
  const containerId = await uploadReel(token, account.id, { video: bytes, caption, cover }, log);
  const { mediaId, permalink } = await publish(token, account.id, containerId);
  const record: PostedRecord = { id, account: account.username, mediaId, permalink, postedAt: new Date().toISOString() };
  writeFileSync(join(root, id, "posted.json"), JSON.stringify(record, null, 2) + "\n");
  log(`posted ${permalink}`);
  return record;
}
