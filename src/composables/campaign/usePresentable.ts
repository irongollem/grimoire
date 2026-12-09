import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useNpc, useUpdateNpc } from "@/composables/npcs/useNpcs";
import { npcShareUpdate } from "@/composables/npcs/useNpcReveal";
import { useLocation, useUpdateLocation } from "@/composables/locations/useLocations";
import { useNoticeBoard, useSetNoticeBoardRevealed } from "@/composables/noticeBoards/useNoticeBoards";
import { useActiveParty } from "@/composables/party/useActiveParty";
import { useHandoutSharing } from "@/scriptorium/public/composables/useHandoutShare";
import { useScriptoriumDocument } from "@/scriptorium/public/composables/useScriptorium";
import type { PresentedKind } from "@/lib/moments/presented";
import { audienceMemberIds, audienceWidened, nobodyAudience, wholePartyAudience } from "@/lib/reveal";
import type { AudienceValue } from "@/types/audience.types";

/**
 * The DM's view of a thing they can present: its name, which characters already have it and which do not, and the
 * one write that gives it to another (#1299). A presentation shows only players who already hold the thing, so this
 * is what the present control reads to enable itself and to offer "Reveal to Brakka" beside the ones who miss out.
 * The reveal goes through the same writes the reveal controls make, never a second route to an audience.
 */
export function usePresentable(kindOf: MaybeRefOrGetter<PresentedKind>, id: MaybeRefOrGetter<string>) {
  const idOf = (of: PresentedKind) => computed(() => (toValue(kindOf) === of ? toValue(id) : ""));
  const npcId = idOf("npc");
  const locationId = idOf("location");
  const handoutId = idOf("handout");
  const boardId = idOf("noticeBoard");

  const { data: npc } = useNpc(npcId);
  const { data: location } = useLocation(computed(() => locationId.value || null));
  const { data: handout } = useScriptoriumDocument(handoutId);
  const { data: board } = useNoticeBoard(boardId);
  const { data: partyData } = useActiveParty();
  const { mutateAsync: updateNpc } = useUpdateNpc();
  const { mutateAsync: updateLocation } = useUpdateLocation();
  const { share } = useHandoutSharing();
  const { mutateAsync: setBoardRevealed } = useSetNoticeBoardRevealed();

  const party = computed(() => partyData.value ?? []);
  const partyIds = computed(() => party.value.map((m) => m.id));

  const name = computed<string | null>(() => {
    const kind = toValue(kindOf);
    if (kind === "npc") return npc.value?.name ?? null;
    if (kind === "location") return location.value?.name ?? null;
    if (kind === "handout") return handout.value?.title ?? null;
    return board.value?.name ?? null;
  });

  /** The stored audience, or null while the row is still loading. A board is for the whole party or for no one. */
  const audience = computed<AudienceValue | null>(() => {
    const kind = toValue(kindOf);
    const row = kind === "npc" ? npc.value : kind === "location" ? location.value : kind === "handout" ? handout.value : null;
    if (row) return { audience: row.audience, audience_members: [...row.audience_members] };
    if (kind === "noticeBoard" && board.value) return board.value.is_revealed ? wholePartyAudience() : nobodyAudience();
    return null;
  });

  const holderIds = computed(() => new Set(audience.value ? audienceMemberIds(audience.value, partyIds.value) : []));
  const holders = computed(() => party.value.filter((m) => holderIds.value.has(m.id)));
  const lacking = computed(() => party.value.filter((m) => !holderIds.value.has(m.id)));
  const loaded = computed(() => audience.value !== null && partyData.value !== undefined);
  /** No one has it, so there is no one to show it to. */
  const hidden = computed(() => loaded.value && holders.value.length === 0);

  /** Gives it to one more character, never taking it from anyone. */
  async function revealTo(memberId: string): Promise<void> {
    const kind = toValue(kindOf);
    const current = audience.value;
    if (!current) return;
    if (kind === "noticeBoard") {
      await setBoardRevealed({ boardId: toValue(id), revealed: true });
      return;
    }
    const next = audienceWidened(current, [memberId], partyIds.value);
    if (!next) return;
    if (kind === "npc" && npc.value) {
      await updateNpc({ id: npc.value.id, update: npcShareUpdate(next, npc.value.player_visible_fields) });
    } else if (kind === "location") {
      await updateLocation({ id: toValue(id), update: next });
    } else if (kind === "handout") {
      await share(toValue(id), audienceMemberIds(next, partyIds.value));
    }
  }

  return { name, loaded, hidden, holders, lacking, revealTo };
}
