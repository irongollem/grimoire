#!/usr/bin/env tsx
/**
 * Make the local Supabase stack signed-into-able, and give it a fixture that is
 * not the admin account.
 *
 * ## Why this is a script and not a dev-mode switch in the app
 *
 * The obvious way to let a headless agent (or a new contributor) see the app is
 * an `import.meta.env.DEV` auto-login inside `src/`. Two reasons this does it
 * from the outside instead:
 *
 * 1. **The repo is public.** Auth-bypass-shaped code is readable by anyone the
 *    moment it lands, tree-shaken from the bundle or not, and it only has to be
 *    wrong once — a mis-set mode, a preview build, a copied pattern.
 * 2. **It would not even work.** Every read path is RLS-scoped on `auth.uid()`,
 *    so a faked client session renders the app with zero rows. You would be
 *    checking layouts against an empty world, which is worse than not checking.
 *
 * Nothing here enters `src/`. It talks to the disposable local stack over
 * loopback, using the Supabase CLI's own universal development keys — the same
 * ones already committed in `config/env/localdb/.env`, which only ever address
 * 127.0.0.1.
 *
 * ## Why a second account
 *
 * `supabase/seed.sql` is a dump of real data, so every row belongs to whoever
 * pulled it — in practice the admin. That leaves exactly one local account with
 * anything in it, and it is the one account whose reads are not representative:
 * #736 shipped green because an RLS-scoped read path was only ever exercised as
 * admin, and it broke every real user. A dev environment where the only usable
 * login is the admin bakes that blind spot in permanently.
 *
 * So this also clones a campaign and its locations onto a plain, non-admin user.
 * Same data shape, ordinary privileges — what a real DM actually sees.
 *
 * Without a seed it builds the whole thing itself: a synthetic admin, and a
 * campaign of the fixture's own with a small place tree (`createFixtureCampaign`).
 * A machine that must not hold a dump of real data, CI and a new contributor
 * all start there, and nothing below needs anything a seed would have given.
 *
 * A third account exists for the same reason, one layer deeper. The DM fixture
 * above still cannot reach the player portal at all: `/play` routes are fenced
 * by the persisted DM/Player lens (#729) and `requiresPlayer` guards, so every
 * player-side surface — the player journal, the inventory panel, any portal
 * read path — is untestable without a real player membership. This session's
 * document-items work (Aug 2026) had to hand-roll a player account over `psql`
 * to see the feature live; `ensureFixturePlayer` below is what now owns that
 * account properly. Same #736 lesson, one level deeper: the DM fixture fixed
 * "only the admin has data", this fixes "no account can stand where a player
 * stands".
 *
 * Usage:
 *   npm run dev:auth              # ensure all three accounts, print credentials
 *   npm run dev:auth -- --check   # report state, change nothing
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parseArgs } from "node:util";
import { quote, sql } from "./lib/dev-db.ts";
import { FIXTURE_CAMPAIGN_SUFFIX, fixtureCampaign } from "./lib/dev-fixture-campaign.ts";
import { ensureFixtureContent } from "./lib/dev-fixture-content.ts";
import { ensureFixtureQuest } from "./lib/dev-fixture-quest.ts";
import { LOCAL_DEV_PASSWORD, readLocalStack, type StackStatus } from "./lib/dev-stack.ts";

/** Local-only, deliberately boring, never valid anywhere but this machine. */
const DEV_PASSWORD = LOCAL_DEV_PASSWORD;
const FIXTURE_EMAIL = "dm-fixture@example.invalid";
/** The admin made when the stack has none (no seed). A seed's own admin is used as it is. */
const ADMIN_EMAIL = "local-admin@example.invalid";
const PLAYER_EMAIL = "player-fixture@example.invalid";




/**
 * Sets the dev password only when it is not already in force.
 *
 * Supabase revokes every refresh token when a password changes, so an
 * unconditional update signs out whoever was using the app — including the
 * browser tab you were about to check something in. Re-running this script is
 * routine (it is the way to add the fixture, or to repair it), so it has to be
 * quiet when there is nothing to do.
 *
 * Returns true when a change was actually made.
 */
