/**
 * The World Web's data layer (#1084): one place that reads a thing's ties and
 * writes them, whether the tie lives in `world_links` or in the record that
 * already held it (a membership, a kin link, an NPC's home, a pack). Callers
 * name two things and a `TypeChoice`; where the row goes is decided here, so a
 * sheet, the picker and the web never learn the homes.
 */
import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/vue-query";
import type { LinkKind } from "@edge-shared/worldLinkCatalogue.ts";
import { supabase, getCurrentUser } from "@/lib/supabase";
import { useCampaignStore } from "@/stores/campaign";
import { CONNECTIONS_KEY, KIN_LINKS_KEY } from "@/lib/campaignLiveSync/registry";
import { queueEmbeddingsInBackground, type EmbedManyEntity } from "@/lib/queueEmbeddings";
import { linkInsert, type TypeChoice } from "@/lib/worldLinks/connections";
import { connectionsQueryKey, fetchConnections } from "@/lib/worldLinks/connectionsQuery";
import { endColumns, kinInsertFor, personKey } from "@/lib/kinship/keys";
import type { Connection, ConnectionSource, WorldLink, WorldRef } from "@/types/connections.types";
import type { AiProvenance } from "@/ai/provenance";
import type { TablesUpdate } from "@/types/database.generated";
import type { AudienceValue } from "@/types/audience.types";
import type { KinKind, PersonKey } from "@/types/kinship.types";

export { CONNECTIONS_KEY };

/** A tie's far end, with the name a record write may need (an inventory row stores its item's name). */
export type NamedRef = WorldRef & { name: string };

export interface CreateConnectionInput {
  subject: WorldRef;
  other: NamedRef;
  choice: TypeChoice;
  note?: string;
  told?: string;
  /** Who the link is shown to (links only; a record has no reveal of its own). Absent: the table's default, nobody. */
  audience?: AudienceValue;
  /** A membership's role; "Member" when absent. */
  role?: string;
  /** A kin parent's role, father or mother, when it is known. */
  parentRole?: "father" | "mother";
  /** Set when the tie came from an accepted AI suggestion (links, memberships and kin record it). */
  aiProvenance?: AiProvenance;
}

export interface UpdateLinkInput {
  id: string;
  note?: string;
  told?: string;
  audience?: AudienceValue;
}

export interface RemoveConnectionInput {
  connection: Connection;
  subject: WorldRef;
}

export interface RetypeConnectionInput {
  connection: Connection;
  subject: WorldRef;
  choice: TypeChoice;
}

const EMBEDDABLE: Partial<Record<LinkKind, EmbedManyEntity>> = {
  npc: "npc",
  faction: "faction",
  location: "location",
  item: "item",
};

/** Re-queue the embedding of each end that has one: what a thing is tied to is part of what it says about itself. */
function requeueEnds(...ends: WorldRef[]): void {
  const byEntity = new Map<EmbedManyEntity, Set<string>>();
  for (const end of ends) {
    const entity = EMBEDDABLE[end.kind];
    if (!entity) continue;
    const ids = byEntity.get(entity) ?? new Set<string>();
    ids.add(end.id);
    byEntity.set(entity, ids);
  }
  for (const [entity, ids] of byEntity) queueEmbeddingsInBackground(entity, [...ids]);
}

/** The query roots a record home's own screens read, refreshed beside the connections. */
const HOME_ROOTS: Record<ConnectionSource, readonly string[]> = {
  link: [],
  membership: ["faction-npcs", "npc-factions", "faction-party-members", "party-member-factions", "factions"],
  kin: [KIN_LINKS_KEY],
  npc_home: ["npcs", "locations"],
  pc_place: ["party", "locations"],
  keeper: ["locations", "npcs"],
  seat: ["factions", "locations"],
  patron_deity: ["party"],
  inventory: ["npc-inventory", "party-inventory", "items"],
  store: ["store-items", "items"],
  quest: ["quests"],
};

function invalidateFor(qc: QueryClient, ...sources: ConnectionSource[]): Promise<unknown> {
  const roots = new Set<string>([CONNECTIONS_KEY]);
  for (const s of sources) for (const r of HOME_ROOTS[s]) roots.add(r);
  return Promise.all([...roots].map((root) => qc.invalidateQueries({ queryKey: [root] })));
}

