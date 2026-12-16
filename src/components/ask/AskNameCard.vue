<template>
  <div class="flex flex-col gap-2" data-testid="ask-name-card">
    <section class="flex flex-col gap-2.5 border border-border bg-card px-3 py-2.5" aria-label="Name">
      <h3 class="text-label-lg font-semibold text-gold-500">Name</h3>

      <p v-if="failed" role="alert" class="text-caption text-destructive" data-testid="ask-name-failed">{{ auth.isPlayer ? "Cultures" : "Cultures, places or people" }} could not be read. Try again.</p>
      <ListSkeleton v-else-if="!cultures.loaded.value || context.loading.value" variant="rows" :count="3" :columns="1" />

      <div v-else-if="cultures.cultures.value.length === 0" class="flex flex-col items-start gap-2" data-testid="ask-name-no-culture">
        <p class="text-body text-foreground">{{ auth.isPlayer ? "Your DM hasn't switched on Grimoire Names for this campaign." : "Grimoire Names isn't switched on for this campaign." }}</p>
        <p v-if="cultures.switchFailed.value" role="alert" class="text-caption text-destructive">It could not be switched on. Try again.</p>
        <AppButton v-if="auth.isDM" variant="primary" size="sm" :label="cultures.switching.value ? 'Switching on…' : 'Switch it on'" :loading="cultures.switching.value" data-testid="ask-name-switch-on" @click="switchOn" />
      </div>

      <template v-else>
        <div class="grid grid-cols-1 gap-2 md:grid-cols-3">
          <label class="flex min-w-0 flex-col gap-1">
            <span class="text-eyebrow uppercase text-muted-foreground">Species</span>
            <AppSelect v-model="speciesValue" block aria-label="Species" data-testid="ask-name-species">
              <option v-for="s in context.speciesOptions.value" :key="s.value" :value="s.value">{{ s.label }}</option>
            </AppSelect>
          </label>
          <label class="flex min-w-0 flex-col gap-1">
            <span class="text-eyebrow uppercase text-muted-foreground">Biome</span>
            <AppSelect v-model="biomeValue" block aria-label="Biome" data-testid="ask-name-biome">
              <option value="">Not set</option>
              <option v-for="b in BIOMES" :key="b" :value="b">{{ capitalise(b) }}</option>
            </AppSelect>
          </label>
          <label class="flex min-w-0 flex-col gap-1">
            <span class="text-eyebrow uppercase text-muted-foreground">Era</span>
            <AppSelect v-model="ui.nameEra" block aria-label="Era" data-testid="ask-name-era" @update:model-value="cultureChoice = AUTO">
              <option v-for="e in ERAS" :key="e" :value="e">{{ capitalise(e) }}</option>
            </AppSelect>
          </label>
        </div>

        <p class="text-body text-foreground" data-testid="ask-name-culture">
          Culture: <b class="font-semibold">{{ cultureLabel }}</b>
          <span v-if="originParenthetical" class="text-muted-foreground"> ({{ originParenthetical }})</span>
          <AppButton variant="link" size="inline-caption" class="ml-1.5" :label="changing ? 'done' : 'change'" data-testid="ask-name-change" @click="changing = !changing" />
        </p>
        <p v-if="fallbackNote" class="text-caption italic text-muted-foreground" data-testid="ask-name-fallback">{{ fallbackNote }}</p>
        <AppSelect v-if="changing" v-model="cultureOption" block aria-label="Culture" data-testid="ask-name-culture-pick" @update:model-value="changing = false">
          <option :value="AUTO">{{ autoLabel }}</option>
          <option v-if="engine === 'invented' && showWholeScope" :value="WHOLE">Learned from the whole campaign · {{ nameCount(context.wholeScope.value.names.length) }}</option>
          <optgroup v-for="group in cultures.groups.value" :key="group.label" :label="group.label">
            <option v-for="c in group.cultures" :key="c.id" :value="c.id">{{ c.name }}</option>
          </optgroup>
        </AppSelect>

        <div class="flex flex-col gap-1">
          <span class="text-eyebrow uppercase text-muted-foreground">Kind</span>
          <div class="flex flex-wrap gap-1.5" role="group" aria-label="Kind" data-testid="ask-name-kind">
            <AppButton v-for="o in KIND_OPTIONS" :key="o.value" variant="subtle" size="xs" shape="pill" :active="ui.nameKind === o.value" :aria-pressed="ui.nameKind === o.value" :label="o.label" @click="ui.nameKind = o.value" />
          </div>
        </div>
        <div class="flex flex-col gap-1">
          <span class="text-eyebrow uppercase text-muted-foreground">Names from</span>
          <div class="flex flex-wrap gap-1.5" role="group" aria-label="Names from" data-testid="ask-name-engine">
            <AppButton v-for="o in ENGINE_OPTIONS" :key="o.value" variant="subtle" size="xs" shape="pill" :active="ui.nameEngine === o.value" :aria-pressed="ui.nameEngine === o.value" :label="o.label" @click="ui.nameEngine = o.value" />
          </div>
        </div>
      </template>
    </section>

    <template v-if="ready">
      <p v-if="shown.length === 0" class="text-caption italic text-muted-foreground" data-testid="ask-name-empty">This culture has too few parts to build names.</p>
      <template v-else>
        <p v-if="engine === 'meaningful'" class="text-caption text-muted-foreground" data-testid="ask-name-hint">Press a part to swap it</p>
        <ul class="flex flex-col gap-1.5" data-testid="ask-name-list">
          <li
            v-for="(name, i) in shown"
            :key="i"
            class="flex items-start gap-2 border bg-card px-3 py-2"
            :class="picked === i ? 'border-primary bg-primary/10' : 'border-border'"
            :data-picked="picked === i ? 'true' : undefined"
            data-testid="ask-name-row"
          >
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <button type="button" class="w-full text-left text-heading-sm font-semibold text-foreground" :aria-pressed="picked === i" data-testid="ask-name-pick" @click="picked = picked === i ? null : i">{{ name.text }}</button>
              <p v-if="name.engine === 'invented'" class="text-caption italic text-muted-foreground" data-testid="ask-name-invented">invented · no meaning</p>
              <p v-else class="text-caption leading-relaxed text-muted-foreground" data-testid="ask-name-parts">
                <template v-for="(word, wi) in name.words" :key="wi">
                  <span v-if="wi > 0"> · </span>
                  <template v-for="(part, pi) in word.parts" :key="pi">
                    <span v-if="pi > 0"> + </span>
                    <button type="button" class="underline decoration-dotted underline-offset-2 hover:text-foreground" :aria-label="`Swap ${part.text}`" data-testid="ask-name-part" @click="swap(i, wi, pi)">{{ part.text }}<template v-if="part.concept !== ''"> ({{ part.concept }})</template></button>
                  </template>
                </template>
              </p>
            </div>
            <AppButton variant="ghost" size="icon-xs" :icon="copiedAt === i ? IconCheck : IconCopy" :aria-label="copiedAt === i ? 'Copied' : `Copy ${name.text}`" data-testid="ask-name-copy" @click="copy(i)" />
          </li>
        </ul>
      </template>

      <div class="sticky -bottom-3 -mx-3 -mb-3 flex flex-col gap-1.5 border-t border-border bg-card px-3 pb-3 pt-2" data-testid="ask-name-foot">
        <div class="flex gap-2">
          <AppButton v-if="!auth.isPlayer" variant="primary" size="body" class="flex-1" label="Use for a new NPC" :disabled="shown.length === 0" data-testid="ask-name-use" @click="useForNpc" />
          <AppButton v-else-if="nameForm" variant="primary" size="body" class="flex-1" label="Use this name" :disabled="shown.length === 0" data-testid="ask-name-use-this" @click="useThisName" />
          <AppButton v-else variant="primary" size="body" class="flex-1" :label="copiedAt === (picked ?? 0) ? 'Copied' : 'Copy name'" :disabled="shown.length === 0" data-testid="ask-name-copy-picked" @click="copy(picked ?? 0)" />
          <AppButton variant="outline" size="body" class="flex-1" label="Roll 6 more" data-testid="ask-name-again" @click="emit('again')" />
        </div>
        <p class="text-caption italic text-muted-foreground" data-testid="ask-name-caption">From {{ origin }}. Press a name to pick it; its icon copies it.</p>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * The Name card in the thread (#1449, design frame 12): Species, Biome and Era pick a culture (a place, a faction or a
 * species may pin one), the Kind and the engine shape the names, and six names come back with the parts they were built
 * from. Free: nothing here asks a model. The six names are a pure function of the item's seed and the picks, so a
 * re-render never rerolls them; only "Roll 6 more" (a new seed) and a press on one part (that part alone) change them.
 */
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRouter } from "vue-router";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import type { AskItem } from "@/composables/ask/askItems";
import { useNameContext, HUMAN } from "@/composables/names/useNameContext";
import { useNameCultures } from "@/composables/names/useNameCultures";
import { useIsMobile } from "@/composables/useBreakpoint";
import { useToast } from "@/composables/useToast";
import { IconCheck, IconCopy } from "@/lib/icons";
import { BIOMES, type Biome } from "@/lib/names/biome";
import { ERAS } from "@/lib/names/eras";
import { automaticCulture } from "@/lib/names/automatic";
import { buildInvented } from "@/lib/names/invented";
import { learnFrom, trainingFromCulture } from "@/lib/names/learned";
import { buildNames, swapPart } from "@/lib/names/meaningful";
import type { BuiltName, NameCulture, NameKind } from "@/lib/names/types";
import { useAuthStore } from "@/stores/auth";
import { useAskUiStore, type NameEngine } from "@/stores/ui/ask";
import { CHARACTER_NAME_FORM, useAskFormFillStore } from "@/stores/ui/askFormFill";

