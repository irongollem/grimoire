<template>
  <div class="min-h-dvh bg-background text-foreground lg:flex lg:h-dvh">
    <main
      class="flex min-w-0 flex-1 bg-muted/40 lg:overflow-auto"
      :class="state.bare ? '' : 'p-3 lg:p-4'"
      :aria-busy="busy"
    >
      <div
        class="m-auto grid w-full gap-4"
        :class="cells.length > 1 ? 'sm:grid-cols-2 xl:grid-cols-3' : 'h-full min-h-0 place-items-center'"
      >
        <figure
          v-for="(cell, i) in cells"
          :key="cell.key"
          class="relative flex min-h-0 flex-col items-center justify-center gap-1"
          :class="cells.length > 1 ? '' : 'h-full w-full'"
        >
          <canvas
            :ref="(el) => setCanvas(i, el)"
            width="1600"
            height="1131"
            class="h-auto max-h-full w-auto max-w-full"
            :class="state.bare ? '' : 'shadow-lg'"
            :data-ready="drawn[i] === true && !busy"
            :data-render="renders"
            :aria-label="`${isLand ? 'Land' : 'Town'} map, ${cell.label}`"
          />
          <figcaption v-if="cells.length > 1" class="text-caption text-muted-foreground">
            {{ cell.label }}
          </figcaption>
        </figure>
      </div>
      <div v-if="busy && !state.bare" class="pointer-events-none fixed top-3 left-3">
        <BannerLoader class="h-8" />
      </div>
    </main>

    <aside
      v-if="!state.bare"
      class="flex w-full shrink-0 flex-col gap-5 border-t border-border bg-card p-4 lg:w-80 lg:overflow-y-auto lg:border-t-0 lg:border-l"
    >
      <header>
        <h1 class="text-title">Mapwright bench</h1>
        <p class="text-caption text-muted-foreground">One recipe, any hand. Dev only.</p>
      </header>

      <section class="flex flex-col gap-3">
        <SegmentedControl :model-value="state.maker" :options="makerOptions" block @update:model-value="(maker) => commit({ maker })" />
        <div class="flex items-end gap-2">
          <label class="min-w-0 flex-1">
            <span class="text-eyebrow text-muted-foreground">Seed</span>
            <AppInput v-model.lazy.number="seed" type="number" />
          </label>
          <AppButton variant="outline" size="sm" label="Reroll" @click="reroll" />
        </div>

        <div v-if="!isLand" class="flex flex-col gap-1">
          <div class="flex justify-between">
            <span class="text-eyebrow text-muted-foreground">Population</span>
            <span class="text-label">{{ shown.pop }} souls</span>
          </div>
          <AppRange
            v-model="slider"
            :max="SLIDER_STEPS"
            class="w-full"
            aria-label="Population"
            @commit="(at) => commit({ pop: soulsAtSlider(at) })"
          />
          <div class="flex flex-wrap gap-1">
            <AppButton
              v-for="souls in POPULATION_PRESETS"
              :key="souls"
              variant="subtle"
              size="xs"
              :label="String(souls)"
              :active="shown.pop === souls"
              @click="commit({ pop: souls })"
            />
          </div>
        </div>

        <div v-for="s in sliders" :key="s.key" class="flex flex-col gap-1">
          <div class="flex justify-between">
            <span class="text-eyebrow text-muted-foreground">{{ s.label }}</span>
            <span class="text-label">{{ readout(s.key) }}</span>
          </div>
          <AppRange
            :model-value="Math.round((shown[s.key] ?? 0.5) * 100)"
            class="w-full"
            :aria-label="s.label"
            @update:model-value="(v: number) => (live = { ...live, [s.key]: v / 100 })"
            @commit="(v) => commit({ [s.key]: v / 100 })"
          />
          <AppCheckbox
            v-if="s.key === 'order'"
            :model-value="shown.order === null"
            label="Let the town choose"
            @update:model-value="(auto) => commit({ order: auto ? null : 0.5 })"
          />
        </div>
      </section>

      <section class="flex flex-col gap-3">
        <SegmentedControl :model-value="state.hand" :options="handOptions" block @update:model-value="(hand) => commit({ hand })" />
        <SegmentedControl :model-value="state.paint" :options="paintOptions" block @update:model-value="(paint) => commit({ paint })" />
        <SegmentedControl :model-value="state.culture" :options="cultureOptions" block @update:model-value="(culture) => commit({ culture })" />
        <SegmentedControl :model-value="state.decline" :options="declineOptions" block @update:model-value="(decline) => commit({ decline })" />
        <SegmentedControl
          v-if="state.decline !== 'none'"
          :model-value="state.cause ?? 'none'"
          :options="causeOptions"
          block
          @update:model-value="(cause) => commit({ cause: cause === 'none' ? undefined : cause })"
        />
        <template v-if="isLand">
          <SegmentedControl :model-value="String(state.realms)" :options="realmOptions" block @update:model-value="(realms) => commit({ realms: Number(realms) })" />
          <SegmentedControl :model-value="climateName" :options="climateOptions" block @update:model-value="pickClimate" />
          <SegmentedControl :model-value="state.zoning" :options="zoningOptions" block @update:model-value="(zoning) => commit({ zoning })" />
        </template>
        <SegmentedControl :model-value="state.light" :options="lightOptions" block @update:model-value="(light) => commit({ light })" />
        <SegmentedControl :model-value="state.season" :options="seasonOptions" block @update:model-value="(season) => commit({ season })" />
        <SegmentedControl :model-value="state.water" :options="waterOptions" block @update:model-value="(water) => commit({ water })" />
        <SegmentedControl :model-value="state.units" :options="unitOptions" block @update:model-value="(units) => commit({ units })" />
        <div class="flex flex-wrap gap-4">
          <AppCheckbox :model-value="state.labels" label="Labels" @update:model-value="(labels) => commit({ labels })" />
          <AppCheckbox :model-value="state.furniture" label="Furniture" @update:model-value="(furniture) => commit({ furniture })" />
        </div>
        <SegmentedControl v-if="!isLand" :model-value="state.grid ?? 'one'" :options="sheetOptions" block @update:model-value="pickSheet" />
        <AppButton variant="primary" label="Download PNG" :loading="saving" @click="download" />
      </section>

      <section class="flex flex-col gap-2 border-t border-border pt-4">
        <p v-if="failure" class="text-caption text-destructive" role="alert">{{ failure }}</p>
        <LoadingSpinner v-if="!result && !failure" :message="isLand ? 'Surveying the land' : 'Surveying the town'" />
        <template v-if="result">
          <dl class="grid grid-cols-2 gap-x-3 text-caption">
            <template v-for="[term, value] in facts" :key="term">
              <dt class="text-muted-foreground">{{ term }}</dt>
              <dd class="text-right tabular-nums">{{ value }}</dd>
            </template>
          </dl>
          <div v-for="[title, entries] in reports" :key="title">
            <h2 class="text-eyebrow text-muted-foreground">{{ title }} ({{ entries.length }})</h2>
            <p class="text-caption break-words">{{ entries.length ? entries.join(", ") : "none" }}</p>
          </div>
        </template>
      </section>
    </aside>
  </div>