function requireContext(who: string): { campaignId: string; userId: string } {
  const campaignId = useCampaignStore().activeCampaignId;
  if (campaignId === null) throw new Error(`${who} called without a campaign`);
  const user = getCurrentUser();
  if (!user) throw new Error(`${who} called while signed out`);
  return { campaignId, userId: user.id };
}

// ── Reads ────────────────────────────────────────────────────────────────────

/** Every tie of one thing, links and records, from its own side. Idle while the thing is not chosen. */
export function useConnections(kind: MaybeRefOrGetter<LinkKind | null>, id: MaybeRefOrGetter<string | null>) {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => {
      const k = toValue(kind);
      const i = toValue(id);
      return k && i ? connectionsQueryKey(k, i, campaignId.value) : ([CONNECTIONS_KEY, "idle"] as const);
    }),
    queryFn: () => {
      const k = toValue(kind);
      const i = toValue(id);
      if (!k || !i) throw new Error("useConnections fetched without a subject");
      return fetchConnections(k, i, campaignId.value);
    },
    enabled: computed(() => !!toValue(kind) && !!toValue(id) && !!campaignId.value),
  });
}

/** Every `world_links` row of the campaign: the world web draws them all at once. */
export function useCampaignLinks() {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [CONNECTIONS_KEY, "campaign", campaignId.value] as const),
    queryFn: async ({ queryKey: [, , cid] }) => {
      if (cid === null) throw new Error("useCampaignLinks fetched without a campaign");
      const { data, error } = await supabase
        .from("world_links")
        .select("*")
        .eq("campaign_id", cid)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as WorldLink[];
    },
    enabled: computed(() => !!campaignId.value),
  });
}

/** The two ends of a link, all a "who is tied to whom" test needs. */
export type LinkEnds = Pick<WorldLink, "from_kind" | "from_id" | "to_kind" | "to_id">;

/**
 * Only the ends of every link in the campaign, read while `enabled` holds: a list filter that asks "is this one
 * tied to that one" needs the ends, and only once the filter has a value.
 */
export function useCampaignLinkEnds(enabled: MaybeRefOrGetter<boolean>) {
  const campaign = useCampaignStore();
  const campaignId = computed(() => campaign.activeCampaignId);
  return useQuery({
    queryKey: computed(() => [CONNECTIONS_KEY, "campaign-ends", campaignId.value] as const),
    queryFn: async ({ queryKey: [, , cid] }) => {
      if (cid === null) throw new Error("useCampaignLinkEnds fetched without a campaign");
      const { data, error } = await supabase
        .from("world_links")
        .select("from_kind, from_id, to_kind, to_id")
        .eq("campaign_id", cid);
      if (error) throw error;
      return data as LinkEnds[];
    },
    enabled: computed(() => toValue(enabled) && !!campaignId.value),
  });
}

// ── Writes: the shape of each home ────────────────────────────────────────────

const KIN_KIND_OF: Record<string, KinKind> = {
  parent_of: "parent",
  spouse_of: "spouse",
  former_spouse_of: "former_spouse",
  sibling_of: "sibling",
  relative_of: "relative",
};

function kinKindFor(key: string): KinKind {
  const kind = KIN_KIND_OF[key];
  if (!kind) throw new Error(`"${key}" is not a kin type`);
  return kind;
}

function personKeyOf(ref: WorldRef): PersonKey {
  if (ref.kind === "npc") return personKey("npc", ref.id);
  if (ref.kind === "party_member") return personKey("pc", ref.id);
  throw new Error(`a ${ref.kind} is not a person`);
}

/** The two ends in the direction a choice stores them. */
function ends(subject: WorldRef, other: WorldRef, choice: Pick<TypeChoice, "subjectIsFrom">): { from: WorldRef; to: WorldRef } {
  return choice.subjectIsFrom ? { from: subject, to: other } : { from: other, to: subject };
}

