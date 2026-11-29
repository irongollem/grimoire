import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useAllCampaignCharacterClasses, useClassRowsByMember } from "@/composables/party/useCharacterClasses";
import { classLabel, classLevel } from "@/lib/party/classLabel";
import { useCampaignStore } from "@/stores/campaign";
import type { CharacterClass } from "@/types/multiclass.types";

/**
 * What a roster row prints for a character's class and level, from its class
 * rows alone. `labelOf` is "" while loading and for a classless character:
 * `party_members.class` is a mirror being dropped and is never consulted.
 */
export function useMemberClassLabels(
  members: MaybeRefOrGetter<readonly { id: string; level: number; campaign_id?: string | null }[]>,
) {
  // A character of the active campaign is read from the campaign-wide query that armour class, Jack of All Trades
  // and encounter difficulty already hold, so a roster costs no request of its own. Only characters from elsewhere
  // (the player's pool, other campaigns' champions, a character not yet seated) are read by id.
  const campaign = useCampaignStore();
  const { data: campaignRows } = useAllCampaignCharacterClasses();
  const inCampaign = (m: { campaign_id?: string | null }) =>
    !!campaign.activeCampaignId && m.campaign_id === campaign.activeCampaignId;
  const { data: elsewhere } = useClassRowsByMember(() =>
    toValue(members).filter((m) => !inCampaign(m)).map((m) => m.id),
  );
  const campaignByMember = computed(() => {
    const map = new Map<string, CharacterClass[]>();
    for (const row of campaignRows.value ?? []) {
      const list = map.get(row.party_member_id);
      if (list) list.push(row);
      else map.set(row.party_member_id, [row]);
    }
    return map;
  });
  const rowsOf = (id: string) => elsewhere.value.get(id) ?? campaignByMember.value.get(id);
  return {
    labelOf: (memberId: string, opts?: { subclass?: boolean }): string => classLabel(rowsOf(memberId), opts),
    levelOf: (member: { id: string; level: number }): number => classLevel(rowsOf(member.id), member.level),
  };
}
