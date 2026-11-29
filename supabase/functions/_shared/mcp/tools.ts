// Transport-agnostic tool layer for the Grimoire MCP server.
//
// `listTools()` returns MCP tool definitions; `callTool(ctx, name, args)` runs one
// and returns plain data (the transport wraps it as MCP content). All queries go
// through `ctx.supabase`, a client carrying the DM's OAuth JWT, so RLS does the
// tenant scoping — this layer never filters by user_id itself.
//
// Kept deliberately transport-agnostic so a future in-app agent can reuse it.

import type { SupabaseClient } from "@supabase/supabase-js";
import { base64FromBytes } from "../base64.ts";
import {
  CREATABLE_TYPES,
  describeCreatableFields,
  describeImageFields,
  ENTITY_REGISTRY,
  ENTITY_TYPES,
  fullColumns,
  IMAGE_WHICH_VALUES,
  IMAGEABLE_TYPES,
  listColumns,
} from "./registry.ts";
import type { CreateStepName, EntityDef, FieldDef } from "./registry.ts";
import { isSafeStorageUrl } from "../storage-url.ts";
import { edgeErrorMessage } from "../edgeError.ts";
import { isCampaignDm } from "../campaignAccess.ts";
import { performServerRoll } from "../serverRoll.ts";
import { UUID_RE } from "../uuid.ts";
import { loadWorldBlock } from "../worldBlockLoad.ts";
import { classLabel, type ClassLabelRow } from "../../../../src/lib/party/classLabel.ts";
export interface ToolContext {
  supabase: SupabaseClient;
  /** The authenticated DM's user id (from the validated JWT). */
  userId: string;
  /** The account's email, as Supabase Auth reports it. Absent for an account
   *  without one; `whoami` reports that as null rather than guessing. */
  email: string | undefined;
  /**
   * A service-role client, made on first use, for the one write a caller's RLS
   * can never make: a roll's `server_rolled` stamp (#1204). Only `roll` uses it.
   */
  serviceClient: () => SupabaseClient;
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/**
 * MCP content blocks a tool can return directly (text, inline image or audio).
 * Most tools return plain data that the transport JSON-stringifies into a text
 * block; `get_image` and `get_audio` return this shape so the transport emits a
 * real media block instead. `isMcpContentResult` lets the transport tell them apart.
 */
export type McpContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "audio"; data: string; mimeType: string };

export interface McpContentResult {
  _mcpContent: McpContent[];
}

export function isMcpContentResult(x: unknown): x is McpContentResult {
  return (
    typeof x === "object" &&
    x !== null &&
    Array.isArray((x as { _mcpContent?: unknown })._mcpContent)
  );
}

const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;
const SEARCH_PER_TYPE = 8;

function clampLimit(n: unknown, fallback = DEFAULT_LIMIT): number {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.floor(n) : fallback;
  return Math.max(1, Math.min(MAX_LIMIT, v));
}

function resolveDef(type: unknown): EntityDef {
  const key = String(type ?? "").toLowerCase().trim();
  const def = ENTITY_REGISTRY[key];
  if (!def) {
    throw new Error(
      `Unknown entity type "${type}". Valid types: ${ENTITY_TYPES.join(", ")}.`,
    );
  }
  return def;
}

// PostgREST `.or()` filters use `,` `(` `)` as syntax and `*` as the ilike
// wildcard, so strip those (plus `%`/`\`/quotes/`:`) from user input before
// interpolating, then wrap the cleaned term in `*…*`.
function sanitizeQuery(q: unknown): string {
  return String(q ?? "")
    .replace(/[,()*%\\":]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}


/** Coerce + validate a single field value against its declared type. */
function coerceField(name: string, f: FieldDef, raw: unknown): unknown {
  switch (f.type) {
    case "text": {
      if (typeof raw !== "string") throw new Error(`Field "${name}" must be a string.`);
      return raw.trim();
    }
    case "uuid": {
      if (typeof raw !== "string") throw new Error(`Field "${name}" must be a UUID string.`);
      const v = raw.trim();
      // Blank is treated as absence upstream, so anything reaching here must be a real UUID.
      if (!UUID_RE.test(v)) throw new Error(`Field "${name}" must be a valid UUID.`);
      return v;
    }
    case "enum": {
      const v = typeof raw === "string" ? raw.trim() : raw;
      if (typeof v !== "string" || !f.values?.includes(v)) {
        throw new Error(`Field "${name}" must be one of: ${f.values?.join(", ")}.`);
      }
      return v;
    }
    case "number": {
      // Reject blank strings (Number("") and Number("  ") are 0, not absence).
      if (typeof raw === "string" && raw.trim() === "") throw new Error(`Field "${name}" must be a number.`);
      const n = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(n)) throw new Error(`Field "${name}" must be a number.`);
      // Mirrors the column's CHECK constraint, so an out-of-range value comes
      // back as a sentence the agent can act on rather than a raw Postgres
      // constraint-violation string.
      if (f.min !== undefined && n < f.min) throw new Error(`Field "${name}" must be at least ${f.min}.`);
      if (f.max !== undefined && n > f.max) throw new Error(`Field "${name}" must be at most ${f.max}.`);
      return n;
    }
    case "boolean": {
      if (typeof raw !== "boolean") throw new Error(`Field "${name}" must be true or false.`);
      return raw;
    }
    case "text[]": {
      if (!Array.isArray(raw) || raw.some((x) => typeof x !== "string")) {
        throw new Error(`Field "${name}" must be an array of strings.`);
      }
      return (raw as string[]).map((x) => x.trim());
    }
    case "uuid[]": {
      if (!Array.isArray(raw) || raw.some((x) => typeof x !== "string")) {
        throw new Error(`Field "${name}" must be an array of UUID strings.`);
      }
      return (raw as string[]).map((x) => {
        const v = x.trim();
        if (!UUID_RE.test(v)) throw new Error(`Field "${name}" contains "${x}", which is not a valid UUID.`);
        return v;
      });
    }
    case "json": {
      // Objects and arrays only. A bare scalar would be valid JSON but never the
      // shape any of these columns holds, and a JSON *string* is the classic
      // near-miss — an agent stringifying the payload it meant to send.
      if (typeof raw === "string") {
        throw new Error(
          `Field "${name}" must be a JSON object/array, not a string — send the value itself, shaped ${f.shape ?? "as documented"}.`,
        );
      }
      if (raw === null || typeof raw !== "object") {
        throw new Error(`Field "${name}" must be a JSON object/array shaped ${f.shape ?? "as documented"}.`);
      }
      const problem = f.check?.(raw);
      if (problem) throw new Error(`Field "${name}": ${problem}`);
      return f.transform ? f.transform(raw) : raw;
    }
  }
}

/**
 * Whitelist + validate caller-supplied fields against the entity's `create`
 * block. Unknown fields are rejected (catches typos and any attempt to write
 * `user_id`/`id`/timestamps, which are never declared). On create, all required
 * fields must be present; on update, at least one field must be given.
 */
export function validateFields(def: EntityDef, input: unknown, opts: { partial: boolean }): Record<string, unknown> {
  const create = def.create;
  if (!create) {
    throw new Error(`Type "${def.type}" is read-only. Creatable types: ${CREATABLE_TYPES.join(", ")}.`);
  }
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("`fields` must be an object.");
  }

  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (raw === undefined || raw === null) continue; // absence = keep default / leave unchanged
    const refusal = def.refusedFields?.[opts.partial ? "update" : "create"]?.[key];
    if (refusal) throw new Error(refusal);
    const fdef = create.fields[key];
    if (!fdef) {
      throw new Error(`Unknown field "${key}" for type "${def.type}". Allowed: ${Object.keys(create.fields).join(", ")}.`);
    }
    // A blank/whitespace string means "not provided" for every type except free
    // text — so an empty uuid/number/enum is dropped (kept null/default) rather
    // than coerced to "" / 0 or sent on to fail as a raw DB cast error.
    if (typeof raw === "string" && raw.trim() === "" && fdef.type !== "text") continue;
    out[key] = coerceField(key, fdef, raw);
  }

  if (opts.partial) {
    if (Object.keys(out).length === 0) throw new Error("`fields` must contain at least one field to update.");
  } else {
    const missing = Object.entries(create.fields)
      .filter(([name, f]) => f.required && (out[name] === undefined || out[name] === ""))
      .map(([name]) => name);
    if (missing.length) throw new Error(`Missing required field(s) for ${def.label}: ${missing.join(", ")}.`);
  }
  return out;
}

