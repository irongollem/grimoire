/**
 * The shape of a promo episode and of what the recorder hands the assembler.
 *
 * An episode is one short vertical video about one feature, shot on a phone
 * screen against the local stack. `npm run promo:record -- <id>` plays its
 * shots in a real browser and writes `promo-out/<id>/`; the maintainer reads
 * `script.md` aloud into `vo/<shot id>.<ext>`; `npm run promo:assemble -- <id>`
 * cuts it together with the brand open and close. See docs/promo-videos.md.
 */
import type { Page } from "playwright";

/** Which local fixture account a shot is filmed as. */
export type Account = "dm" | "player";

/** A sound to mix in at a moment the recorder logged (the app plays it, but a screencast has no audio). */
export interface SoundCue {
  /** Seconds from the start of the shot's clip. */
  t: number;
  /** An http(s) URL or an absolute file path the assembler can read with ffmpeg. */
  src: string;
  /** Linear gain, 1 = as recorded. */
  gain?: number;
}

/** What a finished video is cut for: a vertical Instagram Reel, or a landscape YouTube feature video. */
export type Format = "reel" | "youtube";

/** The screen a shot is filmed on. A phone is 390x693 CSS px at 3x, a tablet 820x1180 at 2x, a desktop 1440x900 at 2x. */
export type Device = "phone" | "tablet" | "desktop";

/**
 * What a recorded shot shows: a screen filmed on a device, a painted `scene`
 * drawn full-frame by scripts/promo/scenes, or `footage`, a real camera clip
 * (`Shot.footage`). The last two have no screen around them.
 */
export type Surface = Device | "scene" | "footage";

/** A part of the screen in device pixels, relative to the screen's top-left corner. */
export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the camera looks from `t` seconds into a shot's clip; `rect: null` is the whole screen. */
export interface CameraKeyframe {
  t: number;
  rect: ScreenRect | null;
  /** With `rect: null`: the true whole screen (paper above and below on a laptop) instead of the resting view. */
  overview?: boolean;
  /** With `rect: null`: where the resting view starts, in device pixels from the screen's left edge, for a page with no sidebar (the player portal in preview). Defaults to the device's sidebar. */
  homeInset?: number;
  /** Breathing room around the rect in device pixels. */
  padding?: number;
}

/**
 * A second person acting while a shot is filmed, on a desktop viewport that is
 * never filmed (no screencast, no camera, no sound cues). It is signed in as
 * the other fixture account, in the same demo campaign with that account's
 * lens, and lives in its own browser context. Opened the first time a shot asks
 * for it and kept for the rest of the episode, so its realtime connection
 * stays up between shots.
 */
export interface Offstage {
  page: Page;
  /** Navigates the offstage page within the app and waits for it to settle. */
  open(path: string): Promise<void>;
  /** The app's base URL, for `page.goto` with a full address. */
  base: string;
}

/** What a shot's `run` gets to work with. */
export interface ShotContext {
  page: Page;
  /** Taps an element with a visible touch mark, then waits `holdMs` (default 600). */
  tap(target: ReturnType<Page["locator"]>, holdMs?: number): Promise<void>;
  /** Types into a field one character at a time, as a person would. */
  type(target: ReturnType<Page["locator"]>, text: string): Promise<void>;
  /** Scrolls the page by `dy` CSS pixels over `ms`, smoothly. */
  scroll(dy: number, ms?: number): Promise<void>;
  /** Scrolls smoothly until `target`'s top sits `offset` CSS pixels below the top of the screen (default 90). */
  scrollTo(target: ReturnType<Page["locator"]>, ms?: number, offset?: number): Promise<void>;
  /** Waits, so the viewer can read what is on screen. */
  hold(ms: number): Promise<void>;
  /** Logs a sound to mix in now. */
  cue(src: string, gain?: number): void;
  /** Navigates within the app and waits for it to settle (not filmed until it has). */
  open(path: string): Promise<void>;
  /**
   * Points the camera at part of the screen, from now on: the Reel glides to
   * frame `target` (padding in CSS pixels, default 8% of the target), and
   * `null` glides back to the whole screen. Frames the target where it is now,
   * so scroll first. A shot that never calls it shows the whole screen.
   */
  focus(target: ReturnType<Page["locator"]> | null, opts?: { padding?: number; leftInset?: number }): Promise<void>;
  /**
   * The true whole screen, for a deliberate beat of "here is all of it". On a
   * laptop that adds the sidebar and a band of paper above and below to the
   * resting view, which is already the whole page: use it once an episode at
   * most. `focus(null)` is the resting view.
   */
  overview(): Promise<void>;
  /** Waits until the page has real content (no grey loading placeholders): call it after a tap that navigates, before the camera moves or the moment the narration is about starts. */
  settled(): Promise<void>;
  /** The other person at the table, acting live: see `Offstage`. */
  offstage(account: Account): Promise<Offstage>;
}

