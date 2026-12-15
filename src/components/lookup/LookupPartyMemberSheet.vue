<template>
  <p class="text-body italic text-muted-foreground">{{ line }}</p>
  <template v-if="portrait.src">
    <PortraitOnRequest v-if="lowArt" :src="portrait.src" :alt="portrait.alt" class="self-start" />
    <div v-else class="aspect-3/4 w-32 overflow-hidden rounded-lg">
      <FocalImage
        record
        :src="portrait.src"
        :focal-point="portrait.focalPoint"
        format="portrait"
        :lightbox="true"
        :alt="portrait.alt"
        ai-badge="right"
      />
    </div>
  </template>
  <dl class="grid grid-cols-2 gap-2">
    <div v-for="stat in stats" :key="stat.label" class="flex flex-col rounded-md border border-border px-2 py-1.5" :title="stat.title">
      <dt class="text-eyebrow text-muted-foreground">{{ stat.label }}</dt>
      <dd class="text-heading-sm font-bold text-foreground">{{ stat.value }}</dd>
      <dd v-if="stat.note" class="text-caption text-muted-foreground">{{ stat.note }}</dd>
    </div>
  </dl>
  <div v-if="conditions.length" class="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="lookup-conditions">
    <template v-for="c in conditions" :key="c.name">
      <LookupName v-if="c.subject" :subject="c.subject" class="text-body text-destructive">{{ c.label }}</LookupName>
      <span v-else class="text-body text-destructive">{{ c.label }}</span>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import LookupName from "@/components/common/entity/LookupName.vue";
import FocalImage from "@/components/common/media/FocalImage.vue";
import PortraitOnRequest from "@/components/common/media/PortraitOnRequest.vue";
import { useCharacterClasses } from "@/composables/party/useCharacterClasses";
import { useFormPortraits } from "@/composables/party/useFormPortraits";
import { useMemberVitals } from "@/composables/party/useMemberVitals";
import { useSpecies } from "@/composables/rules/useSpecies";
import { useTableRuleset } from "@/composables/rules/useRuleset";
import { useLowArt } from "@/composables/useLowArt";
import { classLabel } from "@/lib/party/classLabel";
import type { LookupSubject } from "@/lib/search/lookupSubject";
import { getConditionDescription } from "@/rules/conditions";
import type { PartyMember } from "@/types/party.types";

const { member } = defineProps<{ member: PartyMember }>();

const { lowArt } = useLowArt();
const { ruleset } = useTableRuleset();
const { wildshape, armorClass, speed, passivePerception, hp } = useMemberVitals(() => member);
const { data: species } = useSpecies(computed(() => member.species_id ?? ""));
const { data: classRows } = useCharacterClasses(computed(() => member.id));
const portraitOf = useFormPortraits(() => [member.wildshape_state]);
const portrait = computed(() => portraitOf(member, member.wildshape_state));

const line = computed(() =>
  [species.value?.name, member.subrace, classLabel(classRows.value, { subclass: true }), `Level ${member.level}`]
    .filter(Boolean)
    .join(" · "),
);

const stats = computed<{ label: string; value: string; note?: string; title?: string }[]>(() => [
  {
    label: "HP",
    value: `${hp.value.current} / ${hp.value.max}`,
    title: hp.value.tip,
    note: [hp.value.temp > 0 ? `+${hp.value.temp} temp` : null, wildshape.value ? `As ${wildshape.value.beast_name}` : null]
      .filter(Boolean)
      .join(" · "),
  },
  { label: "AC", value: String(armorClass.value) },
  { label: "Speed", value: speed.value.walk, note: speed.value.others ?? undefined, title: speed.value.tip },
  { label: "Passive Perception", value: String(passivePerception.value) },
]);

// A condition of the table's own has no rules text, so it has nothing to read.
const conditions = computed(() =>
  member.conditions.map(({ name, level }) => ({
    name,
    label: level ? `${name} ${level}` : name,
    // The rules answer a name they do not know with the name itself.
    subject: getConditionDescription(name, ruleset.value, level) !== name
      ? ({ kind: "condition", name, level } satisfies LookupSubject)
      : null,
  })),
);
</script>