/**
 * Pick the storage-URL column for a `get_image` request. `which` defaults to the
 * entity's first declared image. Rejects entities with no art and unknown
 * selectors with a list of the valid options. Pure — no I/O — so it's unit-tested
 * directly while the fetch/encode path stays an integration concern.
 */
export function resolveImageColumn(def: EntityDef, which: unknown): { which: string; column: string } {
  const fields = def.imageFields;
  if (!fields) {
    throw new Error(`Type "${def.type}" has no images. Imageable types: ${IMAGEABLE_TYPES.join(", ")}.`);
  }
  const keys = Object.keys(fields);
  const requested = which === undefined || which === null || which === ""
    ? keys[0]
    : String(which).toLowerCase().trim();
  const column = fields[requested];
  if (!column) {
    throw new Error(`Unknown image "${requested}" for ${def.label}. Available: ${keys.join(", ")}.`);
  }
  return { which: requested, column };
}

/**
 * Translate a Supabase write error into a user-facing message. The free-tier
 * quota triggers raise `quota_exceeded`; enrich that with the actual limit via
 * `check_quota` (which counts the caller's own rows) so the AI can relay it.
 */
async function writeError(ctx: ToolContext, error: { message?: string }, def: EntityDef): Promise<Error> {
  const msg = typeof error?.message === "string" ? error.message : "";
  if (msg.includes("quota_exceeded")) {
    try {
      const { data } = await ctx.supabase.rpc("check_quota", { resource_type: def.table });
      const limit = (data as { limit?: number } | null)?.limit;
      if (typeof limit === "number" && limit >= 0) {
        return new Error(
          `Free-tier limit reached (${limit}) for ${def.label} content. Upgrade to Pro for unlimited, or delete some first.`,
        );
      }
    } catch { /* fall through to the generic message */ }
    return new Error(`Free-tier limit reached for ${def.label} content. Upgrade to Pro for unlimited.`);
  }
  return new Error(msg || "Write failed.");
}

/** Normalize a raw row into a compact hit with a uniform `name` key. */
/**
 * Columns are chosen at runtime from the entity registry, so PostgREST cannot
 * infer a row shape from the `.select()` string. Rows are keyed lookups only.
 */
type EntityRow = Record<string, unknown>;

function toHit(def: EntityDef, row: EntityRow) {
  return {
    type: def.type,
    id: row.id,
    name: row[def.nameField] ?? null,
    summary: def.summaryFrom ? def.summaryFrom(row) : def.summaryField ? (row[def.summaryField] ?? null) : null,
    campaign_id: row.campaign_id ?? null,
  };
}

/** Read an optional `campaign_id` argument, rejecting anything that isn't a UUID. */
function campaignArg(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const v = raw.trim();
  if (!UUID_RE.test(v)) throw new Error("`campaign_id` must be a valid UUID.");
  return v;
}

/**
 * The minimal slice of a PostgREST query builder the campaign filter needs.
 * Structural rather than imported so this stays a pure, unit-testable function
 * instead of dragging the full generic builder type through.
 */
interface CampaignFilterable<T> {
  eq(column: string, value: string): T;
  or(filters: string): T;
}

/**
 * Narrow a query to one campaign, honouring what `campaign_id` means for the
 * table (see `campaignScope` in the registry). On a "shared" library table NULL
 * means "available in every campaign", so an equality match would hide the DM's
 * entire general catalogue from a campaign-scoped question — those tables get
 * `is null OR eq` instead.
 *
 * `campaignId` is interpolated into a PostgREST filter string here, where `,`
 * and `)` are syntax, so it MUST already be UUID-validated by `campaignArg`.
 */
