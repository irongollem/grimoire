/**
 * Fills the local fixture campaign with the entity types `cloneRichestCampaign`
 * does not carry: notes, factions, pantheons, deities and items.
 *
 * ## Why it exists
 *
 * Without these, six list views render their empty state on the one account we
 * are told to use for anything RLS-scoped — so "look at the running app before
 * calling UI work done" and "sign in as the fixture, not the admin" contradict
 * each other, and the way out of that contradiction is the admin account, which
 * is the fixture that hid #736. Reveal work on note cards and faction rows had
 * to hand-insert rows with `psql` twice before this existed.
 *
 * ## Why synthetic rather than cloned
 *
 * Same reason `ensureFixtureParty` gives: these tables carry FKs — a note's
 * linked calendar event, a deity's pantheon, an item's bundle contents — that a
 * clone would have to remap, and a dangling reference fails the insert outright.
 *
 * ## Two things that are easy to get wrong here
 *
 * **Counts sit under the free-tier caps on purpose.** `plans.quotas` allows 10
 * notes, 5 factions, 5 deities and 3 pantheons; over the cap the app renders
 * locked, blurred cards, which is the single state that makes a fixture useless
 * for looking at anything. Each set leaves a slot or two spare so the fixture
 * can still create one by hand. Items are not quota'd.
 *
 * **Every set spreads the audience (`player_visible_to` on notes, the audience value on the world tables) across all three reveal states.** With
 * every row in one state you cannot see whether the states are distinguishable
 * from each other — and that was the actual defect behind the reveal-control
 * fix, where the "shared" chip rendered as an unreadable smear on a light theme
 * and no amount of looking at hidden-only rows would have shown it.
 */
import { markdownToTiptap } from "./tiptap.ts";
import { quote, sql } from "./dev-db.ts";
import { fixtureCampaign } from "./dev-fixture-campaign.ts";

/** How many rows of each kind the fixture ended up with, for the CLI summary. */
export type FixtureContentCounts = Record<string, number>;