/** Every end column of `world_links`, so a re-aimed link can null the old ones in the same statement. */
const NO_LINK_ENDS = {
  from_npc_id: null,
  from_party_member_id: null,
  from_faction_id: null,
  from_location_id: null,
  from_deity_id: null,
  from_item_id: null,
  from_canon_entry_id: null,
  to_npc_id: null,
  to_party_member_id: null,
  to_faction_id: null,
  to_location_id: null,
  to_deity_id: null,
  to_item_id: null,
  to_canon_entry_id: null,
} satisfies TablesUpdate<"world_links">;

async function itemName(item: WorldRef, other: NamedRef): Promise<string> {
  if (other.kind === "item" && other.id === item.id) return other.name;
  const { data, error } = await supabase.from("items").select("name").eq("id", item.id).single();
  if (error) throw error;
  return (data as { name: string }).name;
}

/** Write one tie to wherever it lives. A quest's own records are written by the quest, not here. */
async function writeTie(input: CreateConnectionInput, campaignOverride?: string): Promise<void> {
  const { subject, other, choice } = input;
  const { campaignId: activeCampaignId, userId } = requireContext("useCreateConnection");
  const campaignId = campaignOverride ?? activeCampaignId;
  const { from, to } = ends(subject, other, choice);

  if (!choice.home) {
    if (choice.exclusive) {
      // A stance is one per direction (unique index world_links_one_stance): a second one changes the type of the
      // first, keeping its note, told line and who knows.
      const { data: held, error: heldError } = await supabase
        .from("world_links")
        .select("id")
        .eq("campaign_id", campaignId)
        .eq("from_kind", from.kind)
        .eq("from_id", from.id)
        .eq("to_kind", to.kind)
        .eq("to_id", to.id)
        .limit(1);
      if (heldError) throw heldError;
      const existing = (held as { id: string }[] | null)?.[0];
      if (existing) {
        const { error } = await supabase.from("world_links").update({ type: choice.key }).eq("id", existing.id);
        if (error) throw error;
        return;
      }
    }
    const { error } = await supabase.from("world_links").insert({
      ...linkInsert(subject, other, choice),
      campaign_id: campaignId,
      user_id: userId,
      // Absent fields take the table's defaults: no note, nothing told, nobody knows.
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.told !== undefined ? { told: input.told } : {}),
      ...(input.audience !== undefined ? { audience: input.audience.audience, audience_members: input.audience.audience_members } : {}),
      ...(input.aiProvenance !== undefined ? { ai_provenance: input.aiProvenance } : {}),
    });
    if (error) throw error;
    return;
  }

  switch (choice.home) {
    case "membership": {
      const membership = { faction_id: to.id, role: input.role ?? "Member", user_id: userId };
      const { error } =
        from.kind === "npc"
          ? await supabase.from("faction_npcs").insert({ ...membership, npc_id: from.id })
          : await supabase.from("faction_party_members").insert({ ...membership, party_member_id: from.id });
      if (error) throw error;
      return;
    }
    case "kin": {
      const row = kinInsertFor(personKeyOf(from), kinKindFor(choice.key), personKeyOf(to), {
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.parentRole !== undefined ? { parent_role: input.parentRole } : {}),
        ...(input.aiProvenance !== undefined ? { ai_provenance: input.aiProvenance } : {}),
      });
      const { error } = await supabase.from("kin_links").insert({ ...row, campaign_id: campaignId, user_id: userId });
      if (error) throw error;
      return;
    }
    case "npc_home":
      return throwIfFailed(await supabase.from("npcs").update({ location_id: to.id }).eq("id", from.id));
    case "pc_place":
      return throwIfFailed(await supabase.from("party_members").update({ current_location_id: to.id }).eq("id", from.id));
    case "keeper":
      // The venue holds the keeper: `to` is the location, `from` the NPC.
      return throwIfFailed(await supabase.from("locations").update({ npc_owner_id: from.id }).eq("id", to.id));
    case "seat":
      return throwIfFailed(await supabase.from("factions").update({ seat_location_id: to.id }).eq("id", from.id));
    case "patron_deity":
      return throwIfFailed(await supabase.from("party_members").update({ deity_id: to.id }).eq("id", from.id));
    case "inventory": {
      const name = await itemName(to, other);
      const stack = { item_id: to.id, name, quantity: 1, campaign_id: campaignId, user_id: userId };
      const { error } =
        from.kind === "npc"
          ? await supabase.from("npc_inventory").insert({ ...stack, npc_id: from.id })
          : await supabase.from("party_inventory").insert({ ...stack, carried_by: from.id });
      if (error) throw error;
      return;
    }
    case "store": {
      // The pair is item to location: the item is the `from` end.
      const { error } = await supabase.from("store_items").insert({ item_id: from.id, location_id: to.id, user_id: userId });
      if (error) throw error;
      return;
    }
    case "quest":
      throw new Error("a quest's ties are written on the quest, not as a connection");
  }
}