export interface Shot {
  /** Stable, file-safe id: the voice-over for it is `vo/<id>.*`. */
  id: string;
  /** The on-screen caption, short: most Reels play muted. Up to about eight words. */
  caption: string;
  /** What the narrator says over this shot. */
  narration: string;
  /** The app path to be on, settled, before filming starts. Omit to continue from the previous shot. */
  startAt?: string;
  /** Overrides the episode's device for this shot (a Reel may cut from a laptop to a phone). A shot on another device than the one before needs a `startAt`. */
  device?: Device;
  /**
   * Overrides the episode's account for this shot: a YouTube video that shows both sides of the table films the
   * DM's laptop and the player's own phone, signed in as each, rather than the DM previewing the player. Each
   * account and device pair is its own signed-in page, so the first shot on a new pair needs a `startAt`.
   */
  account?: Account;
  /** YouTube: this shot starts a chapter with this title (the first chapter is forced to 0:00). */
  chapter?: string;
  /**
   * Runs after `startAt` has opened the page and before filming starts: a wait the viewer should not sit through
   * (a big book laying itself out on first open) or a step the shot assumes is done. Never filmed.
   */
  ready?(page: Page): Promise<void>;
  /**
   * Filmed only for the episode's hook and left out of the body: the finished result, shown clean before anything
   * is explained. Filmed where it falls in the take (usually last, once the result exists), played first. It has
   * no narration, and the hook must name it.
   */
  hookOnly?: true;
  /**
   * A real camera clip used as this shot, read from `promo-out/<episode>/real/<file>`. The recorder films nothing for
   * it: it cuts `from`..`to` (seconds into the source, default the whole clip) at `speed` (default 1) into a full-frame
   * clip, without the camera's sound (a child may be in it) or any metadata (location included). A shot with
   * `footage` has no `run`, `startAt`, `device` or `account`.
   */
  footage?: { file: string; from?: number; to?: number; speed?: number };
  /**
   * Plays this shot's clip stacked over `with`'s, at the same time (the DM ticks, the player's phone updates), this
   * shot on top. Narration and caption come from this shot. Reel format only. Neither clip's camera moves apply.
   */
  split?: { with: string };
  /** Recorded so another shot can pair with it (`split`), but not played on its own. Needs a shot that pairs with it. */
  splitOnly?: true;
  /**
   * Key words that pop up big over the shot as they are spoken, each for about 0.9 s. `at` (seconds into the shot)
   * fixes the moment; without it the word is timed from the shot's voice take (`pops.ts`). A word that is not in the
   * narration needs an `at`. Reel format only.
   */
  pops?: Pop[];
  /** Drives the page. Absent only on a `footage` shot. */
  run?(ctx: ShotContext): Promise<void>;
}

export interface Pop {
  word: string;
  at?: number;
}