export function ensureFixtureContent(dbUrl: string, ownerId: string): FixtureContentCounts {
  const campaignId = fixtureCampaign(dbUrl, ownerId)?.id;
  if (!campaignId) return {};

  const owner = quote(ownerId);
  const campaign = quote(campaignId);
  const partyIds = sql(
    dbUrl,
    `select id from public.party_members where campaign_id = ${campaign} order by sort_order`,
  )
    .split("\n")
    .filter(Boolean);
  // Notes still hold a `player_visible_to` list; the world tables hold the audience value (#1292 PR 6b).
  const [hidden, some, all] = revealSpread(partyIds);
  const [hiddenAudience, someAudience, allAudience] = audienceSpread(partyIds);

  const seed = (table: string, statement: string) =>
    seedIfEmpty(dbUrl, table, campaignId, statement);

  const seedMembership = (table: string, statement: string) =>
    seedMembershipIfEmpty(dbUrl, table, campaignId, statement);

  // A session note links to its session, so the log goes in first. Session 6 has
  // no note yet, which is what the Sessions page and the note editor's session
  // picker show as "no notes yet".
  const sessionOf = (number: number) =>
    `(select id from public.campaign_sessions where campaign_id = ${campaign} and number = ${number} order by created_at limit 1)`;

  return {
    campaign_sessions: seed(
      "campaign_sessions",
      `insert into public.campaign_sessions (user_id, campaign_id, number, title, played_on)
       values
         (${owner}, ${campaign}, 3, 'A Crack in the Candy-Glass', '2026-09-13'),
         (${owner}, ${campaign}, 4, 'The Sticky Pursuit of Crumbkin', '2026-09-20'),
         (${owner}, ${campaign}, 5, 'What the Syrup-Warden Would Not Say', '2026-09-27'),
         (${owner}, ${campaign}, 6, 'The Road to Toffee Bridge', '2026-10-04');`,
    ),

    notes: seed(
      "notes",
      `insert into public.notes
         (user_id, campaign_id, title, content, tags, session_id, player_visible_to)
       values
         (${owner}, ${campaign}, 'A Crack in the Candy-Glass',
          ${prose("The party reached the market wanting warmth and answers, and got a cracked pane and a missing spoon instead.")},
          '{mystery,market}', ${sessionOf(3)}, ${all}),
         (${owner}, ${campaign}, 'The Sticky Pursuit of Crumbkin',
          ${prose("Footprints in spilled treacle led out past the last lamp. Whatever made them was not walking on two legs the whole way.")},
          '{chase}', ${sessionOf(4)}, ${some}),
         (${owner}, ${campaign}, 'What the Syrup-Warden Would Not Say',
          ${prose("She answered every question put to her, and not one that mattered.")},
          '{politics}', ${sessionOf(5)}, ${hidden}),
         (${owner}, ${campaign}, 'The Marmalade Tide and Who Profits By It',
          ${prose("Someone is selling jar lids at four times last season's price, and it is not a Guild warden.")},
          '{economy,marmalade}', null, ${some}),
         (${owner}, ${campaign}, 'Burnt Sugar, and What It Does to People',
          ${prose("Dark glaze that takes a spell and gives it back bitter. The drifters will not carry it uncooled.")},
          '{glaze}', null, ${all}),
         (${owner}, ${campaign}, 'The Sugar Moth: DM only',
          ${prose("The Sugar Moth is not the villain of this campaign. The people deciding who gets the last jar are.")},
          '{spoilers}', null, ${hidden});`,
    ),

    factions: seed(
      "factions",
      `insert into public.factions (user_id, campaign_id, name, faction_type, tags, audience, audience_members)
       values
         (${owner}, ${campaign}, 'Board of Syrup-Wardens', 'Government', '{political,civic,"sugar city"}', ${allAudience}),
         (${owner}, ${campaign}, 'The Sweet-Tooth Syndicate', 'Criminal', '{"thieves guild",market}', ${someAudience}),
         (${owner}, ${campaign}, 'Pastille Drifters', 'Tribe', '{nomads,spice-flats}', ${someAudience}),
         (${owner}, ${campaign}, 'Order of the Bitter Almond', 'Cult', '{almond,secretive}', ${hiddenAudience});`,
    ),

    /**
     * The world web's actual subject (#1084): free ties between the people, the party and the factions.
     *
     * Without these the fixture's eight NPCs are eight unconnected nodes, and a
     * force layout with nothing to pull on spreads them past the edges of the
     * viewport, so the web reviewed on the mandated account showed an empty
     * canvas and read as broken when it was merely empty.
     *
     * Paired by row number for the same reason the memberships below are: the
     * NPCs are cloned from whichever campaign is richest on this machine, so
     * their names cannot be known here.
     *
     * The types are spread across the catalogue's families (bond, enmity, hierarchy) rather than
     * repeating one, because they map to distinct colours and a single-type web cannot show whether
     * those colours are distinguishable. The PC ties carry what that player reads (`told`) and are
     * revealed to that character; the faction stance is the one tie that is not about a person.
     * One statement, one table: the seed is skipped once the campaign has any link.
     */
    "world links": seed(
      "world_links",
      `with n as (
         select id, row_number() over (order by name) rn
           from public.npcs where campaign_id = ${campaign}
       ), p as (
         select id, row_number() over (order by sort_order) rn
           from public.party_members where campaign_id = ${campaign}
       ), f as (
         select id, row_number() over (order by name) rn
           from public.factions where campaign_id = ${campaign}
       ), m(a, b, type) as (
         values (1, 2, 'chosen_family'), (1, 3, 'rival'), (4, 2, 'mentor_of'),
                (4, 5, 'mentor_of'), (3, 6, 'enemy'), (5, 6, 'ally'),
                (6, 7, 'contact'), (7, 8, 'former_ally'), (2, 8, 'lover')
       ), bonds as (
         insert into public.world_links
           (user_id, campaign_id, from_kind, from_npc_id, to_kind, to_npc_id, type)
         select ${owner}, ${campaign}, 'npc', a.id, 'npc', b.id, m.type
           from m join n a on a.rn = m.a join n b on b.rn = m.b
         returning 1
       ), pc(nrn, prn, type, told) as (
         values (1, 1, 'ally', 'Vouched for us at the gate.'),
                (3, 2, 'enemy', 'Blames her for the fire, and is not wrong.'),
                (5, 3, 'contact', 'Sells information, and to whoever asks.')
       ), pcs as (
         insert into public.world_links
           (user_id, campaign_id, from_kind, from_npc_id, to_kind, to_party_member_id, type, told, audience, audience_members)
         select ${owner}, ${campaign}, 'npc', n.id, 'party_member', p.id, pc.type, pc.told, 'members', array[p.id]
           from pc join n on n.rn = pc.nrn join p on p.rn = pc.prn
         returning 1
       )
       insert into public.world_links
         (user_id, campaign_id, from_kind, from_faction_id, to_kind, to_faction_id, type, note)
       select ${owner}, ${campaign}, 'faction', a.id, 'faction', b.id, 'rival', 'Compete over the same tithes.'
         from f a join f b on a.rn = 1 and b.rn = 2;`,
    ),

    /**
     * A small family for the Lineage tab and the family tree (#1083): a married couple, two children,
     * one child married, and a PC who is also their child. Kin is not a free tie, so it lives in kin_links.
     * Paired by row number like the links above.
     */
    "family tree": seed(
      "kin_links",
      `with n as (
         select id, row_number() over (order by name) rn
           from public.npcs where campaign_id = ${campaign}
       ), p as (
         select id, row_number() over (order by sort_order) rn
           from public.party_members where campaign_id = ${campaign}
       ), npc_m(a, b, kind, role) as (
         values (1, 2, 'spouse', null), (1, 3, 'parent', 'father'), (2, 3, 'parent', 'mother'),
                (1, 7, 'parent', 'father'), (2, 7, 'parent', 'mother'), (3, 5, 'spouse', null)
       ), ins_npc as (
         insert into public.kin_links
           (user_id, campaign_id, from_npc_id, to_npc_id, kind, parent_role)
         select ${owner}, ${campaign}, a.id, b.id, m.kind, m.role
           from npc_m m join n a on a.rn = m.a join n b on b.rn = m.b
         returning 1
       )
       insert into public.kin_links
         (user_id, campaign_id, from_npc_id, to_party_member_id, kind, parent_role)
       select ${owner}, ${campaign}, n.id, p.id, 'parent', m.role
         from (values (1, 1, 'father'), (2, 1, 'mother')) as m(nrn, prn, role)
         join n on n.rn = m.nrn join p on p.rn = m.prn;`,
    ),

    /**
     * Who belongs to what. Without these the four factions above are empty
     * shells: the relationship web's membership badges, every faction sheet's
     * Members section and the NPC sheet's Factions section all render their
     * empty state on the one account we are told to use for anything
     * RLS-scoped.
     *
     * Joined by row number rather than by name, because the NPCs are *cloned*
     * from whichever campaign happens to be richest on this machine — their
     * names are not knowable here, and hardcoding any would seed nothing on
     * someone else's dump.
     *
     * The mapping is shaped to put every display state on screen at once, which
     * a realistic-looking one would not: NPC 1 is in all four factions, so the
     * badge cap and its "+N" overflow both render; and the statuses spread
     * across Active / Retired / Expelled so a former tie — drawn faded, not
     * dropped — is visible beside a current one.
     */
    "faction memberships": seedMembership(
      "faction_npcs",
      `with f as (
         select id, row_number() over (order by name) rn
           from public.factions where campaign_id = ${campaign}
       ), n as (
         select id, row_number() over (order by name) rn
           from public.npcs where campaign_id = ${campaign}
       ), m(frn, nrn, role, status) as (
         values (1, 1, 'Leader', 'Active'), (1, 2, 'Officer', 'Active'),
                (1, 3, 'Member', 'Active'),
                (2, 1, 'Agent', 'Expelled'), (2, 4, 'Initiate', 'Active'),
                (3, 1, 'Associate', 'Retired'), (3, 5, 'Member', 'Active'),
                (4, 1, 'Informant', 'Active'), (4, 6, 'Enforcer', 'Active')
       )
       insert into public.faction_npcs (user_id, faction_id, npc_id, role, status)
       select ${owner}, f.id, n.id, m.role, m.status
         from m join f on f.rn = m.frn join n on n.rn = m.nrn;`,
    ),

    /** The party's own ties, so PC nodes carry badges too. */
    "party faction ties": seedMembership(
      "faction_party_members",
      `with f as (
         select id, row_number() over (order by name) rn
           from public.factions where campaign_id = ${campaign}
       ), p as (
         select id, row_number() over (order by sort_order) rn
           from public.party_members where campaign_id = ${campaign}
       ), m(frn, prn, role, status) as (
         values (1, 1, 'Associate', 'Active'), (3, 2, 'Member', 'Active'),
                (4, 2, 'Informant', 'Defected')
       )
       insert into public.faction_party_members (user_id, faction_id, party_member_id, role, status)
       select ${owner}, f.id, p.id, m.role, m.status
         from m join f on f.rn = m.frn join p on p.rn = m.prn;`,
    ),

    pantheons: seed(
      "pantheons",
      `insert into public.pantheons (user_id, campaign_id, name, tags, audience, audience_members)
       values
         (${owner}, ${campaign}, 'Powers of the Pastille Drifters', '{tribal,shamanic}', ${allAudience}),
         (${owner}, ${campaign}, 'The Bitter Almond and Its Kin', '{bitter,almond}', ${hiddenAudience});`,
    ),

    deities: seed(
      "deities",
      `insert into public.deities
         (user_id, campaign_id, name, titles, alignment, domains, tags, audience, audience_members)
       values
         (${owner}, ${campaign}, 'Lumen Lollop', 'Keeper of the Yellow Lamp', 'Lawful Neutral',
          '{Life,Light}', '{lamp,law}', ${allAudience}),
         (${owner}, ${campaign}, 'Brandysnap', 'Lord of the Brittle Charge', 'Chaotic Neutral',
          '{War}', '{battle}', ${someAudience}),
         (${owner}, ${campaign}, 'Mother Bitterglaze', 'The Burnt-Sugar Queen', 'Neutral Evil',
          '{Nature,Tempest}', '{glaze}', ${hiddenAudience}),
         (${owner}, ${campaign}, 'Old Rockcandy', 'Lord of the Slow Crystals', 'Lawful Neutral',
          '{Nature}', '{crystal,sleeping}', ${hiddenAudience});`,
    ),

    // Not quota'd, but the item card carries a rarity badge and a quick-stat
    // line, so the set spreads rarities and gives damage / AC / charges a row
    // each — six mundane statless items make the card look like it has a bug.
    items: seed(
      "items",
      `insert into public.items
         (user_id, campaign_id, name, item_type, rarity, tags, damage_rolls, armor_class, charges)
       values
         (${owner}, ${campaign}, 'Peppermint Scimitar', 'weapon', 'legendary', '{scimitar,mint}',
          '[{"dice":"1d6","type":"slashing"}]'::jsonb, null, null),
         (${owner}, ${campaign}, 'Gingerbread Plate', 'armor', 'very_rare', '{heavy,spiced}',
          null, 18, null),
         (${owner}, ${campaign}, 'Wand of Spun Sugar', 'wand', 'very_rare', '{arcane,sticky}',
          null, null, 7),
         (${owner}, ${campaign}, 'Burnt-Sugar Shard', 'crafting_material', 'rare', '{glaze,cursed}',
          null, null, 3),
         (${owner}, ${campaign}, 'Draught of Bravery', 'potion', 'rare', '{consumable}',
          null, null, null),
         (${owner}, ${campaign}, 'Ring of the Warm Oven', 'ring', 'uncommon', '{attunement}',
          null, null, null);`,
    ),
  };
}