export function applyCampaignFilter<T extends CampaignFilterable<T>>(
  query: T,
  def: EntityDef,
  campaignId: string,
): T {
  return def.campaignScope === "shared"
    ? query.or(`campaign_id.is.null,campaign_id.eq.${campaignId}`)
    : query.eq("campaign_id", campaignId);
}

export function listTools(): ToolDef[] {
  const typeEnum = { type: "string", enum: ENTITY_TYPES };
  const creatableEnum = { type: "string", enum: CREATABLE_TYPES };
  // `list` and `search` take the same argument and must explain it the same way.
  const campaignIdArg = {
    type: "string",
    description:
      "Narrow to one campaign. Types whose rows belong to a campaign (npc, quest, party_member, …) are matched exactly; " +
      "the shared library types (item, monster, spell, trap, rule) also keep their general-catalogue rows, which are the " +
      "ones available in every campaign.",
  };
  return [
    {
      name: "whoami",
      description:
        "Which Grimoire account this connection is signed in as (id, email), and the campaigns it runs as DM and plays in. " +
        "Call this when every other tool comes back empty: the usual cause is a connection authorized with the wrong account.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    {
      name: "roll",
      description:
        "Roll dice on the Grimoire server and post the result to the campaign's chat log, stamped as rolled by Grimoire. " +
        "Use this for every roll: never state a number you did not get from this tool. " +
        "The server rolls with the campaign's own rules (5e criticals, advantage and disadvantage on a d20) and returns the total, " +
        "the faces and the label. A DM can set `hidden` to roll for the DM's eyes alone (a critical is always shown to the table).",
      inputSchema: {
        type: "object",
        properties: {
          campaign_id: { type: "string", description: "The campaign to roll in." },
          expression: { type: "string", description: "Dice notation, e.g. \"1d20+5\" or \"2d6+3\". At most 100 dice, modifier within +/-1000." },
          mode: { type: "string", description: "A roll option the campaign's rules offer, e.g. \"advantage\" or \"disadvantage\" for a d20. Omit for a normal roll." },
          label: { type: "string", description: "What the roll is for, shown in the chat (e.g. \"Goblin shortbow attack\"). At most 80 characters." },
          hidden: { type: "boolean", description: "DM only: roll where only the DM can see it." },
        },
        required: ["campaign_id", "expression"],
        additionalProperties: false,
      },
    },
    {
      name: "list_campaigns",
      description:
        "List the DM's campaigns (id, name, and the world's name). Use this first to find a campaign_id to scope other calls to.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    {
      name: "search",
      description:
        "Full-text-ish search across the DM's content by name and key text fields (a character is also found by its class or subclass). Returns lightweight hits (type, id, name, summary). Use `get` to fetch full details for a hit. Optionally restrict to certain types or a campaign.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Text to search for (matched against names and descriptions)." },
          types: { type: "array", items: typeEnum, description: "Limit to these entity types. Omit to search all." },
          campaign_id: campaignIdArg,
          limit: { type: "number", description: `Max hits per type (1-${MAX_LIMIT}, default ${SEARCH_PER_TYPE}).` },
        },
        required: ["query"],
        additionalProperties: false,
      },
    },
    {
      name: "get",
      description:
        "Fetch the full record for a single entity by type and id — including stat blocks and all details. Use after `search`/`list`.",
      inputSchema: {
        type: "object",
        properties: {
          type: typeEnum,
          id: { type: "string", description: "The entity's id (UUID)." },
        },
        required: ["type", "id"],
        additionalProperties: false,
      },
    },
    {
      name: "get_image",
      description:
        "Fetch an entity's image as an inline image you can actually view. `get` only returns the storage URL, which the agent sandbox usually can't load; this returns the image bytes through the MCP channel instead. Provide `type`, `id`, and optionally `which` (defaults to the entity's primary image). Available images per type:\n" +
        describeImageFields(),
      inputSchema: {
        type: "object",
        properties: {
          type: { type: "string", enum: IMAGEABLE_TYPES },
          id: { type: "string", description: "The entity's id (UUID)." },
          which: {
            type: "string",
            enum: IMAGE_WHICH_VALUES,
            description: "Which image to fetch (defaults to the primary one for the type).",
          },
        },
        required: ["type", "id"],
        additionalProperties: false,
      },
    },
    {
      name: "list",
      description:
        "List entities of one type (most recently updated first). Returns lightweight rows; use `get` for full details. Optionally filter by campaign.",
      inputSchema: {
        type: "object",
        properties: {
          type: typeEnum,
          campaign_id: campaignIdArg,
          limit: { type: "number", description: `Max rows (1-${MAX_LIMIT}, default ${DEFAULT_LIMIT}).` },
        },
        required: ["type"],
        additionalProperties: false,
      },
    },
    {
      name: "create",
      description:
        "Create a new piece of the DM's content and return the created record. Provide `type` and a `fields` object. " +
        "The owner is set automatically — never pass user_id/id. Free-tier limits apply (some types are capped). " +
        "Images are never writable here; upload art in the app. " +
        "Omitting `campaign_id` on item/monster/spell/trap/rule files the row in the DM's general catalogue, visible from every campaign — " +
        "which is usually what you want when transcribing source material. " +
        "Writable fields per type (`*`=required, `[]`=string array, `[uuid]`=id array, `#`=number, `?`=boolean, `(a|b)`=enum, `{…}`=JSON shape):\n" +
        describeCreatableFields(),
      inputSchema: {
        type: "object",
        properties: {
          type: creatableEnum,
          fields: {
            type: "object",
            description: "Field values for the new entity (see the per-type list in this tool's description).",
            additionalProperties: true,
          },
        },
        required: ["type", "fields"],
        additionalProperties: false,
      },
    },
    {
      name: "update",
      description:
        "Update an existing entity by id and return the updated record. Provide `type`, `id`, and a partial `fields` object containing only what you want to change. Same writable fields as `create` (none required here), except that a character's `class`, `subclass` and `ruleset` cannot be changed. You can only update your own content.",
      inputSchema: {
        type: "object",
        properties: {
          type: creatableEnum,
          id: { type: "string", description: "The entity's id (UUID)." },
          fields: {
            type: "object",
            description: "The fields to change (partial — omit the rest).",
            additionalProperties: true,
          },
        },
        required: ["type", "id", "fields"],
        additionalProperties: false,
      },
    },
    {
      name: "campaign_overview",
      description:
        "A quick digest of one campaign: its world block (name, pitch, themes, voice, look, lines and veils, truths known to all), party members, active quests, and most recent notes. Good for a mid-session 'where are we' recap.",
      inputSchema: {
        type: "object",
        properties: {
          campaign_id: { type: "string", description: "The campaign to summarize." },
        },
        required: ["campaign_id"],
        additionalProperties: false,
      },
    },
    {
      name: "soundboard",
      description:
        "One campaign's soundboard: its pages, its playlists (music and ambient scenes, with their sounds in play order as " +
        "`track_sound_ids`), and every sound on it (name, category, source, tags, artist, attribution, URL). " +
        "Use `get_audio` with a sound's id to fetch the audio itself.",
      inputSchema: {
        type: "object",
        properties: {
          campaign_id: { type: "string", description: "The campaign whose soundboard to read." },
        },
        required: ["campaign_id"],
        additionalProperties: false,
      },
    },
    {
      name: "get_audio",
      description:
        "Fetch a soundboard sound's audio as an inline audio block, the way `get_image` fetches art. Works for uploaded, " +
        `AI-generated and Grimoire-library sounds up to ${MAX_INLINE_AUDIO_BYTES / 1024 / 1024} MB. Spotify tracks, Freesound ` +
        "previews and pasted URLs are hosted elsewhere, so those come back as a link instead.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "The sound's id (UUID), from `soundboard`." },
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
    {
      name: "voice_coach",
      description:
        "The NPC Voice Coach: 2-3 short lines the DM can read aloud in an NPC's voice, each taking a different tack " +
        "(forthcoming, evasive, turning the question back). Grounded in the NPC's personality, backstory and relationship to the " +
        "party, and in the campaign's setting. A disguised, unrevealed NPC speaks as their disguise. " +
        "Costs AI credits like the in-app button, and needs AI enabled on the NPC's campaign.",
      inputSchema: {
        type: "object",
        properties: {
          npc_id: { type: "string", description: "The NPC's id (UUID)." },
          situation: {
            type: "string",
            description: 'What the NPC is responding to, in a line, e.g. "The rogue asks where the missing shipment went."',
          },
        },
        required: ["npc_id", "situation"],
        additionalProperties: false,
      },
    },
  ];
}