const { item } = defineProps<{ item: Extract<AskItem, { kind: "names" }> }>();
const emit = defineEmits<{ again: [] }>();

const COUNT = 6;
/** The culture option that follows the picks (and, for the Invented engine, learns from this place or faction). */
const AUTO = "auto";
/** The Invented engine's second learned choice: every name in the campaign. */
const WHOLE = "learned-campaign";

const KIND_OPTIONS: { value: NameKind; label: string }[] = [
  { value: "given", label: "Given" },
  { value: "family", label: "Family" },
  { value: "both", label: "Both" },
];
const ENGINE_OPTIONS: { value: NameEngine; label: string }[] = [
  { value: "meaningful", label: "Meaningful" },
  { value: "invented", label: "Invented" },
];

const ui = useAskUiStore();
const auth = useAuthStore();
const router = useRouter();
const toast = useToast();
const isMobile = useIsMobile();
const cultures = useNameCultures();
const context = useNameContext();

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const nameCount = (n: number) => `${n} name${n === 1 ? "" : "s"}`;

const engine = computed(() => ui.nameEngine);
const failed = computed(() => cultures.failed.value || context.failed.value);
const ready = computed(() => !failed.value && cultures.loaded.value && !context.loading.value && cultures.cultures.value.length > 0);

// ── the picks ────────────────────────────────────────────────────────────────