/**
 * Runs `insertStatement` only when the fixture's campaign has none of `table`
 * yet, and returns the resulting count either way.
 *
 * Guarded per table rather than once for the lot, so a fixture that predates one
 * of these sets picks up only what it is missing. That is the trap
 * `ensureFixtureParty` documents: a guard on the wrong question means an
 * addition only ever reaches a fixture created after it was written, which is
 * precisely the fixture nobody has.
 */
/**
 * The join-table variant.
 *
 * `faction_npcs` and `faction_party_members` carry no `campaign_id` of their
 * own — a membership is scoped by the faction it points at — so the emptiness
 * guard has to reach through that FK. Passing them to `seedIfEmpty` does not
 * fail loudly either; it fails with "column campaign_id does not exist", which
 * reads like a schema problem rather than the wrong guard.
 */
function seedMembershipIfEmpty(
  dbUrl: string,
  table: string,
  campaignId: string,
  insertStatement: string,
): number {
  const count = () =>
    Number(
      sql(
        dbUrl,
        `select count(*) from public.${table} t
           join public.factions f on f.id = t.faction_id
          where f.campaign_id = ${quote(campaignId)}`,
      ),
    );
  if (count() === 0) sql(dbUrl, insertStatement);
  return count();
}

function seedIfEmpty(
  dbUrl: string,
  table: string,
  campaignId: string,
  insertStatement: string,
): number {
  const count = () =>
    Number(
      sql(dbUrl, `select count(*) from public.${table} where campaign_id = ${quote(campaignId)}`),
    );
  if (count() === 0) sql(dbUrl, insertStatement);
  return count();
}

