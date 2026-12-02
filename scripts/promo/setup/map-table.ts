/**
 * The Map Table Reel's scene, in the local demo copy only (Sugarwell, the campaign both fixtures share).
 *
 * The map is the showcase's "Showcase: the Drowned Shrine" (`npm run dev:showcase -- --campaign <demo id>`, which needs the
 * app running to press the Cartographer's Publish): a courtyard and an entry hall joined by an open arch. The scene is
 * one fight on that map, anchored in the courtyard with the party stood at the arch. A phone opens a battle map only
 * while a fight on it is live (`get_player_visible_locations`, `private.place_is_live`), and the fog only lifts there as
 * the party walks: exploring alone has no phone screen. So the Reel films a live fight and says nothing a fight is not.
 *
 * `setupMapTable` is idempotent: it removes its own encounter, the fight's live row and what the map remembers, then
 * makes the encounter again. `teardownMapTable` leaves none of it behind. Only this campaign's rows are touched.
 */
import { spawn } from "node:child_process";
import { runSqlFile } from "../../lib/dev-campaign-io.ts";
import { quote, sql } from "../../lib/dev-db.ts";
import { demoCampaignId, localDb, playerCharacter } from "./demo.ts";
import { setupCombat, teardownCombat } from "./combat.ts";

export const SITE_NAME = "Showcase: the Drowned Shrine";
export const ENCOUNTER_NAME = "Map Table: into the Entry Hall";
/** The hero the player fixture plays, and who walks. */
export const WALKER = "Chicory";

/**
 * The walk, in the Cartographer's own cell space (the same space `SHOWCASE_DOORS` and the rooms are drawn in): down the
 * courtyard's middle column, through the arch in the wall at `7,10:N`, into the hall. Each cell is one step.
 */
export const WALK: readonly (readonly [number, number])[] = [
  [7, 8],
  [7, 9],
  [7, 10],
  [7, 11],
  [7, 12],
];

/** The cell a heroes' token stands on at the start, one per hero, in the courtyard's southern rows beside the walker. */
const START_CELLS: readonly (readonly [number, number])[] = [
  [5, 8],
  [6, 8],
  [8, 8],
  [9, 8],
];

export interface MapTableScene {
  siteId: string;
  encounterId: string;
  /** The `encounter_state` row id once the fight is live; null before. */
  stateId: string | null;
}

const campaign = () => quote(demoCampaignId());

/** The showcase site in the demo copy, or an error that says how to make it. */
export function showcaseSiteId(): string {
  const id = sql(localDb(), `select id from public.locations where campaign_id = ${campaign()} and name = ${quote(SITE_NAME)} limit 1`);
  if (!id) {
    throw new Error(
      `The demo campaign has no "${SITE_NAME}". Run the app, then: npm run dev:showcase -- --app http://localhost:<port> --campaign ${demoCampaignId()}`,
    );
  }
  return id;
}

function courtyardId(siteId: string): string {
  const id = sql(
    localDb(),
    `select id from public.locations where parent_id = ${quote(siteId)} and name = 'Overgrown Courtyard' limit 1`,
  );
  if (!id) throw new Error("The showcase site has no Overgrown Courtyard: publish it again (npm run dev:showcase).");
  return id;
}

/** Where the Cartographer's drawing sits inside the baked battle picture: tokens live in battle cells, drawings in map cells. */
function origin(siteId: string): { x: number; y: number } {
  const row = sql(
    localDb(),
    `select coalesce(grid_calibration->>'origin_cell_x', '0') || E'\\t' || coalesce(grid_calibration->>'origin_cell_y', '0')
       from public.locations where id = ${quote(siteId)}`,
  );
  const [x, y] = row.split("\t").map(Number);
  return { x: x ?? 0, y: y ?? 0 };
}

/** A map cell as the battle cell a token is written at (`regionCellToBattleCell`). */
export function battleCell(cell: readonly [number, number], at: { x: number; y: number }): { x: number; y: number } {
  return { x: cell[0] - at.x, y: cell[1] - at.y };
}

/** Clears the fight's own traces and what the map remembers; the encounter row itself is left alone. */
function sweepFight(siteId: string): string {
  return `delete from public.encounter_state where campaign_id = ${campaign()};
          delete from public.map_memory where campaign_id = ${campaign()} and location_id = ${quote(siteId)};`;
}

export function setupMapTable(): MapTableScene {
  const siteId = showcaseSiteId();
  const room = courtyardId(siteId);
  setupCombat();
  runSqlFile(
    localDb(),
    `begin;
     ${sweepFight(siteId)}
     -- The party is shown the site's rooms: a fight in a room the party cannot read leaves a phone on "Loading location…" for good (finding, see the Reel's notes).
     update public.locations set audience = 'party' where parent_id = ${quote(siteId)};
     delete from public.encounters where campaign_id = ${campaign()} and name = ${quote(ENCOUNTER_NAME)};
     insert into public.encounters (user_id, campaign_id, location_id, name, description, party_member_ids, combatants, factions)
     select c.user_id, c.id, ${quote(room)}, ${quote(ENCOUNTER_NAME)}, 'The party at the arch, one skeleton in the hall.',
            (select coalesce(array_agg(id order by sort_order nulls last, created_at), '{}') from public.party_members where campaign_id = c.id),
            jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text, 'monster_id', 'srd_srd_skeleton', 'npc_id', null, 'count', 1, 'faction_id', 'enemy', 'custom_name', null)),
            '[{"id":"players","name":"Players","color":"#1C2A4A","hostile_to":["enemy"]},{"id":"enemy","name":"Enemy","color":"#6B1C1C","hostile_to":["players","ally"]},{"id":"ally","name":"Ally","color":"#1A4A1A","hostile_to":["enemy"]},{"id":"neutral","name":"Neutral","color":"#3D3D3D","hostile_to":[]}]'::jsonb
       from public.campaigns c where c.id = ${campaign()};
     commit;`,
  );
  const encounterId = sql(localDb(), `select id from public.encounters where campaign_id = ${campaign()} and name = ${quote(ENCOUNTER_NAME)}`);
  return { siteId, encounterId, stateId: null };
}