async function ensurePassword(
  stack: StackStatus,
  admin: SupabaseClient,
  email: string,
  userId: string,
): Promise<boolean> {
  const probe = createClient(stack.API_URL, stack.ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signInError } = await probe.auth.signInWithPassword({
    email,
    password: DEV_PASSWORD,
  });
  if (!signInError) return false;

  const { error } = await admin.auth.admin.updateUserById(userId, { password: DEV_PASSWORD });
  if (error) throw new Error(`Could not set password for ${email}: ${error.message}`);
  return true;
}

async function main() {
  const { values } = parseArgs({
    options: { check: { type: "boolean", default: false } },
    allowPositionals: false,
  });
  const checkOnly = values.check === true;

  const stack = readLocalStack();
  const admin = createClient(stack.API_URL, stack.SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // ── The admin account ───────────────────────────────────────────────────────
  // The seed's author when there is a seed; a synthetic one when there is not,
  // so a stack with no dump of real data still has an admin to sign in as.
  const adminRow = sql(
    stack.DB_URL,
    `select id, email from auth.users
      where coalesce(raw_app_meta_data->>'role','') = 'admin'
      order by created_at limit 1`,
  );

  // ── The non-admin fixture ───────────────────────────────────────────────────
  const existing = sql(
    stack.DB_URL,
    `select id from auth.users where email = ${quote(FIXTURE_EMAIL)} limit 1`,
  );

  // ── The player fixture ──────────────────────────────────────────────────────
  const existingPlayer = sql(
    stack.DB_URL,
    `select id from auth.users where email = ${quote(PLAYER_EMAIL)} limit 1`,
  );

  if (checkOnly) {
    const owned = existing
      ? sql(stack.DB_URL, `select count(*) from public.locations where user_id = ${quote(existing)}`)
      : "0";
    const playerMemberships = existingPlayer
      ? sql(
          stack.DB_URL,
          `select count(*) from public.campaign_members where user_id = ${quote(existingPlayer)}`,
        )
      : "0";
    console.log(`admin account   : ${adminRow ? adminRow.split("\t")[1] : "absent"}`);
    console.log(`fixture account : ${existing ? `${FIXTURE_EMAIL} (${owned} locations)` : "absent"}`);
    console.log(
      `player account  : ${
        existingPlayer
          ? `${PLAYER_EMAIL} (${playerMemberships} campaign memberships)`
          : "absent"
      }`,
    );
    console.log(`\nRun without --check to (re)set passwords to "${DEV_PASSWORD}".`);
    return;
  }

  const changed: string[] = [];
  let adminEmail: string;
  if (adminRow) {
    const [adminId, email] = adminRow.split("\t");
    adminEmail = email;
    if (await ensurePassword(stack, admin, adminEmail, adminId)) changed.push(adminEmail);
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email: ADMIN_EMAIL,
      password: DEV_PASSWORD,
      email_confirm: true,
      app_metadata: { role: "admin" },
      user_metadata: { display_name: "Local Admin" },
    });
    if (error || !data.user) throw new Error(`Could not create the local admin: ${error?.message}`);
    adminEmail = ADMIN_EMAIL;
  }

  let fixtureId = existing;
  if (!fixtureId) {
    const { data, error } = await admin.auth.admin.createUser({
      email: FIXTURE_EMAIL,
      password: DEV_PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: "Fixture DM" },
    });
    if (error || !data.user) throw new Error(`Could not create fixture user: ${error?.message}`);
    fixtureId = data.user.id;
  } else if (await ensurePassword(stack, admin, FIXTURE_EMAIL, fixtureId)) {
    changed.push(FIXTURE_EMAIL);
  }

  const cloned = cloneRichestCampaign(stack.DB_URL, fixtureId);
  // Party first: the content below spreads its reveal state across party
  // members, so it needs somebody to share with.
  const party = ensureFixtureParty(stack.DB_URL, fixtureId);
  // And the player needs the party: it claims a seat in it.
  const player = await ensureFixturePlayer(stack, admin, fixtureId);
  if (player.passwordChanged) changed.push(PLAYER_EMAIL);
  const beasts = ensureFixtureBestiary(stack.DB_URL, fixtureId);
  const content = ensureFixtureContent(stack.DB_URL, fixtureId);
  // After the player, not before: its revealed opening beats are what the
  // claimed party member reads in /play.
  const quest = ensureFixtureQuest(stack.DB_URL, fixtureId);

  const inventory = [
    `${cloned} locations`,
    `${party} party members`,
    `${beasts} monsters`,
    ...Object.entries(content).map(([name, n]) => `${n} ${name}`),
    ...(quest
      ? [
          `1 quest (${quest.beats} beats, ${quest.edges} edges, ${quest.gates} gates, ` +
            `${quest.objectives} objectives incl. ${quest.dormantObjectives} dormant, ` +
            `${quest.consequences} consequences` +
            (quest.hasRuntimeState ? ", runtime mid-chain" : "") +
            ")",
        ]
      : []),
  ].join(", ");

  console.log(`Local sign-in ready — password for all three: ${DEV_PASSWORD}\n`);
  console.log(`  admin   ${adminEmail}`);
  console.log(`  fixture ${FIXTURE_EMAIL}`);
  console.log(`          ${inventory}, ordinary privileges`);
  console.log(`  player  ${PLAYER_EMAIL}`);
  console.log(
    `          member of the fixture campaign, playing ${player.characterName ?? "no claimed character"}\n`,
  );
  if (changed.length) {
    console.log(`Password changed for ${changed.join(", ")} — those sessions are signed out.`);
  }
  console.log("Use the fixture for anything RLS-scoped. See #736 — the admin account");
  console.log("is not a representative reader, and testing on it is what hid that bug.");
}

