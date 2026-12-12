import {
  closeSoundboard,
  combatantWrap,
  damage,
  KITCHEN_ID,
  listColumn,
  nextTurn,
  RUN_PATH,
  revealMonster,
  setInitiatives,
  setupCombat,
  teardownCombat,
} from "../setup/combat.ts";
import { combatantsCard, fold, foldHeader, hpOf, MONSTERS, ORDER, scrollPanel, waitActive } from "../setup/yt-combat.ts";
import type { Episode } from "../types.ts";

const wrap = combatantWrap;

/** Where the video starts: the Kitchen encounter in its editor. Nothing is changed or saved there. */
const BUILDER_PATH = `/encounters/${KITCHEN_ID}?edit=true`;

/**
 * Combat in Dungeon Grimoire, the long version of the `combat-dm` / `combat-player` Reels.
 *
 * The episode is filmed as the DM on a desktop. The "what your players see" shots set `account: "player"` and
 * `device: "phone"` to film Chicory's own phone instead, while an offstage DM (a second, unfilmed browser) presses
 * Next Turn and applies damage. The filmed DM laptop sits on the runner untouched meanwhile and follows the live
 * row when it is filmed again. The fight is the Reels' "Working Kitchen"; the builder shots only look, open sections,
 * search and cancel, so they write nothing.
 */