/** The live row's id and every hero's instance id, once the fight has started. */
export function liveRow(): { stateId: string; walker: string; others: string[] } {
  const stateId = sql(localDb(), `select id from public.encounter_state where campaign_id = ${campaign()} and is_running and ended_at is null limit 1`);
  if (!stateId) throw new Error("No live fight: the offstage DM has not started it.");
  const walker = `p-${playerCharacter(demoCampaignId()).id}`;
  const others = sql(
    localDb(),
    `select 'p-' || id from public.party_members where campaign_id = ${campaign()} and id::text <> ${quote(walker.slice(2))} order by sort_order nulls last, created_at`,
  )
    .split("\n")
    .filter(Boolean);
  return { stateId, walker, others };
}

/** Writes one combatant's token position on the live row, as the DM's own move does (`update_combatant_position`). */
function placeToken(stateId: string, instanceId: string, at: { x: number; y: number }): string {
  return `update public.encounter_state set combatants_live = (
            select jsonb_agg(case when c->>'instance_id' = ${quote(instanceId)} then jsonb_set(c, '{position}', '{"x":${at.x},"y":${at.y}}'::jsonb, true) else c end order by ord)
              from jsonb_array_elements(combatants_live) with ordinality as t(c, ord))
          where id = ${quote(stateId)};`;
}

/** Stands the party at the arch (the walker at the walk's first step, the rest beside it) and forgets what the map remembered. */
export function standAtTheArch(scene: MapTableScene): void {
  const { stateId, walker, others } = liveRow();
  const at = origin(scene.siteId);
  const first = WALK[0];
  if (!first) throw new Error("The walk has no first step.");
  const statements = [placeToken(stateId, walker, battleCell(first, at))];
  others.slice(0, START_CELLS.length).forEach((id, i) => {
    const cell = START_CELLS[i];
    if (cell) statements.push(placeToken(stateId, id, battleCell(cell, at)));
  });
  runSqlFile(localDb(), `begin; ${statements.join("\n")} delete from public.map_memory where campaign_id = ${campaign()} and location_id = ${quote(scene.siteId)}; commit;`);
}

/** What a walk needs, read once before filming so a step is one statement and not four psql runs. */
export interface Walk {
  stateId: string;
  walker: string;
  origin: { x: number; y: number };
}

export function prepareWalk(scene: MapTableScene): Walk {
  return { ...liveRow(), origin: origin(scene.siteId) };
}

/**
 * Writes the walker's steps to the live row as the DM's drag would, from ONE psql session so no step waits on a new
 * process, and without blocking this process (a blocked node would stall the screencast it is filming). The session is
 * opened and warm before the first step; `startInMs` counts from the call, `everyMs` is the gap between steps.
 * Resolves when the last step is written. Step 0 is where the walker already stands.
 */
export async function walkAsync(walk: Walk, startInMs: number, everyMs: number): Promise<void> {
  const began = Date.now();
  const child = spawn("psql", [localDb(), "-q", "-At", "-v", "ON_ERROR_STOP=1"], { stdio: ["pipe", "pipe", "inherit"] });
  const ready = new Promise<void>((resolve) => child.stdout.on("data", (d: Buffer) => d.toString().includes("ready") && resolve()));
  const done = new Promise<void>((resolve, reject) => {
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`psql exited ${code}`))));
  });
  child.stdin.write("select 'ready';\n");
  await ready;
  const lead = Math.max(0, startInMs - (Date.now() - began)) / 1000;
  const lines: string[] = [`select pg_sleep(${lead});`];
  for (let i = 1; i < WALK.length; i++) {
    const cell = WALK[i];
    if (!cell) continue;
    if (i > 1) lines.push(`select pg_sleep(${everyMs / 1000});`);
    lines.push(placeToken(walk.stateId, walk.walker, battleCell(cell, walk.origin)));
  }
  child.stdin.end(`${lines.join("\n")}\n`);
  await done;
}

export function teardownMapTable(): void {
  const siteId = sql(localDb(), `select id from public.locations where campaign_id = ${campaign()} and name = ${quote(SITE_NAME)} limit 1`);
  runSqlFile(
    localDb(),
    `begin; ${siteId ? sweepFight(siteId) : `delete from public.encounter_state where campaign_id = ${campaign()};`}
     delete from public.encounters where campaign_id = ${campaign()} and name = ${quote(ENCOUNTER_NAME)}; commit;`,
  );
  teardownCombat();
}