/**
 * Clones the campaign with the most locations onto `ownerId`, unless that owner
 * already has locations. Idempotent by that check — re-running does not stack up
 * duplicate worlds.
 *
 * Remapped: location ids, `parent_id`, `related_location_ids`, and the
 * `child_location_id` inside each `map_pins` entry — a pin left pointing at the
 * source world would render as another owner's place on this owner's map.
 *
 * Dropped rather than copied: per-campaign API keys (they are secrets, and a
 * fixture has no business holding them), `npc_owner_id` and `source_map_id`
 * (their targets are not cloned), and the audience (an inherited `members` list
 * names party members from another campaign, and an inherited `party` is another
 * campaign's party, so a clone starts at `nobody`).
 *
 * A party is added separately by `ensureFixtureParty`.
 */
function cloneRichestCampaign(dbUrl: string, ownerId: string): number {
  const already = Number(
    sql(dbUrl, `select count(*) from public.locations where user_id = ${quote(ownerId)}`),
  );
  if (already > 0) return already;

  const sourceId = sql(
    dbUrl,
    // A 5e campaign only: the fixture seats 5e characters, and a Generic
    // campaign has no edition to build them in (#934).
    `select c.id from public.campaigns c
       join public.locations l on l.campaign_id = c.id
      where private.game_system_is_5e(c.game_system)
      group by c.id order by count(l.id) desc limit 1`,
  );
  if (!sourceId) return createFixtureCampaign(dbUrl, ownerId);

  sql(
    dbUrl,
    `
    begin;

    create temporary table _new_campaign on commit drop as
    select gen_random_uuid() as id;

    insert into public.campaigns (
      id, user_id, name, setting, current_year, calendar_id, theme,
      excluded_monster_ids, health_visibility, immersive_rolls, disabled_class_names,
      allow_chronicle_promotion, is_archived, current_month, current_day,
      ai_enabled, game_system, currency
    )
    select n.id, ${quote(ownerId)}, c.name || ' (fixture)', c.setting,
           c.current_year, c.calendar_id, c.theme, c.excluded_monster_ids,
           c.health_visibility, c.immersive_rolls, c.disabled_class_names,
           c.allow_chronicle_promotion, c.is_archived,
           c.current_month, c.current_day, c.ai_enabled, c.game_system, c.currency
      from public.campaigns c cross join _new_campaign n
     where c.id = ${quote(sourceId)};

    create temporary table _id_map on commit drop as
    select id as old_id, gen_random_uuid() as new_id
      from public.locations where campaign_id = ${quote(sourceId)};

    -- Depth, so the clone inserts parents before their children.
    --
    -- guard_location_room_parent checks that a room's parent EXISTS, and the
    -- trigger fires per row inside the INSERT ... SELECT. Without an order the
    -- planner is free to emit a room before the building it sits in, and the
    -- guard then rejects a perfectly valid tree with "A room must sit inside a
    -- building, dungeon, store, tavern or inn" — a message that sends you
    -- hunting for a mistyped location when the real fault is row order.
    --
    -- Roots are rows with no parent, plus rows whose parent lives outside the
    -- campaign being cloned (those land with a null parent_id anyway, because
    -- the left join to _id_map finds nothing).
    create temporary table _loc_depth on commit drop as
    with recursive d as (
      select l.id, 0 as depth
        from public.locations l
       where l.campaign_id = ${quote(sourceId)}
         and (l.parent_id is null
              or not exists (select 1 from public.locations p
                              where p.id = l.parent_id
                                and p.campaign_id = ${quote(sourceId)}))
      union all
      select c.id, d.depth + 1
        from public.locations c
        join d on c.parent_id = d.id
       where c.campaign_id = ${quote(sourceId)}
    )
    select id, depth from d;

    insert into public.locations (
      id, user_id, campaign_id, parent_id, name, location_type, description, notes,
      tags, image_url, map_url, map_pins, is_map_shared,
      player_summary, is_description_shared, is_npcs_shared, is_inventory_shared,
      npc_owner_id, related_location_ids, source_map_id, is_battle_map,
      grid_calibration, era_start, era_end, audio_theme
    )
    select
      m.new_id,
      ${quote(ownerId)},
      n.id,
      pm.new_id,
      l.name, l.location_type, l.description, l.notes, l.tags, l.image_url,
      l.map_url,
      coalesce((
        select jsonb_agg(
          case when pin_map.new_id is not null
               then jsonb_set(pin, '{child_location_id}', to_jsonb(pin_map.new_id))
               else pin end)
          from jsonb_array_elements(l.map_pins) as pin
          left join _id_map pin_map on pin_map.old_id::text = pin->>'child_location_id'
      ), '[]'::jsonb),
      l.is_map_shared,
      l.player_summary, l.is_description_shared, l.is_npcs_shared,
      l.is_inventory_shared,
      null,
      coalesce((
        select array_agg(rel_map.new_id)
          from unnest(l.related_location_ids) as rel(id)
          join _id_map rel_map on rel_map.old_id = rel.id
      ), '{}'),
      null,
      l.is_battle_map, l.grid_calibration, l.era_start, l.era_end, l.audio_theme
      from public.locations l
      join _id_map m on m.old_id = l.id
      cross join _new_campaign n
      left join _id_map pm on pm.old_id = l.parent_id
     where l.campaign_id = ${quote(sourceId)}
     order by (select depth from _loc_depth where _loc_depth.id = l.id) nulls first;

    -- NPCs, so the fixture can exercise "People in the Area" and anything else
    -- that reads people through a location. A fixture that holds places but no
    -- inhabitants silently stops covering half the Atlas.
    --
    -- Cloned via a select-star temp table rather than an explicit column list:
    -- npcs has 31 columns and gains more, and a hand-written list would quietly
    -- stop copying whatever was added last.
    -- Capped at 8 against a free-tier limit of 10 (see the quota config in
    -- 20260630000001). The source campaign has ~200, and cloning them all left
    -- the fixture 190-odd over quota, so every NPC card rendered as a blurred
    -- "Locked / Upgrade to access" tile — which is not what a real DM sees, and
    -- makes the fixture useless for looking at any NPC UI. Two spare slots so
    -- the fixture can still create one.
    create temporary table _npc_clone on commit drop as
    select * from public.npcs
     where campaign_id = ${quote(sourceId)} and location_id is not null
     limit 8;

    update _npc_clone c set
      id = gen_random_uuid(),
      user_id = ${quote(ownerId)},
      campaign_id = (select id from _new_campaign),
      location_id = (select m.new_id from _id_map m where m.old_id = c.location_id),
      -- Point at rows this clone does not own; dangling FKs would fail the insert.
      linked_monster_id = null,
      scriptorium_doc_id = null,
      -- The audience of the source campaign names its party, not this one's.
      audience = 'nobody',
      audience_members = '{}';

    delete from _npc_clone where location_id is null;
    insert into public.npcs select * from _npc_clone;

    commit;
  `,
  );

  return Number(
    sql(dbUrl, `select count(*) from public.locations where user_id = ${quote(ownerId)}`),
  );
}