</template>

<script setup lang="ts">
/**
 * The ink renderer's workbench (#1456), dev and preview builds only. The address holds every setting
 * (devQuery.ts) and `window.__mapwright` lets a headless browser wait for a drawing and take it away.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type ComponentPublicInstance } from "vue";
import { useRoute, useRouter } from "vue-router";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import AppButton from "@/components/common/controls/AppButton.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppInput from "@/components/common/controls/AppInput.vue";
import AppRange from "@/components/common/controls/AppRange.vue";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import { CULTURES, DECLINES, DECLINE_CAUSES, HANDS, LIGHTS, PAINTS, SEASONS, SHEET_HEIGHT, SHEET_WIDTH, WATER_KINDS } from "@/mapwright/public/ink";
import { createInkClient, InkSupersededError, type LandRenderResult, type RenderResult } from "@/mapwright/public/inkClient";
import { LAND_CLIMATES, MAX_REALMS, MIN_REALMS, ZONINGS } from "@/mapwright/public/land";
import { SLIDER_STEPS, sliderAtSouls, soulsAtSlider } from "@/mapwright/lib/town/populationScale";
import { landJobOf } from "@/mapwright/views/devLandJob";
import {
  GRIDS,
  MAKERS,
  POPULATION_PRESETS,
  UNITS,
  parseDevQuery,
  serialiseDevQuery,
  type DevState,
  type Grid,
} from "@/mapwright/views/devQuery";

type Quality = "draft" | "final";
const PHASES = ["model", "scene", "base", "ink", "letters"] as const;

const SLIDERS = [
  { key: "order", label: "Order" },
  { key: "sprawl", label: "Sprawl" },
  { key: "fort", label: "Fortification" },
  { key: "green", label: "Greenery" },
] as const;
const LAND_SLIDERS = [
  { key: "landmass", label: "Landmass" },
  { key: "broken", label: "Broken" },
  { key: "settled", label: "Settled" },
  { key: "rugged", label: "Rugged" },
  { key: "wet", label: "Wet" },
  { key: "wooded", label: "Wooded" },
  { key: "contested", label: "Contested" },
  { key: "growth", label: "Year" },
] as const;
type SliderKey = (typeof SLIDERS)[number]["key"] | (typeof LAND_SLIDERS)[number]["key"];

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const options = <T extends string>(values: readonly T[]) => values.map((value) => ({ value, label: capital(value) }));
const handOptions = options(HANDS);
const paintOptions = options(PAINTS);
const cultureOptions = options(CULTURES);
const declineOptions = options(DECLINES);
const causeOptions = options(["none", ...DECLINE_CAUSES] as const);
const realmOptions = Array.from({ length: MAX_REALMS - MIN_REALMS + 1 }, (_, i) => ({ value: String(MIN_REALMS + i), label: String(MIN_REALMS + i) }));
const lightOptions = options(LIGHTS);
const seasonOptions = options(SEASONS);
const waterOptions = options(WATER_KINDS);
const unitOptions = options(UNITS);
const sheetOptions = options(["one", ...GRIDS] as const);
const makerOptions = options(MAKERS);
const zoningOptions = options(ZONINGS);
const climateNames = Object.keys(LAND_CLIMATES) as (keyof typeof LAND_CLIMATES)[];
const climateOptions = options(climateNames);

const route = useRoute();
const router = useRouter();
const client = createInkClient();

const state = computed(() => parseDevQuery(route.query));
/** What a slider holds while it is being dragged; the address takes it on release. */
const live = ref<Partial<DevState>>({});
const shown = computed<DevState>(() => ({ ...state.value, ...live.value }));
const isLand = computed(() => state.value.maker === "land");
const sliders = computed(() => (isLand.value ? LAND_SLIDERS : SLIDERS));
/** The preset the land's climate is, or none when it is a hand-typed pair. */
const climateName = computed(
  () => climateNames.find((name) => LAND_CLIMATES[name].north === shown.value.climate.north && LAND_CLIMATES[name].south === shown.value.climate.south) ?? "",
);
const quality = computed<Quality>(() => (Object.keys(live.value).length ? "draft" : "final"));