export async function callTool(
  ctx: ToolContext,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "whoami":
      return whoami(ctx);
    case "roll":
      return roll(ctx, args);
    case "list_campaigns":
      return listCampaigns(ctx);
    case "search":
      return search(ctx, args);
    case "get":
      return get(ctx, args);
    case "get_image":
      return getImage(ctx, args);
    case "list":
      return list(ctx, args);
    case "create":
      return create(ctx, args);
    case "update":
      return update(ctx, args);
    case "campaign_overview":
      return campaignOverview(ctx, args);
    case "soundboard":
      return soundboard(ctx, args);
    case "get_audio":
      return getAudio(ctx, args);
    case "voice_coach":
      return voiceCoach(ctx, args);
    default:
      throw new Error(`Unknown tool "${name}".`);
  }
}

// Exists because an empty answer from every tool looks exactly like a broken
// server when the real cause is the OAuth consent: on 28 Sep 2026 the connector
// was re-authorized with a player account, and the DM's campaigns "vanished".
// Splitting by owner (not filtering: RLS already decides what is visible) is
// what tells a DM account from a player one at a glance.
async function whoami(ctx: ToolContext) {
  const { data, error } = await ctx.supabase
    .from("campaigns")
    .select("id, name, user_id")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  const pick = ({ id, name }: { id: string; name: string }) => ({ id, name });
  return {
    user_id: ctx.userId,
    email: ctx.email ?? null,
    campaigns_as_dm: data.filter((c) => c.user_id === ctx.userId).map(pick),
    campaigns_as_player: data.filter((c) => c.user_id !== ctx.userId).map(pick),
  };
}