/**
 * Gives the fixture a campaign of its own when the stack has none to clone.
 *
 * A stack with no seed (a fresh machine, CI, a machine that must not hold a
 * dump of real data) has no campaign anywhere, and the party, bestiary,
 * content and quest below all hang off the fixture's campaign. So this makes
 * one: a 5e campaign, found later by its " (fixture)" suffix like a clone, a
 * small place tree (a region, a town, an inn and a room in it) so the Atlas
 * and the room guard's parent chain have somewhere to be, and six people in it.
 */
function createFixtureCampaign(dbUrl: string, ownerId: string): number {
  sql(
    dbUrl,
    `
    begin;

    create temporary table _new_campaign on commit drop as
    select gen_random_uuid() as id;

    insert into public.campaigns (id, user_id, name, setting, game_system)
    select id, ${quote(ownerId)}, 'The Lantern Coast${FIXTURE_CAMPAIGN_SUFFIX}',
           'A fog-bound coast of fishing towns, drowned shrines and smugglers.', 'dnd5e-2014'
      from _new_campaign;

    create temporary table _places on commit drop as
    select v.key, gen_random_uuid() as id, v.parent_key, v.name, v.kind::public.location_type_enum as kind, v.description, v.depth
      from (values
        ('coast', null, 'The Lantern Coast', 'region', 'Cliffs, coves and a lighthouse on every headland.', 0),
        ('town', 'coast', 'Saltmere', 'town', 'A fishing town built on stilts over the tide flats.', 1),
        ('inn', 'town', 'The Drowned Lantern', 'inn', 'A crooked inn whose cellar floods at every spring tide.', 2),
        ('cellar', 'inn', 'The Flooded Cellar', 'room', 'Barrels float in knee-deep water; something knocks below.', 3)
      ) as v(key, parent_key, name, kind, description, depth);

    insert into public.locations (id, user_id, campaign_id, parent_id, name, location_type, description)
    select p.id, ${quote(ownerId)}, (select id from _new_campaign), parent.id, p.name, p.kind, p.description
      from _places p left join _places parent on parent.key = p.parent_key
     order by p.depth;

    -- People, so the relationships, the family tree and "people in the area"
    -- have someone to be about. Six, under the free tier's ten (see the clone's
    -- note on the NPC quota), so the fixture can still create one.
    insert into public.npcs (user_id, campaign_id, location_id, name, occupation, personality)
    select ${quote(ownerId)}, (select id from _new_campaign), p.id, v.name, v.occupation, v.personality
      from (values
        ('inn', 'Marta Brine', 'Innkeeper', 'Runs the Drowned Lantern and knows every smuggler by their knock.'),
        ('inn', 'Tobin Brine', 'Cook', 'Marta''s husband; feeds anyone who brings him a story.'),
        ('town', 'Wren Brine', 'Lamplighter', 'Their daughter, who climbs the lighthouse every dusk.'),
        ('town', 'Pell Brine', 'Fisher', 'Their son, back from sea with a net full of something wrong.'),
        ('town', 'Captain Oda Fenn', 'Harbourmaster', 'Collects the tide tax and pretends not to see the night boats.'),
        ('cellar', 'The Knocker', 'Drowned spirit', 'Whatever knocks beneath the cellar at spring tide.')
      ) as v(place, name, occupation, personality)
      join _places p on p.key = v.place;

    commit;
  `,
  );
  return Number(
    sql(dbUrl, `select count(*) from public.locations where user_id = ${quote(ownerId)}`),
  );
}