async function commit(patch: Partial<DevState>) {
  await router.replace({ query: serialiseDevQuery({ ...shown.value, ...patch }) });
  live.value = {};
}

const slider = computed({
  get: () => sliderAtSouls(shown.value.pop),
  set: (position) => (live.value = { ...live.value, pop: soulsAtSlider(position) }),
});

const seed = computed<number | null>({
  get: () => state.value.seed,
  // An emptied box keeps the seed it had.
  set: (value) => {
    if (value !== null) commit({ seed: value });
  },
});

function reroll() {
  commit({ seed: Math.floor(Math.random() * 1_000_000) });
}

function pickSheet(value: Grid | "one") {
  commit({ grid: value === "one" ? null : value });
}

function pickClimate(value: string) {
  const name = climateNames.find((preset) => preset === value);
  if (name) commit({ climate: { ...LAND_CLIMATES[name] } });
}

function readout(key: SliderKey): string {
  const value = shown.value[key];
  return value === null ? "auto" : value.toFixed(2);
}

const cells = computed(() => {
  const s = shown.value;
  if (s.grid === "hands") {
    return HANDS.map((hand) => ({ key: hand, label: capital(hand), state: { ...s, hand } }));
  }
  if (s.maker === "land") return [{ key: "one", label: "land", state: s }];
  if (s.grid === "sizes") {
    return POPULATION_PRESETS.map((pop) => ({ key: `p${pop}`, label: `${pop} souls`, state: { ...s, pop } }));
  }
  return [{ key: "one", label: `${s.pop} souls`, state: s }];
});