function throwIfFailed({ error }: { error: Error | null }): void {
  if (error) throw error;
}

/** Remove one tie from its home. */
async function eraseTie(connection: Connection, subject: WorldRef): Promise<void> {
  const other: WorldRef = { kind: connection.other_kind as LinkKind, id: connection.other_id };
  const byKind = (kind: LinkKind): WorldRef => (subject.kind === kind ? subject : other);

  switch (connection.source) {
    case "link": {
      const { error } = await supabase.from("world_links").delete().eq("id", connection.row_id);
      if (error) throw error;
      return;
    }
    case "membership": {
      const person = subject.kind === "faction" ? other : subject;
      const table = person.kind === "npc" ? "faction_npcs" : "faction_party_members";
      const { error } = await supabase.from(table).delete().eq("id", connection.row_id);
      if (error) throw error;
      return;
    }
    case "kin": {
      const { error } = await supabase.from("kin_links").delete().eq("id", connection.row_id);
      if (error) throw error;
      return;
    }
    case "npc_home":
      // Cleared only while the column still names the far end (someone else may have re-pointed it).
      return throwIfFailed(
        await supabase.from("npcs").update({ location_id: null }).eq("id", connection.row_id).eq("location_id", byKind("location").id),
      );
    case "pc_place":
      return throwIfFailed(
        await supabase
          .from("party_members")
          .update({ current_location_id: null })
          .eq("id", connection.row_id)
          .eq("current_location_id", byKind("location").id),
      );
    case "keeper":
      return throwIfFailed(
        await supabase.from("locations").update({ npc_owner_id: null }).eq("id", connection.row_id).eq("npc_owner_id", byKind("npc").id),
      );
    case "seat":
      return throwIfFailed(
        await supabase
          .from("factions")
          .update({ seat_location_id: null })
          .eq("id", connection.row_id)
          .eq("seat_location_id", byKind("location").id),
      );
    case "patron_deity":
      return throwIfFailed(
        await supabase.from("party_members").update({ deity_id: null }).eq("id", connection.row_id).eq("deity_id", byKind("deity").id),
      );
    case "inventory": {
      const person = subject.kind === "item" ? other : subject;
      const { error } =
        person.kind === "npc"
          ? await supabase.from("npc_inventory").delete().eq("id", connection.row_id)
          : await supabase.from("party_inventory").delete().eq("id", connection.row_id);
      if (error) throw error;
      return;
    }
    case "store": {
      const { error } = await supabase.from("store_items").delete().eq("id", connection.row_id);
      if (error) throw error;
      return;
    }
    case "quest":
      throw new Error("a quest's ties are removed on the quest, not as a connection");
  }
}

// ── Mutations ────────────────────────────────────────────────────────────────

/** Tie two things together with a chosen type; a record type writes to the record that already holds that kind of tie. */
export function useCreateConnection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateConnectionInput) => writeTie(input),
    onSuccess: async (_d, input) => {
      requeueEnds(input.subject, input.other);
      await invalidateFor(qc, input.choice.home ?? "link");
    },
  });
}

/** Generation follow-up ties stay in their originating campaign after navigation. */
export function useCreateConnectionInCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ input, campaignId }: { input: CreateConnectionInput; campaignId: string }) => writeTie(input, campaignId),
    onSuccess: async (_d, { input }) => {
      requeueEnds(input.subject, input.other);
      await invalidateFor(qc, input.choice.home ?? "link");
    },
  });
}

/** Edit what a link says: the DM's note, the line players read, and who has been told. */
export function useUpdateLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, note, told, audience }: UpdateLinkInput): Promise<void> => {
      const patch = {
        ...(note !== undefined ? { note } : {}),
        ...(told !== undefined ? { told } : {}),
        ...(audience !== undefined ? { audience: audience.audience, audience_members: audience.audience_members } : {}),
      };
      const { error } = await supabase.from("world_links").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => invalidateFor(qc, "link"),
  });
}