/** The server rolls, posts the stamped row, and tells the model what came up (#1204). */
async function roll(ctx: ToolContext, args: Record<string, unknown>) {
  const { messageId, result, hidden } = await performServerRoll(
    {
      campaignId: args.campaign_id,
      expression: args.expression,
      mode: args.mode,
      label: args.label,
      hidden: args.hidden,
    },
    // Identity is the validated JWT's, never an argument.
    ctx.userId,
    {
      // Reads go through the caller's own RLS client: a campaign they cannot see is "not found".
      loadCampaign: async (id) => {
        const { data, error } = await ctx.supabase.from("campaigns").select("id, user_id, game_system").eq("id", id).maybeSingle();
        if (error) throw new Error(error.message);
        return data;
      },
      isMember: async (campaignId, userId) => {
        const { data: campaign, error: cErr } = await ctx.supabase.from("campaigns").select("user_id").eq("id", campaignId).maybeSingle();
        if (cErr) throw new Error(cErr.message);
        if (campaign?.user_id === userId) return true;
        const { data, error } = await ctx.supabase
          .from("campaign_members")
          .select("user_id")
          .eq("campaign_id", campaignId)
          .eq("user_id", userId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return data !== null;
      },
      isDm: async (campaignId, userId) => {
        const { data, error } = await ctx.supabase.from("campaigns").select("id, user_id").eq("id", campaignId).maybeSingle();
        if (error) throw new Error(error.message);
        return data !== null && (await isCampaignDm(ctx.supabase, data, userId));
      },
      speakerName: async (campaignId, userId) => {
        const { data: member, error: mErr } = await ctx.supabase
          .from("campaign_members")
          .select("display_name")
          .eq("campaign_id", campaignId)
          .eq("user_id", userId)
          .maybeSingle();
        if (mErr) throw new Error(mErr.message);
        const display = member?.display_name?.trim();
        if (display) return display;
        const { data: profile, error: pErr } = await ctx.supabase.from("profiles").select("username").eq("user_id", userId).maybeSingle();
        if (pErr) throw new Error(pErr.message);
        // Never the account's email: this name is shown to the whole table.
        return profile?.username?.trim() || "Unknown";
      },
      // Why this one write is not made under the caller's RLS: `server_rolled`
      // is what tells a roll the server made from one a member typed, so no
      // client may be able to write it, and the trigger in migration
      // 20261119121044 clears it on every authenticated or anon insert. Only a
      // service-role insert can set it. Everything above this line (who the
      // caller is, that they belong to the campaign, that only a DM rolls
      // hidden) was decided from the caller's own JWT and RLS reads.
      insertMessage: async (row) => {
        const { data, error } = await ctx.serviceClient().from("campaign_messages").insert(row).select("id").single();
        if (error) throw new Error(error.message);
        return data.id;
      },
    },
  );
  const faces = result.breakdown.filter((d) => !d.dropped).map((d) => d.val);
  const dropped = result.breakdown.filter((d) => d.dropped).map((d) => d.val);
  return {
    total: result.total,
    label: result.label,
    faces,
    dropped_faces: dropped,
    modifier: result.modifier,
    critical: result.isCrit,
    fumble: result.isFumble,
    hidden,
    message_id: messageId,
    summary:
      `${result.label} = ${result.total}` +
      ` (dice: ${faces.join(", ")}${dropped.length ? `; dropped: ${dropped.join(", ")}` : ""}; modifier ${result.modifier})` +
      (result.isCrit ? ", critical" : result.isFumble ? ", fumble" : ""),
  };
}

async function listCampaigns(ctx: ToolContext) {
  const { data, error } = await ctx.supabase
    .from("campaigns")
    .select("id, name, setting, description, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return { campaigns: data };
}

async function search(ctx: ToolContext, args: Record<string, unknown>) {
  const q = sanitizeQuery(args.query);
  if (!q) throw new Error("`query` must contain searchable text.");
  const pattern = `*${q}*`;
  const perType = clampLimit(args.limit, SEARCH_PER_TYPE);
  const campaignId = campaignArg(args.campaign_id);

  const requested = Array.isArray(args.types) && args.types.length
    ? (args.types as unknown[]).map(resolveDef)
    : ENTITY_TYPES.map((t) => ENTITY_REGISTRY[t]);

  const perQuery = await Promise.all(
    requested.map(async (def) => {
      const clauses = def.searchFields.map((f) => `${f}.ilike.${pattern}`);
      if (def.searchChildren) {
        const { table, parentColumn, fields } = def.searchChildren;
        // The parent's own campaign is joined in, so a campaign-scoped search only collects this campaign's matches.
        let childQuery = ctx.supabase
          .from(table)
          .select(`${parentColumn},parent:${def.table}!inner(campaign_id)`)
          .or(fields.map((f) => `${f}.ilike.${pattern}`).join(","));
        if (campaignId) childQuery = childQuery.eq("parent.campaign_id", campaignId);
        const child = await childQuery.limit(MAX_LIMIT * 4).overrideTypes<Record<string, unknown>[]>();
        if (child.error) return { type: def.type, error: child.error.message, hits: [] as unknown[] };
        const childRows = (child.data ?? []) as unknown as Record<string, unknown>[];
        const ids = [...new Set(childRows.map((r) => String(r[parentColumn])))].filter((id) => UUID_RE.test(id));
        if (ids.length) clauses.push(`id.in.(${ids.join(",")})`);
      }
      let query = ctx.supabase
        .from(def.table)
        .select(listColumns(def))
        .or(clauses.join(","))
        .limit(perType);
      // A second `.or()` is appended as its own `or=` param, and PostgREST ANDs
      // top-level params — so the campaign group narrows the text match rather
      // than widening it.
      if (campaignId) query = applyCampaignFilter(query, def, campaignId);
      const { data, error } = await query.overrideTypes<EntityRow[]>();
      // A single bad table shouldn't sink the whole multi-type search.
      if (error) return { type: def.type, error: error.message, hits: [] as unknown[] };
      return { type: def.type, hits: (data ?? []).map((r) => toHit(def, r)) };
    }),
  );

  const hits = perQuery.flatMap((r) => r.hits);
  const errors = perQuery.filter((r) => "error" in r && r.error).map((r) => ({ type: r.type, error: (r as { error: string }).error }));
  return { query: q, count: hits.length, hits, ...(errors.length ? { errors } : {}) };
}

async function get(ctx: ToolContext, args: Record<string, unknown>) {
  const def = resolveDef(args.type);
  const id = String(args.id ?? "").trim();
  if (!id) throw new Error("`id` is required.");
  const { data, error } = await ctx.supabase.from(def.table).select(fullColumns(def)).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`No ${def.label} found with id ${id} (it may not exist or you may not have access).`);
  return data;
}

async function getImage(ctx: ToolContext, args: Record<string, unknown>): Promise<McpContentResult> {
  const def = resolveDef(args.type);
  const id = String(args.id ?? "").trim();
  if (!id) throw new Error("`id` is required.");
  const { which, column } = resolveImageColumn(def, args.which);

  // The row is fetched under the caller's JWT, so RLS already gates access — if
  // they can read the entity, they may see its art.
  const { data, error } = await ctx.supabase
    .from(def.table)
    .select(`id, ${column}`)
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<EntityRow, { merge: false }>();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`No ${def.label} found with id ${id} (it may not exist or you may not have access).`);
  const url = data[column];
  if (typeof url !== "string" || !url) throw new Error(`This ${def.label} has no ${which} image set.`);

  // SSRF guard: only inline-fetch objects from our own storage (the Supabase
  // origin or the asset CDN). Externally-hosted art (or any unexpected URL) is
  // returned as a link for the client to follow itself, never proxied through
  // the server.
  if (!isSafeStorageUrl(url)) {
    return { _mcpContent: [{ type: "text", text: `Image is hosted externally; load it directly: ${url}` }] };
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${which} image (HTTP ${res.status}).`);
  const mimeType = res.headers.get("content-type")?.split(";")[0]?.trim() || "image/*";
  const bytes = new Uint8Array(await res.arrayBuffer());
  return {
    _mcpContent: [
      { type: "image", data: base64FromBytes(bytes), mimeType },
      // Keep the URL too, for clients that prefer linking.
      { type: "text", text: url },
    ],
  };
}

// ── Soundboard ────────────────────────────────────────────────────────────────

/** Columns a soundboard listing shows per sound: enough to pick one, not the mixer state. */
const SOUND_COLUMNS =
  "id, name, category, source_type, tags, artist, attribution, attribution_url, file_url";

// Every pages/playlists/sounds policy is owner-only, so the campaign filter is
// what narrows the DM's whole library to one board; RLS already keeps it theirs.
async function soundboard(ctx: ToolContext, args: Record<string, unknown>) {
  const campaignId = campaignArg(args.campaign_id);
  if (!campaignId) throw new Error("`campaign_id` is required.");

  const [pages, playlists, sounds] = await Promise.all([
    ctx.supabase.from("soundboard_pages").select("id, name, sort_order").eq("campaign_id", campaignId).order("sort_order"),
    ctx.supabase
      .from("soundboard_playlists")
      .select("id, name, playlist_type, shuffle, repeat, tags, soundboard_playlist_tracks(sound_id, sort_order)")
      .eq("campaign_id", campaignId)
      .order("sort_order"),
    ctx.supabase.from("sounds").select(SOUND_COLUMNS).eq("campaign_id", campaignId).order("name"),
  ]);
  if (pages.error) throw new Error(pages.error.message);
  if (playlists.error) throw new Error(playlists.error.message);
  if (sounds.error) throw new Error(sounds.error.message);

  return {
    campaign_id: campaignId,
    pages: pages.data,
    playlists: playlists.data.map(({ soundboard_playlist_tracks: tracks, ...p }) => ({
      ...p,
      track_sound_ids: [...tracks].sort((a, b) => a.sort_order - b.sort_order).map((t) => t.sound_id),
    })),
    sounds: sounds.data,
  };
}

/**
 * Past this an inline clip stops being useful to an MCP client (a 12 MB file
 * is 16 MB of base64 in one message). Covers every generated music track stored
 * as of 29 Sep 2026 (the largest MP3 is 11.3 MB); a longer file comes back as a
 * link instead.
 */
export const MAX_INLINE_AUDIO_BYTES = 12 * 1024 * 1024;

/**
 * Why a sound cannot be fetched inline, or null when it can. Pure (the storage
 * guard aside) so the refusals are unit-tested while the fetch stays an
 * integration concern.
 */
export function audioRefusal(sound: { source_type: string; file_url: string }): string | null {
  if (sound.source_type === "spotify") {
    return `This is a Spotify track; its audio only plays through Spotify: ${sound.file_url}`;
  }
  // Same SSRF rule as get_image. Freesound previews and pasted URLs live on
  // someone else's host, so the client follows the link itself.
  if (!isSafeStorageUrl(sound.file_url)) {
    return `Audio is hosted externally; load it directly: ${sound.file_url}`;
  }
  return null;
}

async function getAudio(ctx: ToolContext, args: Record<string, unknown>): Promise<McpContentResult> {
  const id = String(args.id ?? "").trim();
  if (!UUID_RE.test(id)) throw new Error("`id` must be a sound's UUID (see `soundboard`).");

  const { data, error } = await ctx.supabase
    .from("sounds")
    .select("id, name, source_type, file_url")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`No sound found with id ${id} (it may not exist or you may not have access).`);

  const refusal = audioRefusal(data);
  if (refusal) return { _mcpContent: [{ type: "text", text: refusal }] };

  const tooLong = `"${data.name}" is over ${MAX_INLINE_AUDIO_BYTES / 1024 / 1024} MB, too large to send inline; load it directly: ${data.file_url}`;
  const res = await fetch(data.file_url);
  if (!res.ok) throw new Error(`Failed to fetch "${data.name}" (HTTP ${res.status}).`);
  // Refuse on the header before reading the body where the server sends one,
  // and on the bytes themselves where it does not.
  if (Number(res.headers.get("content-length")) > MAX_INLINE_AUDIO_BYTES) {
    await res.body?.cancel();
    return { _mcpContent: [{ type: "text", text: tooLong }] };
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_INLINE_AUDIO_BYTES) return { _mcpContent: [{ type: "text", text: tooLong }] };

  const mimeType = res.headers.get("content-type")?.split(";")[0]?.trim() || "audio/*";
  return {
    _mcpContent: [
      { type: "audio", data: base64FromBytes(bytes), mimeType },
      { type: "text", text: `${data.name}: ${data.file_url}` },
    ],
  };
}

// ── NPC voice coach ───────────────────────────────────────────────────────────

/**
 * The app's at-the-table dialogue suggester (#336), run through the same
 * `generate-npc-voice` function under the caller's token, so its credit charge,
 * rate limit, campaign AI switch and disguise rule (a disguised NPC's true name
 * never reaches the model) all apply unchanged. The campaign is read off the NPC
 * rather than taken as an argument, as the NPC page does.
 */
async function voiceCoach(ctx: ToolContext, args: Record<string, unknown>) {
  const npcId = String(args.npc_id ?? "").trim();
  if (!UUID_RE.test(npcId)) throw new Error("`npc_id` must be an NPC's UUID.");
  const situation = typeof args.situation === "string" ? args.situation.trim() : "";
  if (!situation) throw new Error("`situation` must describe what the NPC is responding to.");

  const { data: npc, error } = await ctx.supabase
    .from("npcs")
    .select("id, name, campaign_id")
    .eq("id", npcId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!npc) throw new Error(`No NPC found with id ${npcId} (it may not exist or you may not have access).`);
  if (!npc.campaign_id) throw new Error(`${npc.name} has no campaign, and the voice coach speaks in a campaign's setting.`);

  const { data, error: fnError } = await ctx.supabase.functions.invoke("generate-npc-voice", {
    body: { campaign_id: npc.campaign_id, npc_id: npc.id, situation },
  });
  if (fnError) throw new Error(await edgeErrorMessage(fnError));
  const lines = (data as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines) || lines.length === 0) throw new Error("The voice coach returned no lines. Try again.");
  return { npc_id: npc.id, lines };
}