const canvases: (HTMLCanvasElement | undefined)[] = [];
function setCanvas(index: number, el: Element | ComponentPublicInstance | null) {
  canvases[index] = el instanceof HTMLCanvasElement ? el : undefined;
}

function townJob(of: DevState, ratio: number, output: "bitmap" | "png", detail: Quality) {
  return {
    recipe: {
      seed: of.seed,
      population: of.pop,
      order: of.order,
      sprawl: of.sprawl,
      fortification: of.fort,
      greenery: of.green,
      strokes: [],
      pins: [],
      locks: [],
    },
    options: {
      hand: of.hand,
      paint: of.paint,
      culture: of.culture,
      decline: of.decline,
      ...(of.cause && { cause: of.cause }),
      ...(of.scars.length && { scars: of.scars }),
      mood: { light: of.light, season: of.season, water: of.water },
      units: of.units,
      labels: of.labels,
      furniture: of.furniture,
      pins: [],
      title: {},
    },
    size: { width: SHEET_WIDTH, height: SHEET_HEIGHT },
    pixelRatio: detail === "draft" ? 1 : ratio,
    view: of.view,
    output,
    quality: detail,
  };
}

const screenRatio = () => state.value.ratio ?? (state.value.grid ? 1 : Math.min(window.devicePixelRatio, 2));

/** What a draw hands the renderer and gets back: the one place the two makers part ways. */
function render(of: DevState, ratio: number, output: "bitmap" | "png", detail: Quality, onPhase?: (phase: (typeof PHASES)[number]) => void) {
  return of.maker === "land"
    ? client.renderLand(landJobOf(of, ratio, output, detail), onPhase)
    : client.render(townJob(of, ratio, output, detail), onPhase);
}

const busy = ref(true);
const drawn = ref<boolean[]>([]);
const renders = ref(0);
const failure = ref("");
const result = shallowRef<RenderResult | LandRenderResult | null>(null);
const timings: Record<string, number> = {};
let waiting: (() => void)[] = [];