const speciesPick = ref<string | null>(null);
const biomePick = ref<string | null>(null);
/** `AUTO`, `WHOLE`, or a culture's id: what the card was opened on (`item.cultureId`) or the DM chose with "change". Picking a species, biome or era starts over. */
const cultureChoice = ref<string>(item.cultureId ?? AUTO);
const changing = ref(false);

const speciesValue = computed<string>({
  get: () => speciesPick.value ?? context.defaultSpecies.value,
  set: (v) => { speciesPick.value = v; cultureChoice.value = AUTO; },
});
const biomeValue = computed<string>({
  get: () => biomePick.value ?? context.biome.value ?? "",
  set: (v) => { biomePick.value = v; cultureChoice.value = AUTO; },
});
const speciesRow = computed(() => context.speciesOptions.value.find((s) => s.value === speciesValue.value) ?? { value: HUMAN, label: "Human", cultureId: null });
const biome = computed<Biome | null>(() => BIOMES.find((b) => b === biomeValue.value) ?? null);
// A pick of species, biome or era starts over on Automatic. Only a pick does: the species' default arriving when the page's
// reads land is not one, and must not undo a culture the card was opened on.

/** What the Culture pick shows: a Learned choice reads as AUTO under Invented, and any learned choice is nothing under Meaningful. */
const cultureOption = computed<string>({
  get: () => (engine.value === "meaningful" && cultureChoice.value === WHOLE ? AUTO : cultureChoice.value),
  set: (v) => { cultureChoice.value = v; },
});

// ── the culture ──────────────────────────────────────────────────────────────

const automatic = computed(() =>
  automaticCulture({
    pins: context.pins.value,
    speciesCultureId: speciesRow.value.cultureId,
    biome: biome.value,
    era: ui.nameEra,
    cultureById: cultures.cultureById,
    all: cultures.cultures.value,
  }),
);
const manual = computed(() => (cultureChoice.value === AUTO || cultureChoice.value === WHOLE ? null : cultures.cultureById(cultureChoice.value)));
const culture = computed<NameCulture | null>(() => manual.value ?? automatic.value.culture);

const biomeEra = computed(() => `${capitalise(biome.value ?? "grassland")} · ${capitalise(ui.nameEra)}`);
/** Where the culture came from, for the line's parenthesis and the foot's caption. */
const automaticOrigin = computed(() => {
  if (automatic.value.from === "pin") return automatic.value.pinLabel ?? "";
  if (automatic.value.from === "species") return speciesRow.value.label;
  return biomeEra.value;
});
const origin = computed(() => {
  if (manual.value) return "your pick";
  return learned.value?.ok ? `the names in ${learned.value.scope.label}` : automaticOrigin.value;
});

