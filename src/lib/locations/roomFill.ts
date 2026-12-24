/**
 * Filling an unwritten room with AI (#910). A room is a zoomed-in beat, so the
 * fill writes what a beat has: a boxed read-aloud passage, then what is here
 * for the DM. This module is the pure half: the grounding lines sent to the
 * model, the validation of what comes back, and the Tiptap document.
 */
import { outsideLabel } from "@/lib/locations/doors";
import { extractTiptapText } from "@/lib/utils";
import { markEdited, type AiProvenance } from "@/ai/provenance";
import { buildAtlasIndex } from "@/lib/locations/tree";
import { levelOrdinal, levelsOf } from "@/lib/locations/levels";
import type { DoorKind } from "@/types/locationDoor.types";
import type { Location, LocationSummary } from "@/types/location.types";

/** The edge function takes at most 12 constraint lines of 400 characters. */
const MAX_LINES = 12;
const MAX_LINE = 400;
const SITE_BLURB = 300;
const ROOM_BLURB = 200;
const MAX_FEATURES = 8;
const MAX_FEATURE = 300;

export interface RoomNeighbour {
  name: string;
  kind: DoorKind;
  label: string;
  locked: boolean;
  lockNote: string | null;
  secret: boolean;
}

export interface RoomFillContext {
  site: Pick<Location, "name" | "location_type" | "description"> | null;
  /** The room's level, when it sits on one rather than directly in the site. */
  level: { name: string; ordinal: number; total: number } | null;
  room: Pick<Location, "id" | "name" | "description">;
  neighbours: readonly RoomNeighbour[];
  /** The other rooms on the same floor, in list order. */
  siblings: readonly Pick<Location, "id" | "name">[];
}

/** A door as `useSiteDoors` returns it, reduced to what neighbours need. */
export interface RoomFillDoorEdge {
  from_location_id: string;
  to_location_id: string | null;
  leads_out: boolean;
  is_one_way: boolean;
  door_kind: DoorKind;
  label: string;
  starts_locked: boolean;
  lock_note: string | null;
  is_secret: boolean;
  from_location: { id: string; name: string } | null;
  to_location: { id: string; name: string } | null;
}