async function draw() {
  busy.value = true;
  failure.value = "";
  drawn.value = [];
  await nextTick();
  try {
    for (const [i, cell] of cells.value.entries()) {
      const started = performance.now();
      let mark = started;
      // A layer the renderer kept sends no phase, so last time's figure must not stand.
      for (const phase of PHASES) delete timings[phase];
      const answer = await render(cell.state, screenRatio(), "bitmap", quality.value, (phase) => {
        const now = performance.now();
        timings[phase] = now - mark;
        mark = now;
      });
      const canvas = canvases[i];
      if (!answer.bitmap || !canvas) throw new Error("The renderer answered without a picture.");
      canvas.width = answer.bitmap.width;
      canvas.height = answer.bitmap.height;
      canvas.getContext("2d")?.drawImage(answer.bitmap, 0, 0);
      answer.bitmap.close();
      timings.total = performance.now() - started;
      result.value = answer;
      drawn.value[i] = true;
    }
    renders.value += 1;
  } catch (error) {
    // A newer draw has taken over and finishes the job.
    if (error instanceof InkSupersededError) return;
    failure.value = error instanceof Error ? error.message : String(error);
  }
  busy.value = false;
  await nextTick();
  for (const done of waiting) done();
  waiting = [];
}

/** Everything that changes the picture, and nothing that only changes the page around it. */
const request = computed(() =>
  JSON.stringify([quality.value, state.value.grid, cells.value.map((cell) => (cell.state.maker === "land" ? landJobOf(cell.state, screenRatio(), "bitmap", quality.value) : townJob(cell.state, screenRatio(), "bitmap", quality.value)))]),
);
watch(request, draw);

function ready(): Promise<void> {
  if (!busy.value) return failure.value ? Promise.reject(new Error(failure.value)) : Promise.resolve();
  return new Promise<void>((resolve) => waiting.push(resolve)).then(ready);
}

async function png(ratio?: number): Promise<string> {
  const answer = await render(shown.value, ratio ?? screenRatio(), "png", "final");
  const blob = answer.png;
  if (!blob) throw new Error("The renderer answered without a PNG.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const saving = ref(false);
async function download() {
  saving.value = true;
  try {
    const link = document.createElement("a");
    link.href = await png();
    link.download = isLand.value
      ? `mapwright-land-${state.value.seed}-${state.value.hand}-${state.value.paint}.png`
      : `mapwright-${state.value.seed}-${state.value.pop}-${state.value.hand}-${state.value.paint}.png`;
    link.click();
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error);
  } finally {
    saving.value = false;
  }
}

const facts = computed<[string, string | number][]>(() => {
  const r = result.value;
  if (!r) return [];
  const rows: [string, string | number][] =
    "land" in r
      ? [
          ["Land", r.name],
          ["Year", r.growth],
          ["Settlements", r.land.settlements],
          ["Roads", r.land.roads],
          ["Rivers", r.land.rivers],
          ["Realms", r.land.realms],
          ["Hamlets", r.detail?.hamlets ?? 0],
          ["Brooks", r.detail?.brooks ?? 0],
          ["Fields", r.detail?.fields ?? 0],
          ["Drawing ops", r.counts.ops],
        ]
      : [
          ["Souls", Math.round(r.souls)],
          ["Band", r.band],
          ["Buildings", r.counts.buildings],
          ["Drawing ops", r.counts.ops],
        ];
  for (const phase of [...PHASES, "total"]) {
    const ms = timings[phase];
    if (ms !== undefined) rows.push([`${capital(phase)} ms`, Math.round(ms)]);
  }
  return rows;
});

const reports = computed<[string, string[]][]>(() => {
  const r = result.value;
  if (!r) return [];
  const common: [string, string[]][] = [
    ["Dropped labels", r.dropped],
    ["Missing fonts", r.fontsMissing],
  ];
  return "notes" in r ? [...common, ["Model notes", r.notes.map((note) => `${note.kind} ${note.ref}`)]] : common;
});

declare global {
  interface Window {
    __mapwright?: {
      ready: typeof ready;
      png: typeof png;
      timings: Record<string, number>;
      readonly result: RenderResult | LandRenderResult | null;
    };
  }
}

onMounted(() => {
  window.__mapwright = {
    ready,
    png,
    timings,
    get result() {
      return result.value;
    },
  };
  draw();
});

onBeforeUnmount(() => {
  delete window.__mapwright;
  client.dispose();
});
</script>