/**
 * Gives the fixture's campaign a party, if it has none.
 *
 * Separate from the clone rather than part of it, and the difference is not
 * cosmetic: the clone is guarded on "this owner already has locations", so on
 * every run after the first it returns immediately. A party added inside it
 * would therefore only ever reach a fixture created after this was written —
 * which is precisely the fixture nobody has.
 *
 * It matters because every reveal control in the app is a list of party
 * members. With nobody to share with, all of them render their "no party
 * members yet" empty state, and the half of the feature that actually decides
 * who sees what cannot be clicked at all.
 *
 * Synthetic rather than cloned from the source campaign: `party_members`
 * carries FKs to species, backgrounds, deities and a linked player account, and
 * a clone that does not remap them inserts a dangling reference. Only the
 * columns without a usable default are named; the rest is what a freshly
 * created character gets from the app.
 */
function ensureFixtureParty(dbUrl: string, ownerId: string): number {
  const campaignId = fixtureCampaign(dbUrl, ownerId)?.id;
  if (!campaignId || !fixturePlays5e(dbUrl, campaignId, "party")) return 0;

  const already = Number(
    sql(dbUrl, `select count(*) from public.party_members where campaign_id = ${quote(campaignId)}`),
  );

  if (already === 0) {
    // Each character states the campaign's edition and gets its class as a
    // `character_classes` row pinned to the official definition;
    // `party_members.class` is a mirror the database keeps, never written here.
    sql(
      dbUrl,
      `with camp as (
         select private.game_system_edition(game_system) as ruleset from public.campaigns where id = ${quote(campaignId)}
       ), members as (
         insert into public.party_members (user_id, campaign_id, name, player_name, ruleset, sort_order)
         select ${quote(ownerId)}, ${quote(campaignId)}, v.name, v.player_name, camp.ruleset, v.sort_order
           from camp,
                (values ('Brakka Ironvow', 'Sam',  0),
                        ('Nessa Quill',    'Alex', 1),
                        ('Orin Vale',      'Jo',   2)) as v(name, player_name, sort_order)
         returning id, name, ruleset
       )
       insert into public.character_classes (party_member_id, class_name, class_definition_id, class_definition_kind, levels, is_primary)
       select m.id, c.class_name, sc.id, 'system', 4, true
         from members m
         join (values ('Brakka Ironvow', 'Fighter'),
                      ('Nessa Quill',    'Rogue'),
                      ('Orin Vale',      'Cleric')) as c(member_name, class_name) on c.member_name = m.name
         join public.system_classes sc on sc.class_name = c.class_name and sc.ruleset = m.ruleset;`,
    );
  }

  // Outside the "party is empty" guard on purpose. Behind the early return this
  // replaced, portraits would only ever reach a fixture created after this was
  // written — which is precisely the fixture nobody has. It guards itself, on
  // the narrower question of whether a member still lacks a face.
  giveThePartyFaces(dbUrl, campaignId);

  return Number(
    sql(dbUrl, `select count(*) from public.party_members where campaign_id = ${quote(campaignId)}`),
  );
}