/** Every way out of `roomId`: doors it starts, and two-way doors that end on it. */
export function neighboursOf(roomId: string, doors: readonly RoomFillDoorEdge[]): RoomNeighbour[] {
  const result: RoomNeighbour[] = [];
  for (const d of doors) {
    let other: { name: string } | null = null;
    if (d.from_location_id === roomId) other = d.to_location;
    else if (d.to_location_id === roomId && !d.is_one_way) other = d.from_location;
    else continue;
    result.push({
      name: d.leads_out && d.from_location_id === roomId ? outsideLabel() : (other?.name ?? "untraced space"),
      kind: d.door_kind,
      label: d.label,
      locked: d.starts_locked,
      lockNote: d.lock_note,
      secret: d.is_secret,
    });
  }
  return result;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function withBlurb(head: string, description: string | null, max: number): string {
  const blurb = extractTiptapText(description, max).trim();
  return blurb ? `${head} — ${blurb}` : head;
}

function describeExit(n: RoomNeighbour): string {
  const parts = [`${n.name} via ${n.label ? `${n.kind} "${n.label}"` : n.kind}`];
  if (n.locked) parts.push(n.lockNote ? `locked: ${n.lockNote}` : "locked");
  if (n.secret) parts.push("secret, DM-only");
  return parts.join(", ");
}

/** The grounding lines for the model. At most 12, each at most 400 characters. */
export function buildRoomFillConstraints(ctx: RoomFillContext): string[] {
  const lines: string[] = [];
  if (ctx.site) lines.push(withBlurb(`Site: ${ctx.site.name} (${ctx.site.location_type})`, ctx.site.description, SITE_BLURB));
  if (ctx.level) lines.push(`Level: ${ctx.level.name} (floor ${ctx.level.ordinal} of ${ctx.level.total})`);
  lines.push(withBlurb(`Room: ${ctx.room.name}`, ctx.room.description, ROOM_BLURB));
  lines.push(
    ctx.neighbours.length
      ? `Exits: ${ctx.neighbours.map(describeExit).join("; ")}`
      : "Exits: none recorded yet, do not invent any",
  );
  const others = ctx.siblings.filter((s) => s.id !== ctx.room.id).map((s) => s.name);
  if (others.length) lines.push(`Other rooms on this level: ${others.join(", ")}`);
  return lines.slice(0, MAX_LINES).map((l) => clip(l, MAX_LINE));
}

/**
 * The grounding lines for filling one room, from the Atlas: which floor it is on (and how many floors the site has),
 * the exits its doors give it, and the other rooms on that floor. The room list's "Roll it with AI" and Ask Grimoire
 * both build their request here, so the model reads the same site from either. `siblings` is the other rooms on the
 * room's floor; the caller passes them because the list already holds them.
 */
export function roomFillConstraintsFor(input: {
  atlas: readonly LocationSummary[];
  site: Location;
  room: Location;
  doors: readonly RoomFillDoorEdge[];
  siblings: readonly Pick<Location, "id" | "name">[];
}): string[] {
  const index = buildAtlasIndex(input.atlas);
  const floor = (input.room.parent_id ? index.byId.get(input.room.parent_id) : null) ?? index.byId.get(input.site.id) ?? null;
  const levels = floor ? levelsOf(index, floor) : null;
  const ordinal = levels && floor ? levelOrdinal(levels.levels, floor.id) : null;
  return buildRoomFillConstraints({
    site: input.site,
    level: levels && floor && ordinal ? { name: floor.name, ordinal, total: levels.levels.length } : null,
    room: input.room,
    neighbours: neighboursOf(input.room.id, input.doors),
    siblings: input.siblings,
  });
}

/**
 * What saving a filled room writes: the description and, for text the AI wrote, its provenance. Text saved untouched
 * keeps its provenance as generated; once the DM has changed it, the record says so (#606).
 */
export function roomFillSaveUpdate(input: {
  description: string | null;
  aiDraft: string | null;
  provenance: AiProvenance | null;
}): { description: string | null; ai_provenance?: AiProvenance } {
  const provenance = input.provenance && input.description !== input.aiDraft
    ? markEdited(input.provenance)
    : input.provenance;
  return { description: input.description, ...(provenance ? { ai_provenance: provenance } : {}) };
}

export interface RoomFill {
  readAloud: string;
  description: string;
  features: string[];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Model output is untrusted: keep strings, drop the rest, refuse an empty room. */
export function normalizeRoomFill(raw: unknown): RoomFill {
  if (typeof raw !== "object" || raw === null) throw new Error("The model did not return a room. Try again.");
  const r = raw as Record<string, unknown>;
  const readAloud = text(r.read_aloud);
  const description = text(r.description);
  const features = (Array.isArray(r.features) ? r.features : [])
    .map(text)
    .filter(Boolean)
    .slice(0, MAX_FEATURES)
    .map((f) => clip(f, MAX_FEATURE));
  if (!readAloud && !description) throw new Error("The model returned an empty room. Try again.");
  return { readAloud, description, features };
}

interface Node { type: string; content?: Node[]; text?: string }

function paragraphs(value: string): Node[] {
  return value
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => ({ type: "paragraph", content: [{ type: "text", text: p }] }));
}

/** Read-aloud in a blockquote, the DM's paragraphs, then the features as bullets. */
export function roomFillToTiptap(fill: RoomFill): string {
  const content: Node[] = [];
  if (fill.readAloud) content.push({ type: "blockquote", content: paragraphs(fill.readAloud) });
  content.push(...paragraphs(fill.description));
  if (fill.features.length) {
    content.push({
      type: "bulletList",
      content: fill.features.map((f) => ({ type: "listItem", content: paragraphs(f) })),
    });
  }
  return JSON.stringify({ type: "doc", content });
}