export const ytCombat: Episode = {
  id: "yt-combat",
  title: "Combat in Dungeon Grimoire",
  account: "dm",
  format: "youtube",
  device: "desktop",
  setup: setupCombat,
  teardown: teardownCombat,
  seed: 11,
  async prepare({ offstage }) {
    // Warms the unfilmed DM browser (a cold app compile can take a while), so the player shots can use it at once.
    await offstage("dm");
  },
  shots: [
    // ── Chapter 1: building the encounter ─────────────────────────────────────────────────────────
    {
      id: "intro",
      chapter: "Building the encounter",
      caption: "Combat in Dungeon Grimoire",
      narration:
        "In this video we run a whole fight in Dungeon Grimoire, from building the encounter to the last turn. You will see the dungeon master's screen, and we will cut to a player's phone to show what it does.",
      startAt: BUILDER_PATH,
      async run({ page, scroll, hold }) {
        // The whole builder, unhurried: a slow scroll down and back so the page is not a still frame.
        await page.getByRole("heading", { name: "Combatants", exact: true }).waitFor({ timeout: 20_000 });
        await hold(2500);
        await scroll(600, 4000);
        await hold(1500);
        await scroll(-600, 3500);
        await hold(3000);
      },
    },
    {
      id: "build-details",
      caption: "Name it, choose who joins, place it",
      narration:
        "An encounter starts in the builder. Its name is the heading. The party sits on one line above the creatures, and Choose who joins lets you tick the heroes and companions who are in the fight. A pet is left out, because it never fights. Under Details, give it a description for the scene and the location where it happens. It saves as you go.",
      async run({ page, scrollTo, focus, tap, hold }) {
        const name = page.getByRole("textbox", { name: "Encounter name" });
        await scrollTo(name, 900, 90);
        await focus(name, { padding: 40 });
        await hold(3000);
        const choose = page.getByRole("button", { name: "Choose who joins" });
        await tap(choose, 800);
        await focus(choose.locator("xpath=ancestor::div[2]"), { padding: 16 });
        await hold(7000);
        await tap(choose, 600);
        await tap(foldHeader(page, "Details"), 800);
        await focus(fold(page, "Details"), { padding: 16 });
        await hold(6000);
        await focus(null);
        await hold(1000);
      },
    },
    {
      id: "build-combatants",
      caption: "Add monsters and NPCs",
      narration:
        "Combatants are the enemies. One field finds them: your own creatures, your NPCs, and the library books switched on for this campaign. A click adds one and the list stays open. Each entry has a count, so one line can be a whole pack, and a faction, which decides whose side it fights on.",
      async run({ page, scrollTo, focus, type, hold }) {
        await scrollTo(page.getByRole("heading", { name: "Combatants", exact: true }), 1200, 90);
        await focus(combatantsCard(page), { padding: 16 });
        await hold(3500);
        // Searching only filters a list: nothing is added, so the encounter stays as it is.
        const search = page.getByRole("combobox", { name: "Find a creature" });
        await type(search, "hound");
        await hold(6000);
        await search.press("Escape");
        await hold(3000);
        await focus(null);
        await hold(1500);
      },
    },
    {
      id: "build-difficulty",
      caption: "Difficulty, checked as you build",
      narration:
        "The difficulty sits at the top of the list and follows every change. Open Difficulty on the right to see it weigh the enemies against your party: the enemy experience, the adjusted total, and where it falls against the party's thresholds, so you can tune the fight before you run it.",
      async run({ page, scrollTo, focus, tap, hold }) {
        const header = foldHeader(page, "Difficulty");
        await scrollTo(header, 1400, 90);
        await tap(header, 800);
        await focus(fold(page, "Difficulty"), { padding: 16 });
        await hold(9500);
        await focus(null);
        await hold(2500);
      },
    },
    {
      id: "build-extras",
      caption: "Events, traps, loot and music",
      narration:
        "Below that sit Events, Traps and Loot. Events fire on a round, a hit point threshold, a death, or when you choose. Loot and traps travel with the fight, and a trap counts toward the difficulty. There is even Battle music, and starting a fight asks your soundboard for a matching playlist.",
      async run({ page, scrollTo, focus, tap, hold }) {
        for (const [title, ms] of [["Events", 4500], ["Traps", 3500], ["Loot", 3500], ["Battle music", 5500]] as const) {
          const header = foldHeader(page, title);
          await scrollTo(header, 900, 200);
          await tap(header, 600);
          await focus(fold(page, title), { padding: 24 });
          await hold(ms);
          await focus(null);
        }
      },
    },
    {
      id: "build-run",
      caption: "Start fight",
      narration:
        "When you are ready, press Start fight. It asks whether your players roll their own initiative or you do, and whether to share the fight with them. Your answers are remembered, and holding Shift skips the question. Start round 1 begins at once. This time we cancel, and go through the runner's lobby first, which is where Fight here on the explore map takes you.",
      async run({ page, scrollTo, focus, tap, hold }) {
        const start = page.getByRole("button", { name: "Start fight", exact: true });
        await scrollTo(start, 1200, 20);
        await focus(start, { padding: 60 });
        await hold(2200);
        await tap(start, 800);
        await focus(null);
        await page.getByRole("button", { name: "Start round 1", exact: true }).waitFor({ timeout: 10_000 });
        await hold(9000);
        await tap(page.getByRole("button", { name: "Cancel", exact: true }), 800);
        await hold(2500);
      },
    },

    // ── Chapter 2: going live and initiative ──────────────────────────────────────────────────────
    {
      id: "live-golive",
      chapter: "Going live and initiative",
      startAt: RUN_PATH,
      caption: "Share the fight with your players",
      narration:
        "Before you start, open More and choose Share with players. That shows them the fight, and starts a session if one is not already running. Each player is told on their phone to roll their own initiative.",
      async run({ page, tap, focus, hold }) {
        await hold(2000);
        await tap(page.getByRole("button", { name: "More combat actions" }), 800);
        await tap(page.getByRole("button", { name: /^Share with players/ }), 800);
        await page.locator(".go-live-btn.live-active").waitFor({ timeout: 20_000 });
        await hold(3000);
        await focus(page.locator(".go-live-btn"), { padding: 140 });
        await hold(5500);
        await focus(null);
      },
    },
    {
      id: "live-reveal",
      caption: "Choose which monsters your players see",
      narration:
        "Every monster starts hidden from your players. Click the eye on its portrait to cycle it: hidden, then unseen, then revealed. Players see an unseen monster only as question marks, and a revealed one by name and portrait. Revealing a monster also adds it to the players' bestiary.",
      async run({ page, tap, hold, focus }) {
        await focus(await listColumn(page), { padding: 0 });
        await hold(3000);
        const eye = wrap(page, "Toffee Maw").locator(".reveal-btn");
        await tap(eye, 3000);
        await page.getByRole("button", { name: "Unseen. Click to reveal" }).first().waitFor({ timeout: 5_000 });
        await tap(eye, 3500);
        await page.getByRole("button", { name: "Revealed. Click to hide" }).first().waitFor({ timeout: 5_000 });
        for (const name of MONSTERS) await revealMonster(page, name);
        await hold(6000);
        await focus(null);
      },
    },
    {
      id: "live-initiative",
      caption: "Roll one by one, or type the numbers",
      narration:
        "Now the order. Every box is editable, so you can type a number a player calls out, and the die beside it rolls just that creature. Players roll their own on their phones, and the lobby shows who is still to roll. Whoever is still blank when you start the fight is rolled for you, unless you leave the heroes to your players. Ties are marked, so you can settle them.",
      async run({ page, tap, hold, focus }) {
        await focus(await listColumn(page), { padding: 0 });
        await hold(3500);
        await tap(wrap(page, "Toffee Maw").locator(".init-roll-btn"), 1500);
        // A manual-entry prompt would mean the dice mode is physical, not the app's own roller.
        await page.waitForFunction(
          `[...document.querySelectorAll("input")].some((i) => i.getAttribute("aria-label") === "Initiative for Toffee Maw" && i.value !== "")`,
          undefined,
          { timeout: 15_000 },
        );
        await hold(4500);
        // The numbers the rest of the video relies on, typed in as a DM would after a player calls theirs out.
        await setInitiatives(page, ORDER);
        await hold(8000);
        await focus(null);
      },
    },
    {
      id: "live-start",
      caption: "Start fight",
      narration:
        "Press Start fight, then Start round 1. A number that is already there is never overwritten. The round counter starts at one and the top of the order is lit.",
      async run({ page, tap, hold, focus }) {
        const start = page.getByRole("button", { name: "Start fight", exact: true });
        await focus(start, { padding: 120 });
        await hold(3500);
        await tap(start, 800);
        await focus(null);
        await hold(2000);
        await tap(page.getByRole("button", { name: "Start round 1", exact: true }), 800);
        await page.getByText("Round 1").first().waitFor({ timeout: 20_000 });
        await closeSoundboard(page);
        await hold(1500);
        await focus(await listColumn(page), { padding: 0 });
        await hold(7500);
        await focus(null);
      },
    },

    // ── Chapter 3: running the round ──────────────────────────────────────────────────────────────
    {
      id: "run-order",
      chapter: "Running the round",
      caption: "Everyone in turn order",
      narration:
        "This is the initiative list, the heart of the runner. Each row shows initiative, name, hit points, armour class and conditions. The active turn is ringed, and each side wears its faction colour down the edge.",
      async run({ page, hold, focus }) {
        await hold(2500);
        await focus(wrap(page, "Toffee Maw"), { padding: 30 });
        await hold(4500);
        await focus(wrap(page, "Fresco"), { padding: 30 });
        await hold(4000);
        await focus(null);
        await hold(2500);
      },
    },
    {
      id: "run-damage",
      caption: "Damage in one tap",
      narration:
        "To hurt something, click its row, type the amount and press Dmg. Heal and Plus Temp sit beside it. Temporary hit points soak up damage first, and a hero who drops to zero starts making death saves, with the rules applied for you. Or nudge hit points with the plus and minus, or type straight into the box.",
      async run({ page, tap, type, hold, focus }) {
        const maw = wrap(page, "Toffee Maw");
        await tap(maw.locator(".combatant-name"), 900);
        await focus(await listColumn(page), { padding: 0 });
        await hold(3500);
        await type(maw.getByPlaceholder("amt"), "12");
        await hold(800);
        await tap(maw.getByRole("button", { name: "Dmg" }), 400);
        if ((await hpOf(page, "Toffee Maw").inputValue()) !== "33") throw new Error("The Toffee Maw should be at 33 HP.");
        await hold(3500);
        // The steppers beside the box: two taps up, which the app debounces into one write.
        await tap(maw.locator(".hp-btn").last(), 700);
        await tap(maw.locator(".hp-btn").last(), 700);
        await hold(5500);
      },
    },
    {
      id: "run-attack",
      caption: "Monsters attack from their stat block",
      narration:
        "Click a monster and its stat block opens beside the list. Every attack and save on it rolls from the structure, not the text. Press Attack and choose a target. The runner shows the armour class it is rolling against, and any advantage or disadvantage and why. Roll the attack, roll the damage, and apply it. The hero's hit points drop in the list.",
      async run({ page, tap, hold, focus }) {
        const panel = page.locator(".panel-shell");
        await focus(panel, { padding: 0 });
        await hold(3000);
        await scrollPanel(page, 700, 1100);
        await hold(1500);
        await tap(page.getByTestId("use-Sticky Pull-Attack"), 900);
        await hold(3500);
        // The dice are seeded, but how many rolls the app makes before this one is not fixed. Fixing this roll makes the
        // d20 a 15 (a hit on Fresco's AC 15 with +4) and the damage a clean 9, through the app's own roll path.
        await page.evaluate(() => {
          Math.random = () => 0.72;
        });
        await tap(panel.getByRole("button", { name: /Roll attack/ }), 2200);
        await hold(2500);
        await tap(panel.getByRole("button", { name: /Roll damage/ }), 1800);
        await hold(1500);
        await tap(panel.getByRole("button", { name: /^Apply to Fresco/ }), 600);
        await focus(await listColumn(page), { padding: 0 });
        await hold(3500);
        if (Number(await hpOf(page, "Fresco").inputValue()) >= 51) throw new Error("Fresco should have taken damage.");
      },
    },
    {
      id: "run-conditions",
      caption: "Conditions, with their own duration",
      narration:
        "Conditions live on each row. Click the plus, pick Poisoned, and it becomes a badge. Open the badge to say what ends it: the start or end of a turn, a number of rounds, or a saving throw each turn. The runner then reminds you when a roll is due. The cross removes it.",
      async run({ page, tap, hold, focus }) {
        const fresco = wrap(page, "Fresco");
        await focus(await listColumn(page), { padding: 0 });
        await hold(2500);
        // The picker's button says "Add or remove conditions" closed and "Close condition picker" open.
        const plus = fresco.locator(".condition-picker-wrap button");
        await tap(plus, 2500);
        await tap(page.getByRole("dialog", { name: "Conditions" }).getByRole("button", { name: "Poisoned", exact: true }), 800);
        await fresco.getByRole("button", { name: "Edit Poisoned" }).waitFor({ timeout: 8_000 });
        await tap(plus, 1500);
        await tap(fresco.getByRole("button", { name: "Edit Poisoned" }), 800);
        await hold(5500);
        await tap(page.getByRole("button", { name: "Cancel", exact: true }), 1200);
        await tap(fresco.getByRole("button", { name: "Remove Poisoned" }), 800);
        await hold(3500);
      },
    },
    {
      id: "run-spawn",
      caption: "Reinforcements mid-fight",
      narration:
        "At the foot of the list, Spawn Combatant brings in reinforcements. Pick a Monster or an NPC, a Faction and a Count, press Add, and they join the order with their initiative rolled for you. Your own notes on the encounter sit just below, under DM notes.",
      async run({ page, tap, hold, focus }) {
        await tap(page.locator(".detail-close").first(), 800);
        const spawn = page.locator(".spawn-panel");
        await spawn.scrollIntoViewIfNeeded();
        await focus(spawn, { padding: 60 });
        await hold(3000);
        // Opening the form only shows it; nothing is added.
        await tap(page.getByText("SPAWN COMBATANT"), 800);
        await hold(6500);
        await tap(page.getByText("SPAWN COMBATANT"), 600);
        await hold(2000);
        await focus(null);
      },
    },

    // ── Chapter 4: turns, and what the players see ────────────────────────────────────────────────
    {
      id: "turn-next",
      chapter: "Turns and what your players see",
      caption: "Next Turn, and the table moves on",
      narration:
        "Press Next Turn and the highlight moves down the list. After the last creature, the round counter goes up. A monster at zero hit points is skipped, but a hero is not, because a hero at zero still makes death saves. At the start of each turn that creature's reaction comes back.",
      async run({ page, tap, hold, focus }) {
        // A Hound at zero, to show that the turn order walks past it.
        const hound = wrap(page, "Spun Glass Hound 1");
        await tap(hound.locator(".combatant-name"), 900);
        await hound.getByPlaceholder("amt").fill("20");
        await tap(hound.getByRole("button", { name: "Dmg" }), 600);
        await tap(page.locator(".detail-close").first(), 600);
        await focus(await listColumn(page), { padding: 0 });
        await hold(3000);
        const next = page.getByRole("button", { name: "Next Turn", exact: true });
        // Toffee Maw is up; the order from here is Fresco, Chicory, Rosie, the Sentry, then Vellum (the Hound is skipped).
        for (const name of ["Fresco", "Chicory", "Rosetta", "Marzipan Sentry", "Vellum Ochre"]) {
          await tap(next, 400);
          await waitActive(page, name);
          await hold(1500);
        }
        await hold(2500);
      },
    },
    {
      id: "players-order",
      account: "player",
      device: "phone",
      caption: "Your players follow on their phones",
      narration:
        "Now the other side of the table. This is a player's phone, and its Encounter panel follows the same fight. It shows the round, whose turn it is, and the order, with each hero's health and conditions. Monsters you have revealed appear by name and portrait. One you are holding back is simply not on the list.",
      startAt: "/play/encounter",
      async run({ page, hold, scroll, settled }) {
        await page.getByText("ROUND", { exact: false }).first().waitFor({ timeout: 20_000 });
        await settled();
        await hold(5000);
        await scroll(260, 1800);
        await hold(5000);
        await scroll(-260, 1500);
        await hold(4000);
      },
    },
    {
      id: "players-turn",
      account: "player",
      device: "phone",
      caption: "YOUR TURN!",
      narration:
        "When the turn comes round to a player, the phone says so. YOUR TURN, with a chime if they have chimes switched on. Watch the round tick over as the DM works down the list.",
      async run({ page, offstage, hold }) {
        const dm = await offstage("dm");
        // The DM's other browser opens the live fight and steps the order to Chicory. The Hound at zero is skipped on
        // the way, and the order wraps into round 2.
        await dm.open(RUN_PATH);
        await dm.page.locator(".combatant-row.is-active").first().waitFor({ timeout: 20_000 });
        await hold(2500);
        for (let i = 0; i < 10; i++) {
          if ((await dm.page.locator(".combatant-row.is-active", { hasText: "Chicory" }).count()) > 0) break;
          await nextTurn(dm.page);
          await hold(1200);
        }
        await page.getByText("YOUR TURN!").first().waitFor({ timeout: 15_000 });
        await hold(5000);
      },
    },
    {
      id: "players-hit",
      account: "player",
      device: "phone",
      caption: "A hit lands. The bar drops live.",
      narration:
        "Then a monster strikes. The DM applies the damage, and that hero's health bar drops on their own screen, live, with nothing to refresh.",
      async run({ page, offstage, hold }) {
        const dm = await offstage("dm");
        // The first health bar on the player's list is the first hero in the order: Fresco, who has the Maw's 9 already.
        const bar = 'parseFloat(document.querySelector(".h-1\\\\.5.w-full > div")?.style.width)';
        const before = Number(await page.evaluate(bar));
        await hold(3000);
        await damage(dm.page, "Fresco", 15);
        // 15 of 51 is about 29 points of the bar: the player's own page, off the DM's, must show it within a few seconds.
        await page.waitForFunction(`${bar} < ${before - 15}`, undefined, { timeout: 8_000 });
        await hold(6000);
      },
    },
    {
      id: "players-health",
      caption: "You decide how much health they see",
      narration:
        "How much health they see is your call. In the campaign settings, Health visibility has three choices. Strategic shows bars, exact numbers for heroes, and a word like Bloodied for monsters. Immersive keeps heroes to a bar and monsters to a word. Unknown shows no health at all.",
      // The live fight sits in the database, so leaving the runner loses nothing: the next shot opens it again.
      startAt: "/campaign/settings",
      async run({ page, scrollTo, focus, hold }) {
        const label = page.getByText("HEALTH VISIBILITY", { exact: true });
        await label.waitFor({ timeout: 20_000 });
        await hold(2000);
        await scrollTo(label, 1200, 90);
        await focus(label.locator("xpath=ancestor::div[1]"), { padding: 24 });
        await hold(12000);
        await focus(null);
        await hold(2500);
      },
    },

    // ── Chapter 5: ending the fight ───────────────────────────────────────────────────────────────
    {
      id: "end",
      chapter: "Ending the fight",
      caption: "End Combat saves the results",
      narration:
        "When the last monster falls, press End Combat and confirm. Grimoire writes each hero's hit points, conditions and death saves back to their character sheet, so the next fight starts where this one ended. Abandon, under More, ends the fight without saving anything, for when it never really happened. That is a whole fight, from the builder to the last turn.",
      startAt: RUN_PATH,
      async run({ page, tap, hold, focus }) {
        await page.getByText(/Round \d/).first().waitFor({ timeout: 20_000 });
        await hold(2000);
        await focus(page.getByRole("button", { name: "End Combat" }), { padding: 160 });
        await hold(5500);
        await tap(page.getByRole("button", { name: "End Combat" }), 900);
        await hold(2500);
        // The confirm is a danger dialog (role alertdialog), so the button is found on the page, not inside a "dialog".
        await tap(page.getByRole("button", { name: "Confirm", exact: true }).filter({ visible: true }).first(), 800);
        // End Combat writes the heroes back, then lands on the encounter's own page.
        await page.waitForURL((url) => !url.pathname.endsWith("/run"), { timeout: 20_000 });
        await focus(null);
        await hold(8000);
      },
    },
  ],
};