/**
 * The three `player_visible_to` literals a note set cycles through: nobody, one
 * player, the whole party.
 *
 * Degrades to all-hidden when the campaign has no party, which cannot happen
 * after `ensureFixtureParty` but keeps this honest if called on its own.
 */
function revealSpread(partyIds: readonly string[]): [string, string, string] {
  const none = "'{}'::uuid[]";
  if (!partyIds.length) return [none, none, none];
  return [
    none,
    `array[${quote(partyIds[0])}]::uuid[]`,
    `array[${partyIds.map(quote).join(",")}]::uuid[]`,
  ];
}

/**
 * The same three states as the audience value the world tables hold, as the SQL for the `audience, audience_members`
 * pair: nobody, one named player, the party itself (stored as `party`, never as a list of today's party).
 */
function audienceSpread(partyIds: readonly string[]): [string, string, string] {
  const nobody = "'nobody', '{}'::uuid[]";
  if (!partyIds.length) return [nobody, nobody, nobody];
  return [nobody, `'members', array[${quote(partyIds[0])}]::uuid[]`, "'party', '{}'::uuid[]"];
}

/**
 * A note's `content` column holds tiptap JSON, not HTML and not plain text.
 * `extractTiptapText` renders an HTML string verbatim — tags and all — into the
 * card preview, which looks exactly like a rendering bug and was one during the
 * first pass at this.
 *
 * Goes through the importers' own `markdownToTiptap` rather than hand-building a
 * doc node, so fixture rows are byte-aligned with what `RichTextEditor` writes
 * (`TIPTAP_DOC_ATTRS` included) instead of a second, subtly different shape.
 */
function prose(text: string): string {
  const doc = markdownToTiptap(text);
  if (!doc) throw new Error("Fixture note text must not be empty");
  return quote(doc);
}