export interface UpdateTieAudienceInput {
  connection: Connection;
  subject: WorldRef;
  audience: AudienceValue;
}

/**
 * Who knows about a tie, wherever it lives: a link's own audience, or a membership's (each membership row has its
 * own reveal, `faction_npcs` / `faction_party_members`). Other records are known as their record already is.
 */
export function useUpdateTieAudience() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ connection, subject, audience }: UpdateTieAudienceInput): Promise<void> => {
      const pair = { audience: audience.audience, audience_members: audience.audience_members };
      if (connection.source === "link") {
        const { error } = await supabase.from("world_links").update(pair).eq("id", connection.row_id);
        if (error) throw error;
        return;
      }
      if (connection.source === "membership") {
        const personKind = subject.kind === "faction" ? connection.other_kind : subject.kind;
        const { error } =
          personKind === "npc"
            ? await supabase.from("faction_npcs").update(pair).eq("id", connection.row_id)
            : await supabase.from("faction_party_members").update(pair).eq("id", connection.row_id);
        if (error) throw error;
        return;
      }
      throw new Error(`a ${connection.source} tie has no audience of its own`);
    },
    onSuccess: (_d, { connection }) => invalidateFor(qc, connection.source),
  });
}

export function useRemoveConnection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ connection, subject }: RemoveConnectionInput) => eraseTie(connection, subject),
    onSuccess: async (_d, { connection, subject }) => {
      requeueEnds(subject, { kind: connection.other_kind as LinkKind, id: connection.other_id });
      await invalidateFor(qc, connection.source);
    },
  });
}

/**
 * Change a tie's type in place (#1084: every type word is a picker, nothing is
 * re-added). One statement when the tie keeps its home; across homes the new
 * tie is written first and the old one removed after, so a failure leaves the
 * tie rather than losing it.
 */
export function useRetypeConnection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ connection, subject, choice }: RetypeConnectionInput): Promise<void> => {
      const other: NamedRef = { kind: connection.other_kind as LinkKind, id: connection.other_id, name: connection.other_name };

      if (connection.source === "link" && !choice.home) {
        // Re-aimed: null every end column, then set the two the new direction names.
        const patch: TablesUpdate<"world_links"> =
          connection.outward !== choice.subjectIsFrom
            ? { ...NO_LINK_ENDS, ...linkInsert(subject, other, choice) }
            : { type: choice.key };
        const { error } = await supabase.from("world_links").update(patch).eq("id", connection.row_id);
        if (error) throw error;
        return;
      }

      if (connection.source === "kin" && choice.home === "kin") {
        const { from, to } = ends(subject, other, choice);
        const kind = kinKindFor(choice.key);
        // A parent stays a parent across a flip of direction, so it keeps whether it was adoptive and, as the
        // world read carries it in `role`, whether a father or a mother; leaving parenthood clears both.
        const patch =
          kind === "parent"
            ? { ...endColumns(personKeyOf(from), personKeyOf(to)), kind, parent_role: connection.role }
            : { ...endColumns(personKeyOf(from), personKeyOf(to)), kind, parent_role: null, adoptive: false };
        const { error } = await supabase.from("kin_links").update(patch).eq("id", connection.row_id);
        if (error) throw error;
        return;
      }

      // A link and a record, or two homes: carry the words across where the new home has a place for them.
      await writeTie({
        subject,
        other,
        choice,
        ...(connection.note !== null ? { note: connection.note } : {}),
        ...(connection.told !== null ? { told: connection.told } : {}),
        ...(connection.audience !== null && connection.audience_members !== null
          ? { audience: { audience: connection.audience, audience_members: connection.audience_members } }
          : {}),
        ...(connection.role !== null ? { role: connection.role } : {}),
      });
      await eraseTie(connection, subject);
    },
    onSuccess: async (_d, { connection, subject, choice }) => {
      requeueEnds(subject, { kind: connection.other_kind as LinkKind, id: connection.other_id });
      await invalidateFor(qc, connection.source, choice.home ?? "link");
    },
  });
}