async function list(ctx: ToolContext, args: Record<string, unknown>) {
  const def = resolveDef(args.type);
  const limit = clampLimit(args.limit);
  const campaignId = campaignArg(args.campaign_id);
  let query = ctx.supabase
    .from(def.table)
    .select(listColumns(def))
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (campaignId) query = applyCampaignFilter(query, def, campaignId);
  const { data, error } = await query.overrideTypes<EntityRow[]>();
  if (error) throw new Error(error.message);
  return { type: def.type, count: (data ?? []).length, items: (data ?? []).map((r) => toHit(def, r)) };
}

/**
 * Queue a just-written row for semantic-search embedding, when its type feeds a
 * corpus (see `EntityDef.embedOnWrite`). The app's own mutations do this in
 * `useItems`/`useMonsters`/`useNpcs`/…; a row created over MCP took no such
 * path, so it landed in the vault invisible to every retrieval-backed
 * generator — an item added here could never be found by the loot generator,
 * and a monster never by the encounter suggester (#838).
 *
 * Awaited rather than fired-and-forgotten, unlike the browser's version: an
 * edge isolate may be torn down as soon as it returns its response, which would
 * silently drop an unawaited request and leave a hook that looks wired and does
 * nothing. The embed costs one provider round-trip, and short-circuits without
 * one when the row's text hash is unchanged (the common case on `update`).
 *
 * Failure is never fatal to the write: the row is already saved, so a failed
 * embed just leaves it for the next backfill sweep — exactly the degradation
 * the app's fire-and-forget callers accept.
 */