export interface Episode {
  /** File-safe id, e.g. "workshop-player". */
  id: string;
  /** The feature, as the series names it. */
  title: string;
  /** The episode that shows the other side of the same feature (DM or player). */
  pairedWith?: string;
  account: Account;
  /** `false`: cut with no brand card at either end and no theme under it (the manifest's `brand`), for a Reel whose own sound is the point. */
  brand?: false;
  /** A sound a shot starts (a song tapped on the page) keeps playing through the later shots, under the narration. */
  carryCues?: true;
  /** The campaign the filmed pages have active, `kind-country` for the full campaign the demo comes from; the demo copy when omitted. */
  campaign?: "kind-country";
  /** What the finished video is cut for; a Reel when omitted. */
  format?: Format;
  /** The screen the episode is filmed on; phone when omitted. */
  device?: Device;
  /** Puts the local stack into the state the first shot expects. Runs before every recording, so it must be idempotent. */
  setup?(): Promise<void> | void;
  /**
   * Runs once before the first shot is opened, after `setup`, with the offstage actor available: for a scene that
   * only exists once a person has clicked through it in a browser (a fight already under way when the Reel opens).
   * Not filmed.
   */
  prepare?(actors: { offstage(account: Account): Promise<Offstage> }): Promise<void>;
  /** Undoes what the take left behind (an open session, chat lines). Runs once after the last shot, filmed or failed, so it must not assume the take got that far. */
  teardown?(): Promise<void> | void;
  /** Seed for Math.random in the filmed page, so dice land the same on every take. */
  seed?: number;
  /**
   * The bait the Reel opens on, in place of the brand card: two seconds (`HOOK_LENGTH`) of `shot`'s payoff from
   * `at` seconds in, with `text` in the caption band. Every new Reel has one (docs/promo-videos.md, "The hook").
   */
  hook?: Hook;
  shots: Shot[];
}

export interface Hook {
  /** The line that makes a viewer stay: a question or a promise the Reel then keeps. Eight words at most. */
  text: string;
  /** The shot whose moment is shown, usually the payoff near the end. */
  shot: string;
  /** Seconds into that shot. */
  at: number;
}

/** One recorded shot, as `manifest.json` lists it. */
export interface RecordedShot {
  id: string;
  /** Filmed for the hook only (`Shot.hookOnly`): not played in the body. */
  hookOnly?: true;
  /** Recorded only to sit under another shot's `split`: not played on its own. */
  splitOnly?: true;
  /** Plays over `with`'s clip, stacked (`Shot.split`). */
  split?: { with: string };
  /** Key words popped over the shot (`Shot.pops`). */
  pops?: Pop[];
  caption: string;
  narration: string;
  /** Relative to the episode folder: a silent 30 fps H.264 clip at the device's native pixel size. */
  file: string;
  /** The screen it was filmed on, or `scene` for a painted scene; phone when absent (older manifests). */
  device?: Surface;
  /** The clip's size in device pixels. */
  size?: { width: number; height: number };
  /** YouTube: the title of the chapter this shot starts. */
  chapter?: string;
  /** Seconds into the shot a timed caption (a scene's title, a lower third) shows, instead of the layout's. */
  captionAt?: [number, number];
  /** A painted scene's second line, shown `at` seconds into the shot in the layout's tagline slot. */
  tagline?: { text: string; at: [number, number] };
  /** A painted scene's story, told a line at a time in the title's place before the title arrives. */
  story?: { text: string; at: [number, number] }[];
  /** Camera moves, in clip time. Absent means the whole screen throughout. */
  camera?: CameraKeyframe[];
  /** Seconds. */
  duration: number;
  cues: SoundCue[];
}

/** `promo-out/<id>/manifest.json`. */
export interface EpisodeManifest {
  id: string;
  title: string;
  pairedWith: string | null;
  account: Account;
  /** Absent means a Reel, so manifests filmed before formats existed keep working. */
  format?: Format;
  /**
   * `false`: no brand open or close and no theme, as `--no-brand` does, for a picture-book scene, whose title
   * is on the picture, whose sound is its own, and which loops without a seam with no card at either end.
   */
  brand?: false;
  /** A sound a shot starts plays on through the later shots, under the narration (assemble.ts `DUCKED_FX`). */
  carryCues?: true;
  /**
   * Seconds into the first shot the cover is taken from, when its middle is the wrong moment (a scene whose view
   * is mid-pan there). Absent, the cover is the first shot's middle.
   */
  coverAt?: number;
  /** The two seconds the Reel opens on (`Episode.hook`). */
  hook?: Hook;
  recordedAt: string;
  shots: RecordedShot[];
}