/**
 * Borrows a portrait for each party member from the NPCs cloned alongside them.
 *
 * The party is synthetic — three names typed into an insert — so it has no art,
 * and every surface that draws a character's face falls back to initials on the
 * one account we are told to use: the party tracker, the player portal, and the
 * relationship web, which puts a PC's portrait on their node.
 *
 * Borrowed rather than shipped, because a fixture cannot carry image files and a
 * hardcoded URL would be a guess about a bucket this machine may not have. The
 * cloned NPCs already hold portrait URLs that resolve on whatever seed.sql is
 * here, and their focal points come along, which is the point — the crop these
 * surfaces do is exactly what needs looking at.
 *
 * Idempotent by the same "only if empty" rule as its caller: it never overwrites
 * a portrait somebody set by hand.
 */
function giveThePartyFaces(dbUrl: string, campaignId: string): void {
  sql(
    dbUrl,
    `with faces as (
       select portrait_url, portrait_focal_point,
              row_number() over (order by name) rn
         from public.npcs
        where campaign_id = ${quote(campaignId)} and portrait_url is not null
     ), members as (
       select id, row_number() over (order by sort_order) rn
         from public.party_members
        where campaign_id = ${quote(campaignId)} and portrait_url is null
     )
     update public.party_members pm
        set portrait_url = f.portrait_url,
            portrait_focal_point = f.portrait_focal_point
       from members m
       join faces f on f.rn = ((m.rn - 1) % (select greatest(count(*), 1) from faces)) + 1
      where pm.id = m.id;`,
  );
}

