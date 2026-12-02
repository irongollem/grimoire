import type { Page } from "playwright";
import { aim, closeSoundboard } from "../setup/combat.ts";
import { setupMapTable, standAtTheArch, teardownMapTable, prepareWalk, walkAsync, WALK, WALKER, type MapTableScene, type Walk } from "../setup/map-table.ts";
import type { Episode, Shot } from "../types.ts";

/** Seconds from a shot's first frame to the walker's first step, and between steps: the same in every take so the split lines up. */
const WALK_AT = 1.3;
const STEP = 0.32;
/** The phone hears the DM's write through the doorbell, so the real phone is a little behind the laptop; the scripted writes are held back by what a take measured (the phone moved 0.1 s before the laptop without it, 1 Dec 2026). */
const PHONE_LAG = 0.35;
/** The hook's phone take starts moving sooner: the Reel's first two seconds already show the result moving. */
const HOOK_WALK_AT = 0.7;

let scene: MapTableScene;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Waits until `seconds` after `since` (a `Date.now()` taken as the shot began). */
async function until(since: number, seconds: number): Promise<void> {
  await sleep(Math.max(0, since + seconds * 1000 - Date.now()));
}

/** Wheel-zooms the map in about a point (CSS pixels), a few small turns so the camera glides: the plan is a small part of the screen until it is. */
async function zoomAt(page: Page, x: number, y: number, total: number): Promise<void> {
  await page.mouse.move(x, y);
  const turns = 8;
  for (let i = 0; i < turns; i++) {
    await page.mouse.wheel(0, -total / turns);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(400);
}

/** The arch between the courtyard and the hall, where the Play screen's laptop map is zoomed in on (the phone zooms itself). */
const ARCH_PHONE = { x: 180, y: 355, zoom: 1500 };
/** How far the split's phone map is dragged up (CSS pixels): the arch from about half way down the phone to about 40% of the part the split shows. */
const PHONE_PAN_UP = 195;
const ARCH_LAPTOP = { x: 420, y: 420, zoom: 1100 };
/** The laptop map as framed on `tap`: the Play screen's whole map column (after the right card is dragged narrower), with the bar above it so the View menu shows. */
/** The same map cut for the split: a wide strip across the arch, the courtyard's row of tokens at the top and the hall below. */
const MOVE_VIEW = { x: 256, y: 150, width: 978, height: 490 };
const MAP_VIEW = { x: 256, y: 40, width: 979, height: 734 };
/** The Table screen shows the whole plan and has no zoom of its own, so the camera looks at the courtyard and the hall (the rooms span x 143-465, y 105-528 on it) and keeps the initiative strip (y up to 145) out. */
const TV_VIEW = { x: 30, y: 148, width: 548, height: 412 };

/** The offstage DM lobbies the fight and starts it, then leaves the runner so no second window writes to the map. */
async function startFight(dm: { page: Page; base: string }): Promise<void> {
  await dm.page.goto(`${dm.base}/encounters/${scene.encounterId}/run`);
  await dm.page.getByRole("button", { name: "Go Live" }).waitFor({ timeout: 30_000 });
  await dm.page.waitForTimeout(1500);
  await dm.page.getByRole("button", { name: "Go Live" }).click();
  await dm.page.locator(".go-live-btn.live-active").waitFor({ timeout: 20_000 });
  await dm.page.waitForTimeout(1500);
  await dm.page.getByRole("button", { name: "Roll Initiative" }).click();
  await dm.page.waitForTimeout(2000);
  await dm.page.getByRole("button", { name: "Start Combat" }).click();
  await dm.page.getByText("Round 1").first().waitFor({ timeout: 20_000 });
  await dm.page.waitForTimeout(1500);
  await closeSoundboard(dm.page);
  await dm.page.goto(`${dm.base}/npcs`);
  await dm.page.waitForTimeout(1500);
}

/** The walker's steps, written to the live row as the DM's keys would, starting `startAt` seconds after `since`. */
let walk: Walk;
async function walkOffstage(since: number, startAt: number): Promise<void> {
  await walkAsync(walk, Math.max(0, since + startAt * 1000 - Date.now()), STEP * 1000);
}

/** The player's phone on the live map, with the walker's token about to leave the courtyard. */
const PHONE_MAP = "/play/encounter/map";

const phoneTake = (id: string, walkAt: number, holdUntil: number, panUp = 0): Pick<Shot, "id" | "startAt" | "device" | "account" | "ready" | "run"> => ({
  id,
  startAt: PHONE_MAP,
  device: "phone",
  account: "player",
  async ready(page) {
    standAtTheArch(scene);
    await page.locator("canvas").first().waitFor({ timeout: 20_000 });
    await sleep(2000);
    await zoomAt(page, ARCH_PHONE.x, ARCH_PHONE.y, ARCH_PHONE.zoom);
    if (panUp > 0) {
      // The split shows only the top of the phone: drag the map up so the arch sits about 40% down the part it shows and the walk and the hall it lights are inside it.
      await page.mouse.move(195, 520);
      await page.mouse.down();
      await page.mouse.move(195, 520 - panUp, { steps: 12 });
      await page.mouse.up();
      // The phone's own Follow keeps whoever is up in the middle and pans again on the next move; switched off, the view stays where it was set.
      const follow = page.getByTestId("map-follow");
      if ((await follow.count()) > 0 && (await follow.getAttribute("aria-pressed")) === "true") await follow.click();
      await page.waitForTimeout(500);
    }
  },
  async run({ page, hold, settled }) {
    const began = Date.now();
    await settled();
    await page.locator("canvas").first().waitFor({ timeout: 20_000 });
    await walkOffstage(began, walkAt);
    await hold(Math.max(0, holdUntil * 1000 - (Date.now() - began)));
  },
});

/**
 * The Map Table, told by Ooru. Ooru's one take is cut across the shots (`setup/map-table-voice.ts`): the DM's laptop on the Play
 * screen, then it split over the player's phone (`move` over `phone-walk`, which walk at the same seconds), then the TV.
 */
export const mapTable: Episode = {
  id: "map-table",
  title: "The Map Table: move the party, the fog lifts",
  account: "dm",
  device: "desktop",
  seed: 7,
  setup() {
    scene = setupMapTable();
  },
  teardown: teardownMapTable,
  async prepare({ offstage }) {
    await startFight(await offstage("dm"));
    standAtTheArch(scene);
    walk = prepareWalk(scene);
  },
  hook: { text: "Still drawing the map as they walk?", shot: "phone", at: 0.9 },
  shots: [
    {
      id: "tap",
      caption: "Your map, as players see it",
      narration: "Still describing the room, and then drawing it? Ooh, no.",
      get startAt() {
        return `/encounters/${scene.encounterId}/run`;
      },
      async ready(page) {
        await page.locator("canvas").first().waitFor({ timeout: 20_000 });
        await sleep(1500);
        // The right card is dragged narrower by its seam (its own minimum, 200 px), which gives the map the room.
        const seam = await page.locator(".resize-handle").boundingBox();
        if (!seam) throw new Error("The Play screen has no seam to drag.");
        await page.mouse.move(seam.x + 2, seam.y + 300);
        await page.mouse.down();
        await page.mouse.move(seam.x + 200, seam.y + 300, { steps: 10 });
        await page.mouse.up();
        await sleep(800);
        await zoomAt(page, ARCH_LAPTOP.x, ARCH_LAPTOP.y, ARCH_LAPTOP.zoom);
      },
      async run({ page, tap, hold, settled, focus }) {
        // First, so the camera starts on the map and does not glide in from the whole screen.
        await focus(await aim(page, MAP_VIEW), { padding: 0 });
        await settled();
        await page.locator("canvas").first().waitFor({ timeout: 20_000 });
        await hold(100);
        await tap(page.getByRole("button", { name: "View" }), 450);
        await tap(page.getByText("As players see it", { exact: true }).first(), 350);
        await page.keyboard.press("Escape");
        await hold(300);
        // The walker is selected by its row in the initiative list; the arrow keys then step its token.
        await tap(page.getByText(WALKER, { exact: true }).first(), 400);
        await hold(300);
      },
    },
    {
      id: "move",
      caption: "Move the party. The fog lifts.",
      narration: "Move the party. The fog lifts where they can see. On their phones,",
      split: { with: "phone-walk" },
      pops: [{ word: "fog" }, { word: "phones" }],
      async run({ page, hold, focus }) {
        const began = Date.now();
        // First, so the split cuts the laptop's map out of its panels (compose/splitVideo.ts, `splitCrop`).
        await focus(await aim(page, MOVE_VIEW), { padding: 0 });
        await hold(Math.max(0, WALK_AT * 1000 - (Date.now() - began)));
        for (let i = 1; i < WALK.length; i++) {
          await page.keyboard.press("ArrowDown");
          await until(began, WALK_AT + i * STEP);
        }
        await hold(Math.max(0, 5.3 * 1000 - (Date.now() - began)));
      },
    },
    { ...phoneTake("phone-walk", WALK_AT + PHONE_LAG, 5.3, PHONE_PAN_UP), caption: "On their phones", narration: "", splitOnly: true },
    {
      id: "tv",
      caption: "And on the Table screen",
      narration: "and on the television.",
      device: "desktop",
      account: "dm",
      get startAt() {
        return `/locations/${scene.siteId}/table`;
      },
      pops: [{ word: "television" }],
      async ready() {
        standAtTheArch(scene);
        await sleep(2500);
      },
      async run({ page, hold, settled, focus }) {
        const began = Date.now();
        // First, before the page has settled: the camera then starts on the courtyard and the hall and does not glide in from the whole black screen.
        await focus(await aim(page, TV_VIEW), { padding: 0 });
        await settled();
        await walkOffstage(began, 0.7);
        await hold(Math.max(0, 5.0 * 1000 - (Date.now() - began)));
      },
    },
    {
      // The first two seconds of the Reel: the phone alone, full size, already moving. Filmed last, played first.
      ...phoneTake("phone", HOOK_WALK_AT, 3.4),
      caption: "",
      narration: "",
      hookOnly: true,
    },
  ],
};
