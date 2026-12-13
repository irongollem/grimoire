<template>
  <!-- list: the Skills tab's card, a column per nine skills from sm up.
       compact: Hearth's, always two columns with the first nine down the left. -->
  <div v-if="density === 'list'" class="rounded-lg border border-border bg-card overflow-hidden">
    <div class="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0">
      <div v-for="(half, i) in halves" :key="i" class="divide-y divide-border" :class="i === 0 && 'sm:border-r border-border'">
        <SkillRollRow
          v-for="skill in half"
          :key="skill.key"
          density="list"
          :label="skill.label"
          :ability="skill.ability"
          :bonus="answerFor(skill).modifier"
          :badge="hintFor(skill).badge"
          :reason="hintFor(skill).title"
          :level="profLevel(skill.key)"
          @roll="(mode) => rollSkill(skill, mode)"
        />
      </div>
    </div>
  </div>
  <!-- One column where the card is too narrow for two names beside their bonuses (the Hearth with a fight open). -->
  <div v-else class="@container">
    <div class="grid grid-cols-1 gap-x-2 @[19rem]:grid-flow-col @[19rem]:grid-cols-2 @[19rem]:grid-rows-9" data-skill-compact>
      <SkillRollRow
        v-for="skill in SKILLS"
        :key="skill.key"
        density="compact"
        :label="skill.label"
        :ability="skill.ability"
        :bonus="answerFor(skill).modifier"
        :badge="hintFor(skill).badge"
        :reason="hintFor(skill).title"
        :level="profLevel(skill.key)"
        @roll="(mode) => rollSkill(skill, mode)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import SkillRollRow from "@/components/player/SkillRollRow.vue";
import type { RollMode } from "@/systems/dnd5e/dice/rollMode";
import { useSpeaker } from "@/composables/party/useSpeaker";
import { useCampaignMessages } from "@/composables/campaign/useCampaignMessages";
import { useChatSendFailure } from "@/composables/campaign/chatSendErrors";
import { usePromptedRoll } from "@/composables/dice/usePromptedRoll";
import { useCampaignStore } from "@/stores/campaign";
import { useAuthStore } from "@/stores/auth";
import { useWhisperRecipients } from "@/composables/campaign/useWhisperRecipients";
import { rollHint, type CharacterRolls } from "@/composables/party/characterRolls";
import { SKILLS } from "@/types/party.types";
import type { PartyMember, SkillProficiencies } from "@/types/party.types";

/**
 * The eighteen skills, one roll each: the Skills tab's list and Hearth's compact
 * grid are this one component, so the immersive whisper, the young-player
 * exception and the roll live here once. What a skill adds and the mode it rolls
 * at are the engine's answer (`rolls.check`): conditions, Jack of All Trades,
 * Exhaustion and Wild Shape scores are all in it.
 */
const { member, rolls, density = "list" } = defineProps<{
  member: PartyMember;
  rolls: CharacterRolls;
  density?: "list" | "compact";
}>();
const emit = defineEmits<{ roll: [result: { label: string; dice: number; modifier: number; total: number; masked?: boolean }] }>();

const halves = [SKILLS.slice(0, 9), SKILLS.slice(9)];

const { sendFlavorMessage } = useCampaignMessages();
const { speakerName } = useSpeaker();
const { reportChatFailure } = useChatSendFailure();
const { promptRoll } = usePromptedRoll();
const campaignStore = useCampaignStore();
// Several DMs can sit at one table (#590); the owner is the one deterministic recipient.
// Every DM of the campaign can read the whisper anyway.
const dmUserId = computed(() => campaignStore.activeCampaign?.user_id ?? null);
const auth = useAuthStore();
const { allowedIds: whisperableIds, query: whisperQuery } = useWhisperRecipients();
// An immersive roll reaches the DM as a whisper, and a young player and an
// adult who isn't their parent may not whisper each other (#927). So immersive
// rolls don't apply between them: the check rolls openly instead. A parent and
// their own child still play immersively, and a DM playing a character
// whispers only themselves. Until the server has answered who may be whispered,
// stay immersive: rolling openly by default would publish exactly the result
// the table chose to hide, and the insert policy refuses a whisper that isn't
// allowed anyway.
const canWhisperDm = computed(() => {
  const dm = dmUserId.value;
  if (dm === null) return false;
  if (dm === auth.user?.id) return true;
  if (!whisperQuery.isSuccess.value) return true;
  return whisperableIds.value.has(dm);
});

function profLevel(key: keyof SkillProficiencies) {
  return member.skill_proficiencies?.[key] ?? "none";
}
function answerFor(skill: (typeof SKILLS)[number]) {
  return rolls.check(skill.ability, skill.key);
}
function hintFor(skill: (typeof SKILLS)[number]) {
  return rollHint(answerFor(skill));
}

const IMMERSIVE_SKILL_KEYS = new Set([
  "stealth", "sleight_of_hand", "arcana", "history", "nature", "religion",
  "insight", "investigation", "medicine", "perception",
  "persuasion", "intimidation", "deception",
]);

function immersiveFlavor(label: string): string {
  const l = label.toLowerCase();
  if (l.includes("stealth"))       return `tries to move undetected`;
  if (l.includes("sleight"))       return `attempts a careful maneuver`;
  if (l.includes("arcana"))        return `searches their arcane knowledge`;
  if (l.includes("history"))       return `tries to recall what they know`;
  if (l.includes("nature"))        return `reads the signs of the natural world`;
  if (l.includes("religion"))      return `draws on their religious knowledge`;
  if (l.includes("insight"))       return `tries to read the situation`;
  if (l.includes("investigation")) return `examines the area carefully`;
  if (l.includes("medicine"))      return `assesses the situation`;
  if (l.includes("perception"))    return `looks and listens carefully`;
  if (l.includes("persuasion"))    return `tries to make their case`;
  if (l.includes("intimidation"))  return `attempts to assert themselves`;
  if (l.includes("deception"))     return `chooses their words carefully`;
  return `makes a check`;
}

async function rollSkill(skill: (typeof SKILLS)[number], override: RollMode | null = null) {
  const isImmersive =
    campaignStore.activeCampaign?.immersive_rolls && IMMERSIVE_SKILL_KEYS.has(skill.key) && canWhisperDm.value;
  // The features decide the roll (Jack of All Trades, Reliable Talent); it waits for them rather than score short.
  await rolls.settled();
  const answer = rolls.check(skill.ability, skill.key);
  // Every source of advantage or disadvantage, and the player's pick, go in undecided: the dice rules combine them once.
  const args = rolls.args(answer, answer.base, override);
  const name = speakerName(member);

  if (isImmersive) {
    const label = `${skill.label} Check`;
    await sendFlavorMessage(immersiveFlavor(label), skill.label).catch((e) => reportChatFailure(e, "announce the check in the chat"));
    const result = await promptRoll({
      counts: { 20: 1 },
      label,
      ...args,
      recipientUserId: dmUserId.value,
      senderName: name,
    });
    if (result) emit("roll", { label, dice: 0, modifier: args.modifier, total: 0, masked: true });
    return;
  }

  const result = await promptRoll({ counts: { 20: 1 }, label: `${skill.label} Check`, ...args });
  if (!result) return;
  const kept = result.breakdown.find((d) => !d.dropped)!;
  // The label as rolled: it carries the mode the prompt settled on.
  emit("roll", { label: result.label, dice: kept.val, modifier: result.modifier, total: result.total });
}
</script>