/** What `ensureFixturePlayer` converged on, for the CLI summary. */
interface FixturePlayerState {
  characterName: string | null;
  passwordChanged: boolean;
}

/**
 * Ensures the player fixture: an auth user, a `campaign_members` row on the
 * fixture campaign with role `player`, and a claimed party member so the
 * account is not just a login but an actual seat at the table.
 *
 * Find-or-create mirrors the DM fixture's inline handling in `main` exactly —
 * same `ensurePassword` probe, same `email_confirm: true` — but is its own
 * function because, unlike the DM fixture, there is real work after the auth
 * user exists: the membership row and the character claim.
 *
 * The `campaign_members` upsert is keyed on the table's own
 * `(campaign_id, user_id)` uniqueness, so re-running this converges an
 * already-existing row (role, party_member_id, display_name all reset to the
 * canonical values) rather than erroring on it — load-bearing the first time
 * this ran here, because the stack already had a hand-made row from before
 * this function existed.
 */
async function ensureFixturePlayer(
  stack: StackStatus,
  admin: SupabaseClient,
  dmOwnerId: string,
): Promise<FixturePlayerState> {
  const dbUrl = stack.DB_URL;

  const existing = sql(dbUrl, `select id from auth.users where email = ${quote(PLAYER_EMAIL)} limit 1`);

  let playerId = existing;
  let passwordChanged = false;
  if (!playerId) {
    const { data, error } = await admin.auth.admin.createUser({
      email: PLAYER_EMAIL,
      password: DEV_PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: "Fixture Player" },
    });
    if (error || !data.user) throw new Error(`Could not create player user: ${error?.message}`);
    playerId = data.user.id;
  } else if (await ensurePassword(stack, admin, PLAYER_EMAIL, playerId)) {
    passwordChanged = true;
  }

  const campaignId = fixtureCampaign(dbUrl, dmOwnerId)?.id;
  if (!campaignId) return { characterName: null, passwordChanged };

  const character = findClaimableCharacter(dbUrl, campaignId, playerId);

  sql(
    dbUrl,
    `insert into public.campaign_members (campaign_id, user_id, role, party_member_id, display_name)
     values (
       ${quote(campaignId)}, ${quote(playerId)}, 'player',
       ${character ? quote(character.id) : "null"}, 'Fixture Player'
     )
     on conflict (campaign_id, user_id) do update
       set role = excluded.role,
           party_member_id = excluded.party_member_id,
           display_name = excluded.display_name;`,
  );

  // Claimed-character state: the party member's own row has to point back at
  // the player too, not just the membership row. `owner_user_id` is what the
  // player-portal read paths (and the party UI's "claimed" badge) key off.
  if (character) {
    sql(
      dbUrl,
      `update public.party_members set owner_user_id = ${quote(playerId)}
        where id = ${quote(character.id)};`,
    );
  }

  return { characterName: character?.name ?? null, passwordChanged };
}

/**
 * The party member this player's account claims: the one it already holds in
 * this campaign, else Nessa Quill by name, or — should a future fixture roster
 * ever drop that name — whichever member sorts first. Falling back instead of
 * returning nothing keeps the player account useful (a claimed character, not
 * an empty portal) even if the party's makeup changes.
 *
 * Keeping the held seat first is what makes a re-run converge: moving the seat
 * to another character is refused by `guard_campaign_member_self_update` when
 * that character waits on a content review (#943), and a roster whose members
 * all share `sort_order` 0 made "sorts first" a different pick on each run.
 */