// ── learning from the world (Invented only) ─────────────────────────────────

const showWholeScope = computed(() => context.defaultScope.value.label !== context.wholeScope.value.label);
const learned = computed(() => {
  // A player has no names of the world to learn from: their chain trains on the culture's own parts.
  if (auth.isPlayer || engine.value !== "invented" || manual.value) return null;
  const scope = cultureChoice.value === WHOLE ? context.wholeScope.value : context.defaultScope.value;
  return { scope, ...learnFrom(scope.names) };
});
const learnedLabel = computed(() => `Learned from ${learned.value?.scope.label ?? context.defaultScope.value.label}`);
const autoLabel = computed(() =>
  engine.value === "invented" && !auth.isPlayer ? `${learnedLabel.value} · ${nameCount(context.defaultScope.value.names.length)}` : `Automatic · from ${automaticOrigin.value}`,
);
const cultureLabel = computed(() => (learned.value?.ok ? learnedLabel.value : (culture.value?.name ?? "")));
const originParenthetical = computed(() => {
  if (learned.value?.ok) return nameCount(learned.value.count);
  return learned.value || manual.value ? null : automaticOrigin.value;
});
const fallbackNote = computed(() =>
  learned.value && !learned.value.ok
    ? `${learnedLabel.value} needs about a dozen names (has ${learned.value.count}): using ${culture.value?.name ?? "a culture"}.`
    : null,
);

/** The chain's training words: what the world supplied once enough of it did, else the culture's own parts. */
const culturePart = computed(() => (culture.value ? trainingFromCulture(culture.value) : []));
const training = computed(() => (learned.value?.ok ? learned.value.training : culturePart.value));

// ── the names ────────────────────────────────────────────────────────────────

const base = computed<BuiltName[]>(() => {
  const found = culture.value;
  if (!ready.value || found === null) return [];
  const common = { kind: ui.nameKind, count: COUNT, seed: item.seed, avoid: context.avoid.value };
  return engine.value === "meaningful" ? buildNames(found, common) : buildInvented({ ...common, training: training.value });
});
const swapped = ref<Record<number, BuiltName>>({});
const picked = ref<number | null>(null);
watch(base, () => {
  swapped.value = {};
  picked.value = null;
});
const shown = computed(() => base.value.map((n, i) => swapped.value[i] ?? n));

/** A seed for one press, drawn when it is pressed and never while drawing. */
const pressSeed = () => Math.floor(Math.random() * 0x7fffffff);
function swap(index: number, word: number, part: number) {
  const found = culture.value;
  const name = shown.value[index];
  if (found === null || name === undefined) return;
  swapped.value = { ...swapped.value, [index]: swapPart(name, found, { word, part }, pressSeed(), context.avoid.value) };
}

// ── hand-offs ────────────────────────────────────────────────────────────────

const copiedAt = ref<number | null>(null);
async function copy(index: number) {
  try {
    await navigator.clipboard.writeText(shown.value[index].text);
  } catch (cause) {
    toast.error(toast.fromError(cause));
    return;
  }
  copiedAt.value = index;
  if (copiedTimer !== null) clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => { if (copiedAt.value === index) copiedAt.value = null; }, 2000);
}
// A timer left running would write to a card that is gone.
let copiedTimer: ReturnType<typeof setTimeout> | null = null;
onBeforeUnmount(() => { if (copiedTimer !== null) clearTimeout(copiedTimer); });

/** The character form open on a player's screen, if any: the name goes into its field. */
const forms = useAskFormFillStore();
const nameForm = computed(() => forms.newest<string, unknown>(CHARACTER_NAME_FORM));

/** The picked name, else the first. */
function useThisName() {
  const name = shown.value[picked.value ?? 0];
  if (name === undefined || nameForm.value === null) return;
  nameForm.value.apply(name.text);
  // On a phone the Familiar is a sheet over the form.
  if (isMobile.value) ui.closePanel();
}

/** The picked name, else the first: the new NPC's form opens with it in the name field. */
async function useForNpc() {
  const name = shown.value[picked.value ?? 0];
  if (name === undefined) return;
  await router.push({ path: "/npcs/new", query: { name: name.text } });
  // On a phone the Familiar is a sheet over the page: left open, the form would open out of sight behind it.
  if (isMobile.value) ui.closePanel();
}

async function switchOn() {
  try {
    await cultures.switchOn();
  } catch {
    // `switchFailed` says so on the card.
  }
}
</script>