async function queueEmbedding(ctx: ToolContext, def: EntityDef, row: unknown): Promise<void> {
  const target = def.embedOnWrite;
  if (!target) return;
  const id = (row as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id) return;

  const body = target.fn === "embed-monsters"
    ? { mode: "single", monster_id: id }
    : { mode: "single", entity: target.entity, id };
  try {
    const { error } = await ctx.supabase.functions.invoke(target.fn, { body });
    if (error) console.error(`mcp: embedding ${def.type} ${id} failed:`, error.message);
  } catch (e) {
    console.error(`mcp: embedding ${def.type} ${id} failed:`, e);
  }
}

/**
 * A type-specific step around the generic insert. `prepare` runs BEFORE
 * anything is written, so a bad input fails with nothing to clean up, and
 * returns the columns to insert plus an `after` that runs once the row exists.
 * If `after` throws, the generic path deletes the row it just made, so a failed
 * create never leaves a half-made record behind.
 */
interface CreateStep {
  prepare(
    ctx: ToolContext,
    fields: Record<string, unknown>,
  ): Promise<{ columns: Record<string, unknown>; after(row: EntityRow): Promise<void> }>;
}

interface ClassCandidate {
  id: string;
  class_name: string;
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Resolve a class name to the definition a `character_classes` row must pin:
 * the official class of the character's edition first, else a custom class the
 * database will admit for this character: one scoped to the character's own
 * campaign, or a campaign-less one of the caller's. A class scoped to ANOTHER
 * campaign is never admissible, even when the caller made it. The campaign's
 * own class wins over a general one of the same name.
 * Matching is done here over the (small) lists rather than through a PostgREST
 * filter, so the name never has to be escaped into a filter string.
 */
export async function resolveClassDefinition(
  ctx: ToolContext,
  ruleset: string,
  className: string,
  campaignId: string | null,
): Promise<{ id: string; kind: "system" | "custom"; name: string }> {
  const system = await ctx.supabase
    .from("system_classes")
    .select("id, class_name")
    .eq("ruleset", ruleset);
  if (system.error) throw new Error(system.error.message);
  const officials = (system.data ?? []) as ClassCandidate[];
  const official = officials.find((c) => sameName(c.class_name, className));
  if (official) return { id: official.id, kind: "system", name: official.class_name };

  const custom = await ctx.supabase
    .from("custom_classes")
    .select("id, class_name, ruleset, user_id, campaign_id");
  if (custom.error) throw new Error(custom.error.message);
  const matches = ((custom.data ?? []) as (ClassCandidate & {
    ruleset: string | null;
    user_id: string;
    campaign_id: string | null;
  })[]).filter((c) =>
    sameName(c.class_name, className) &&
    // A null ruleset means the class is not tied to an edition.
    (c.ruleset === null || c.ruleset === ruleset)
  );
  const own =
    matches.find((c) => campaignId !== null && c.campaign_id === campaignId) ??
    matches.find((c) => c.campaign_id === null && c.user_id === ctx.userId);
  if (own) return { id: own.id, kind: "custom", name: own.class_name };

  throw new Error(
    `No ${ruleset} class named "${className}". Official ${ruleset} classes: ${
      officials.map((c) => c.class_name).sort().join(", ")
    }. A class the table made itself must exist in the app first.`,
  );
}

const CREATE_STEPS: Record<CreateStepName, CreateStep> = {
  // A memory left without a session belongs to the one running now, if any.
  // The table has no stamp trigger, because there a null is the DM's own
  // "outside any session" choice (migration 20261012105632); here the caller
  // simply left the field out, which is the one place the two can be told apart.
  npc_memory_session: {
    async prepare(ctx, fields) {
      if (fields.session_id !== undefined) return { columns: fields, after: () => Promise.resolve() };
      const { data: npc, error: npcError } = await ctx.supabase
        .from("npcs")
        .select("campaign_id")
        .eq("id", String(fields.npc_id))
        .maybeSingle();
      if (npcError) throw new Error(npcError.message);
      if (!npc?.campaign_id) return { columns: fields, after: () => Promise.resolve() };
      const { data: open, error: openError } = await ctx.supabase
        .from("campaign_sessions")
        .select("id")
        .eq("campaign_id", npc.campaign_id)
        .not("started_at", "is", null)
        .is("ended_at", null)
        .maybeSingle();
      if (openError) throw new Error(openError.message);
      const columns = open ? { ...fields, session_id: open.id } : fields;
      return { columns, after: () => Promise.resolve() };
    },
  },
  // A character's class is a `character_classes` row, not a column, so "class"
  // on create means "give the character this class": one primary row, pinned to
  // a definition, holding the given level. Without it the character would come
  // out classless while the caller believes it has a class. The level is never
  // written to the member (it is derived): with a class the row holds it, without
  // one the member holds it as `unspent_levels`.
  character_class: {
    async prepare(ctx, fields) {
      const { class: className, level, ...rest } = fields;
      const given = typeof level === "number" ? level : 1;
      if (className === undefined || className === "") {
        return { columns: { ...rest, unspent_levels: given }, after: () => Promise.resolve() };
      }
      const columns: Record<string, unknown> = { ...rest, unspent_levels: 0 };
      const campaignId = typeof columns.campaign_id === "string" ? columns.campaign_id : null;
      const def = await resolveClassDefinition(ctx, String(columns.ruleset), String(className), campaignId);
      return {
        columns,
        async after(row) {
          const { error } = await ctx.supabase.from("character_classes").insert({
            party_member_id: row.id,
            class_name: def.name,
            class_definition_id: def.id,
            class_definition_kind: def.kind,
            levels: given,
            is_primary: true,
            sort_order: 0,
            hit_dice_used: 0,
          });
          if (error) throw new Error(error.message);
        },
      };
    },
  },
};

async function create(ctx: ToolContext, args: Record<string, unknown>) {
  const def = resolveDef(args.type);
  const validated = validateFields(def, args.fields, { partial: false });
  const fields = def.prepareWrite ? await def.prepareWrite(ctx, validated, null) : validated;
  const step = def.createStep ? CREATE_STEPS[def.createStep] : undefined;
  const prepared = step ? await step.prepare(ctx, fields) : undefined;
  // Force ownership to the authenticated caller; never trust a client-supplied id/user_id.
  const row = { ...(prepared?.columns ?? fields), user_id: ctx.userId };
  const inserted = await ctx.supabase.from(def.table).insert(row).select("*").single();
  if (inserted.error) throw await writeError(ctx, inserted.error, def);
  let data = inserted.data as EntityRow;
  if (prepared) {
    try {
      await prepared.after(data);
    } catch (e) {
      // Undo the first write so the caller can retry cleanly. A character whose class row failed holds its level in
      // that row, so left behind it would be a level-0 character with no class: say so when the undo fails too.
      const undo = await ctx.supabase.from(def.table).delete().eq("id", data.id);
      if (undo.error) {
        const cause = e instanceof Error ? e.message : String(e);
        throw new Error(`${cause}. The ${def.table} row ${data.id} it was written for could not be removed (${undo.error.message}); delete it before retrying.`);
      }
      throw e;
    }
    // The step wrote related rows (a character's class), so return what is stored, with them, not what was inserted.
    const fresh = await ctx.supabase.from(def.table).select(fullColumns(def)).eq("id", data.id).single();
    if (fresh.error) throw await writeError(ctx, fresh.error, def);
    // Columns are chosen at runtime, so PostgREST infers no row shape (see `EntityRow`).
    data = fresh.data as unknown as EntityRow;
  }
  await queueEmbedding(ctx, def, data);
  return data;
}

async function update(ctx: ToolContext, args: Record<string, unknown>) {
  const def = resolveDef(args.type);
  const id = String(args.id ?? "").trim();
  if (!id) throw new Error("`id` is required.");
  const validated = validateFields(def, args.fields, { partial: true });
  const fields = def.prepareWrite ? await def.prepareWrite(ctx, validated, { id }) : validated;
  // RLS scopes the update to the caller's own rows; no match → not found / no access.
  const { data, error } = await ctx.supabase.from(def.table).update(fields).eq("id", id).select(fullColumns(def)).maybeSingle();
  if (error) throw await writeError(ctx, error, def);
  if (!data) throw new Error(`No ${def.label} found with id ${id} (it may not exist or you may not have access).`);
  await queueEmbedding(ctx, def, data);
  return data;
}

async function campaignOverview(ctx: ToolContext, args: Record<string, unknown>) {
  const campaignId = String(args.campaign_id ?? "").trim();
  if (!campaignId) throw new Error("`campaign_id` is required.");

  const [campaign, party, quests, notes] = await Promise.all([
    ctx.supabase.from("campaigns").select("id, name, setting").eq("id", campaignId).maybeSingle(),
    // No `ac`: Armour Class is calculated from worn gear in the app (src/rules/armorClass.ts)
    // and the stored column is only a retired number. Reporting a gear-blind figure here
    // would contradict the sheet, so the tool leaves it out rather than guess.
    ctx.supabase.from("party_members").select("id, name, level, current_hp, max_hp, classes:character_classes!character_classes_party_member_id_fkey(class_name,subclass_name,levels,is_primary,sort_order)").eq("campaign_id", campaignId),
    ctx.supabase.from("quests").select("id, title, summary, status").eq("campaign_id", campaignId).eq("status", "active"),
    ctx.supabase.from("notes").select("id, title, session_id, updated_at").eq("campaign_id", campaignId).order("updated_at", { ascending: false }).limit(5),
  ]);

  if (campaign.error) throw new Error(campaign.error.message);
  if (!campaign.data) throw new Error(`No campaign found with id ${campaignId} (it may not exist or you may not have access).`);

  // The world block the AI generators read (#1226): premise, tone, lines and veils, and the truths known to all.
  const world = await loadWorldBlock(ctx.supabase, campaignId);

  return {
    campaign: campaign.data,
    world,
    // Each character's `class` is worked out from its class rows: no column of `party_members` holds it.
    party: (party.data ?? []).map(({ classes, ...member }) => ({ ...member, class: classLabel(classes as ClassLabelRow[], { subclass: true }) || null })),
    active_quests: quests.data ?? [],
    recent_notes: notes.data ?? [],
  };
}