function findClaimableCharacter(
  dbUrl: string,
  campaignId: string,
  playerId: string,
): { id: string; name: string } | null {
  const held = sql(
    dbUrl,
    `select pm.id, pm.name from public.campaign_members cm
       join public.party_members pm on pm.id = cm.party_member_id
      where cm.campaign_id = ${quote(campaignId)} and cm.user_id = ${quote(playerId)} limit 1`,
  );
  const preferred =
    held ||
    sql(
      dbUrl,
      `select id, name from public.party_members
        where campaign_id = ${quote(campaignId)} and name = 'Nessa Quill' limit 1`,
    );
  const row =
    preferred ||
    sql(
      dbUrl,
      `select id, name from public.party_members
        where campaign_id = ${quote(campaignId)} order by sort_order, name, id limit 1`,
    );
  if (!row) return null;
  const [id, name] = row.split("\t");
  return { id, name };
}

/**
 * Enables one library monster source on the fixture campaign, so the Bestiary
 * has something in it.
 *
 * A campaign starts with no sources enabled and the fixture owns no custom
 * monsters, so `/monsters` renders "No monsters match your filters" and every
 * bestiary-shaped surface — the grid, the detail modal, the encounter builder's
 * creature picker, the player bestiary — is unreachable without first knowing
 * that a Sources panel exists and what to tick in it. That is a poor first five
 * minutes, and it is why this had to be done by hand to review #743's monster
 * half at all.
 *
 * Enabling a source rather than cloning monsters: `library_monsters` is shared
 * content that every account can already read, so a row in
 * `campaign_enabled_sources` is the whole grant — no copying, and nothing owned
 * by the fixture that could drift from the real thing.
 *
 * The slug is looked up rather than hardcoded, because which sources are seeded
 * locally depends on whichever `seed.sql` dump the machine has.
 */
function ensureFixtureBestiary(dbUrl: string, ownerId: string): number {
  const campaignId = fixtureCampaign(dbUrl, ownerId)?.id;
  if (!campaignId || !fixturePlays5e(dbUrl, campaignId, "bestiary")) return 0;

  // Guarded on creatures rather than on rows, because those are not the same
  // question: a campaign can have several sources enabled and still show an
  // empty bestiary, which is the state this was written for. Whichever seed.sql
  // a machine has covers only some slugs, so an enabled source whose monsters
  // were never seeded locally contributes nothing and reads as "no monsters".
  const already = countFixtureMonsters(dbUrl, campaignId);
  if (already > 0) return already;

  // The source with the most creatures of the campaign's edition in it, so the
  // grid is worth looking at (the bestiary shows only that edition's rows).
  const slug = sql(
    dbUrl,
    `select source from public.library_monsters
      where ruleset = ${campaignEdition(campaignId)}
      group by source order by count(*) desc limit 1`,
  );
  if (!slug) return 0;

  sql(
    dbUrl,
    `insert into public.campaign_enabled_sources (campaign_id, source_slug, source_title)
     select ${quote(campaignId)}, ${quote(slug)}, coalesce(max(cs.title), ${quote(slug)})
       from public.content_sources cs where cs.key = ${quote(slug)}
     on conflict do nothing;`,
  );

  return countFixtureMonsters(dbUrl, campaignId);
}

function countFixtureMonsters(dbUrl: string, campaignId: string): number {
  return Number(
    sql(
      dbUrl,
      `select count(*) from public.library_monsters m
        where m.ruleset = ${campaignEdition(campaignId)}
          and m.source in (
          select source_slug from public.campaign_enabled_sources
           where campaign_id = ${quote(campaignId)}
        )`,
    ),
  );
}

/**
 * Whether the fixture campaign plays a 5e system. A clone is always made from
 * one, but a fixture campaign left by an earlier run (or renamed by hand) may be
 * Generic, which has no edition to build a party or a bestiary in (#934); that
 * step is skipped rather than stopping the script before the player fixture.
 */
function fixturePlays5e(dbUrl: string, campaignId: string, step: string): boolean {
  const is5e = sql(
    dbUrl,
    `select private.game_system_is_5e(game_system) from public.campaigns where id = ${quote(campaignId)}`,
  ) === "t";
  if (!is5e) console.log(`  fixture campaign plays no 5e system: no ${step} to seed`);
  return is5e;
}

/** A SQL expression for the 5e edition the campaign plays. */
function campaignEdition(campaignId: string): string {
  return `(select private.game_system_edition(game_system) from public.campaigns where id = ${quote(campaignId)})`;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
