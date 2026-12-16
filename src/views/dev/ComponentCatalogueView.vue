<template>
  <div class="min-h-screen bg-background p-6 flex flex-col gap-8">
    <header class="flex flex-wrap items-end gap-4 border-b border-border pb-4">
      <div class="mr-auto">
        <h1 class="text-title text-foreground">Component catalogue</h1>
        <p class="text-caption text-muted-foreground max-w-2xl">
          Every variant and size of the shared control primitives, rendered in the real app
          build. Dev-only: this route does not exist in production. Drive it headlessly with
          <code class="text-caption-sm">?theme=&lt;id&gt;</code>.
        </p>
      </div>
      <label class="flex items-center gap-2">
        <span class="text-eyebrow font-semibold text-muted-foreground">Theme</span>
        <AppSelect v-model="theme" size="md" aria-label="Theme">
          <option v-for="t in themes" :key="t.id" :value="t.id">{{ t.label }}</option>
        </AppSelect>
      </label>
    </header>

    <!-- The matrix. Rows are variants, columns are sizes; both come from the
         enumerations in appButtonVariants.ts, which a compile-time assertion keeps
         in step with the cva config — so a new variant cannot go unrendered. -->
    <CatalogueSection
      title="AppButton: variant × size"
      note="Every cell is one button. A missing row or column means the enumeration and the cva config have diverged, which will not compile."
    >
      <div class="overflow-x-auto">
        <table class="border-separate border-spacing-3">
          <thead>
            <tr>
              <th class="text-eyebrow font-semibold text-muted-foreground text-left">variant</th>
              <th
                v-for="size in BUTTON_SIZES"
                :key="size"
                class="text-eyebrow font-semibold text-muted-foreground text-left"
              >{{ size }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="variant in BUTTON_VARIANTS" :key="variant">
              <th class="text-label font-semibold text-foreground text-left align-middle">
                {{ variant }}
              </th>
              <td v-for="size in BUTTON_SIZES" :key="size" class="align-middle">
                <!-- The icon-* sizes are fixed squares meant for a glyph alone;
                     giving them a label too would overflow the box and misrepresent
                     them. -->
                <AppButton
                  :variant="variant"
                  :size="size"
                  :icon="IconWand"
                  :label="isIconSize(size) ? undefined : 'Aa'"
                  :aria-label="isIconSize(size) ? `${variant} ${size}` : undefined"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: states"
      note="`active` colours the border only on variants that draw one; on ghost/link/chip a border colour would paint nothing."
    >
      <div class="flex flex-col gap-3">
        <div v-for="variant in BUTTON_VARIANTS" :key="variant" class="flex flex-wrap items-center gap-2">
          <span class="text-label text-muted-foreground w-24 shrink-0">{{ variant }}</span>
          <AppButton :variant="variant" label="Default" />
          <AppButton :variant="variant" label="Active" active />
          <AppButton :variant="variant" label="Disabled" disabled />
          <AppButton :variant="variant" label="Loading" loading />
          <AppButton :variant="variant" label="Icon" :icon="IconWand" />
          <AppButton :variant="variant" label="Trailing" :icon-right="IconChevronRight" />
          <AppButton :variant="variant" size="icon-sm" aria-label="Icon only" :icon="IconWand" />
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: shape"
      note="`pill` rounds the control fully. The largest recipe the sweep could not express: 88 sites, 56 of them circular icon buttons across 45 files. An axis rather than new sizes, because the shape is orthogonal to the box: every size can be a pill. It is declared after `size` in the cva config so its rounded-full wins the radius group; a test pins that ordering."
    >
      <div class="flex flex-wrap items-center gap-3">
        <AppButton variant="subtle" size="icon-sm" shape="pill" aria-label="Close" :icon="IconClose" />
        <AppButton variant="ghost" fill="muted" size="icon-xs" shape="pill" aria-label="Clear" :icon="IconClose" />
        <AppButton variant="subtle" size="xs" shape="pill" label="Filter chip" />
        <AppButton variant="subtle" size="xs" shape="pill" label="Selected chip" active />
        <AppButton variant="tinted" tone="info" size="sm" shape="pill" label="Pill" />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: iconSize"
      note="The glyph size is a prop, not something to hand-write through the slot. :icon used to hard-code h-3.5, so 58 call sites bypassed the prop entirely to get h-3/h-4/h-5. Reach for the #icon slot only when the glyph needs more than a size (a colour, an opacity, a conditional class)."
    >
      <div class="flex flex-wrap items-center gap-3">
        <AppButton
          v-for="s in BUTTON_ICON_SIZES"
          :key="s"
          variant="subtle"
          :icon="IconWand"
          :icon-size="s"
          :label="s"
        />
        <AppButton :icon="IconWand" icon-size="lg" label="Loading" loading />
        <AppButton :icon-right="IconChevronRight" icon-size="lg" label="Trailing" />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppInput: icon inset"
      note="A leading or trailing glyph inside the field. This was recorded as an unsupported recipe for three waves on the theory that a call-site pl-9 could not beat fieldVariants' px-3; nobody tested it. Both classes do survive cn(), and it does not matter: Tailwind emits per-side padding AFTER the axis shorthand, so the inset wins. This is the sanctioned override-one-token case, not the banned re-declare-the-whole-box."
    >
      <div class="flex flex-wrap items-center gap-3">
        <div class="relative w-64">
          <IconWand class="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <AppInput v-model="insetValue" tone="card" size="body" class="pl-9" placeholder="Search…" />
        </div>
        <div class="relative w-64">
          <AppInput v-model="insetValue" tone="card" size="body" class="pr-9" placeholder="Trailing action…" />
          <AppButton
            variant="ghost"
            size="icon-xs"
            class="absolute top-1/2 right-1.5 -translate-y-1/2"
            aria-label="Clear"
            :icon="IconClose"
          />
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="Ooru's beak: following a voice"
      note="The Familiar's avatar driven by the loudness of a playing clip (a stand-in voice here, no speech keys needed): closed in the pauses, half and open on syllables. Tune the thresholds in audioMeter.ts by eye against this."
    >
      <FamiliarBeakCatalogue />
    </CatalogueSection>

    <CatalogueSection
      title="ToggleSwitch: size, against the labels each one sits beside"
      note="Two sizes, not the three the raw measurement suggested. A third (h-4 w-7, 6 sites) was measured and rejected: those sites contradicted each other: one picked it beside the same text-xs label the md sites use, another beside a larger one, and one Illuminate panel picked it while its four siblings on the same screen did not. Each row here pairs a size with the label typography its call sites actually carry."
    >
      <div class="flex flex-col gap-4">
        <div v-for="row in SWITCH_ROWS" :key="row.size" class="flex items-center gap-4">
          <span class="w-8 shrink-0 text-label text-muted-foreground">{{ row.size }}</span>
          <div class="flex w-64 items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
            <span :class="row.labelClass">{{ row.label }}</span>
            <ToggleSwitch v-model="switchStates[row.size]" :size="row.size" :aria-label="row.label" />
          </div>
          <span class="text-caption text-muted-foreground">{{ row.note }}</span>
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: fill"
      note="Whether a button paints a background on hover rather than only recolouring text. The largest recipe the sweep could not express: 104 hover:bg-muted and 116 hover:bg-<tone>/N occurrences across the app. It is an axis rather than a variant so it composes: ghost+fill is a toolbar toggle, ghost+fill+danger is a destructive icon button."
    >
      <div class="flex flex-col gap-3">
        <div v-for="f in BUTTON_FILLS" :key="f" class="flex flex-wrap items-center gap-2">
          <span class="text-label text-muted-foreground w-16 shrink-0">{{ f }}</span>
          <AppButton variant="ghost" :fill="f" label="Ghost" :icon="IconWand" />
          <AppButton variant="ghost" :fill="f" tone="danger" label="Danger" :icon="IconDelete" />
          <AppButton variant="ghost" :fill="f" size="icon-sm" aria-label="Icon" :icon="IconWand" />
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: press (touch feedback)"
      note="`fill`'s twin, on `active:` rather than `hover:`. It exists because a :hover state sticks after a tap on a touch device (the button stays lit until you touch something else), so the mobile-only screens (NpcDetailMobile, NpcEditMobile, MonsterSheetMobile, MonsterEditMobile, DmBottomNav) deliberately avoid hover and could not use the primitive at all. Compose it WITH fill for a control reachable by both pointer and touch. These only visibly change while held down."
    >
      <div class="flex flex-col gap-3">
        <div v-for="p in BUTTON_PRESSES" :key="p" class="flex flex-wrap items-center gap-2">
          <span class="w-16 shrink-0 text-label text-muted-foreground">{{ p }}</span>
          <AppButton variant="ghost" :press="p" label="Hold me" :icon="IconWand" />
          <AppButton variant="ghost" :press="p" tone="danger" label="Danger" :icon="IconDelete" />
          <AppButton variant="ghost" fill="muted" :press="p" label="fill + press" />
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: active × tone"
      note="A selected state that is not gold. `primary` is deliberately absent from the compound table: it is the default tone, so a rule for it would repaint every plain :active button in the app."
    >
      <div class="flex flex-wrap items-center gap-2">
        <AppButton variant="ghost" active label="default (gold)" />
        <AppButton
          v-for="tone in BUTTON_COLOUR_TONES.filter((t) => t !== 'primary')"
          :key="tone"
          variant="ghost"
          active
          :tone="tone"
          :label="tone"
        />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: activeFill (selection without a box)"
      note="`tint` is the default and is what `active` has always drawn. `none` recolours the glyph and paints nothing, for the fifteen controls whose selected state IS the colour: the inspiration star, the favourite star, CastButton, the Spotify transport, the bottom-nav tabs. Each of those stayed hand-rolled through five waves of #648 because `active` always painted a box behind them, and a filled box behind a star reads as two competing signals. Compare the rows: the stars on the right are the real case."
    >
      <div class="flex flex-col gap-3">
        <div v-for="af in BUTTON_ACTIVE_FILLS" :key="af" class="flex flex-wrap items-center gap-2">
          <span class="w-16 shrink-0 text-label text-muted-foreground">{{ af }}</span>
          <AppButton variant="ghost" active :active-fill="af" label="selected" />
          <AppButton variant="ghost" active :active-fill="af" tone="success" label="success" />
          <AppButton variant="ghost" active :active-fill="af" tone="danger" label="danger" />
          <AppButton variant="ghost" active :active-fill="af" size="icon-xs" :icon="IconStar" aria-label="Inspiration" />
          <AppButton variant="ghost" :active-fill="af" size="icon-xs" :icon="IconStar" aria-label="Not inspired" />
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: menu rows"
      note="A row in a dropdown, popover or picker list. The only variant that overrides the base `justify-center`, because a menu row is left-aligned and full-bleed; pair it with `block`. It fills on hover rather than just recolouring text: the whole band is the hit target, so the highlight has to cover the band."
    >
      <div class="max-w-xs rounded-md border border-border bg-card py-1">
        <AppButton variant="menu" size="sm" block label="Send to party chat" :icon="IconWand" />
        <AppButton variant="menu" size="sm" block label="Selected row" :icon="IconWand" active />
        <AppButton variant="menu" size="sm" block label="Remove" :icon="IconDelete" tone="danger" />
        <AppButton variant="menu" size="sm" block label="Disabled" :icon="IconWand" disabled />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: well"
      note="An equipment slot: eyebrow label over the item name, two lines, a fingertip tall. Pair `variant=well` with `size=well` and `block`. Empty is the resting look (dashed); filled is `active`; an empty slot that could take something is `tone=caution`. A quiet one (nothing fits) is the empty look with the border and ink tokens overridden at the call site."
    >
      <div class="grid max-w-xs gap-2">
        <AppButton variant="well" size="well" block label="Main hand">
          <span class="text-eyebrow truncate text-muted-foreground/70">Main hand</span>
          <span class="text-caption truncate">Empty</span>
        </AppButton>
        <AppButton variant="well" size="well" block active label="Main hand">
          <span class="text-eyebrow truncate text-muted-foreground/70">Main hand</span>
          <span class="text-caption truncate text-foreground">Longsword</span>
        </AppButton>
        <AppButton variant="well" size="well" block tone="caution" label="Clothes">
          <span class="text-eyebrow truncate text-muted-foreground/70">Clothes</span>
          <span class="text-caption truncate">Empty</span>
        </AppButton>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: tool"
      note="A tool in a rail, slip or toolbelt: quiet until armed (`active`: primary edge and tint). `size=tile` is icon over a word with a `KeyCap corner`; any text size gives a labelled button for a grid."
    >
      <div class="flex flex-wrap items-center gap-2">
        <AppButton variant="tool" size="tile" label="Draw" :icon="IconWand" icon-size="lg">
          <span class="leading-none">Draw</span>
          <KeyCap corner>D</KeyCap>
        </AppButton>
        <AppButton variant="tool" size="tile" active label="Draw" :icon="IconWand" icon-size="lg">
          <span class="leading-none">Draw</span>
          <KeyCap corner>D</KeyCap>
        </AppButton>
        <AppButton variant="tool" size="xs" class="justify-between gap-1" label="Line">
          <span>Line</span><KeyCap>L</KeyCap>
        </AppButton>
        <AppButton variant="tool" size="xs" active class="justify-between gap-1" label="Line">
          <span>Line</span><KeyCap>L</KeyCap>
        </AppButton>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: ghost + danger"
      note="The chromeless remove-row ✕. `ghost` is the only non-tinted variant that reads `tone`, and only for `danger`: these sites have no box, so `destructive` (which draws a border and a resting outline) would put a visible frame around every ✕ in every editor list. Hover the middle one to see the affordance the 58 hand-rolled copies each carried inline."
    >
      <div class="flex flex-wrap items-center gap-4">
        <AppButton variant="ghost" size="icon-sm" aria-label="Remove" :icon="IconDelete" />
        <AppButton variant="ghost" tone="danger" size="icon-sm" aria-label="Remove (danger)" :icon="IconDelete" />
        <AppButton variant="ghost" tone="danger" size="inline-xs" label="Remove" />
        <AppButton variant="ghost" tone="danger" size="sm" label="Remove" :icon="IconDelete" />
        <AppButton variant="ghost" tone="danger" size="icon-sm" aria-label="Disabled" :icon="IconDelete" disabled />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: tinted tone × emphasis"
      note="Semantic tones, not hues: each resolves through a --color-tone-* custom property, so a future theme repaints every damage/heal/arcane control by reassigning six variables."
    >
      <table class="border-separate border-spacing-3">
        <thead>
          <tr>
            <th class="text-eyebrow font-semibold text-muted-foreground text-left">tone</th>
            <th
              v-for="emphasis in BUTTON_EMPHASES"
              :key="emphasis"
              class="text-eyebrow font-semibold text-muted-foreground text-left"
            >{{ emphasis }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="tone in BUTTON_COLOUR_TONES" :key="tone">
            <th class="text-label font-semibold text-foreground text-left">{{ tone }}</th>
            <td v-for="emphasis in BUTTON_EMPHASES" :key="emphasis">
              <AppButton variant="tinted" :tone="tone" :emphasis="emphasis" :label="tone" />
            </td>
          </tr>
        </tbody>
      </table>
    </CatalogueSection>

    <CatalogueSection
      title="AppButton: label collapse"
      note="Resize the window across the sm (40rem) and lg (64rem) breakpoints. This is the behaviour that has regressed twice: a label that should stay visible silently disappearing, or an inline link gaining a box."
    >
      <div class="flex flex-wrap items-center gap-2">
        <AppButton label="Collapses below sm" :icon="IconWand" collapse-label-on-mobile />
        <AppButton
          label="Collapses below lg"
          :icon="IconWand"
          collapse-label-on-mobile
          collapse-below="lg"
        />
        <AppButton label="Short form below sm" :icon="IconWand" mobile-label="Short" />
        <AppButton label="Never collapses" :icon="IconWand" />
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <ListActionButton label="ListActionButton" :icon="IconWand" />
        <ListActionButton label="…primary" :icon="IconWand" variant="primary" />
        <PageHeaderAction label="PageHeaderAction" :icon="IconWand" />
        <PageHeaderAction label="…destructive" :icon="IconWand" variant="destructive" />
        <PageHeaderAction label="…never collapses" :collapse-label-on-mobile="false" />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="SegmentedControl"
      note="Roving focus: Tab reaches the group once, then the arrow keys move between options and wrap."
    >
      <div class="flex flex-col gap-3">
        <SegmentedControl v-model="segment" :options="SEGMENT_OPTIONS" size="xs" />
        <SegmentedControl v-model="segment" :options="SEGMENT_OPTIONS" size="sm" />
        <SegmentedControl v-model="segment" :options="SEGMENT_OPTIONS" size="md" />
        <SegmentedControl v-model="segment" :options="SEGMENT_OPTIONS" variant="ghost" />
        <SegmentedControl v-model="segment" :options="SEGMENT_OPTIONS" block />
        <!-- An option whose value is "" must stay selectable — treating it as a
             deselect made "All subraces" / "General — all campaigns" unreachable. -->
        <SegmentedControl v-model="emptyable" :options="EMPTY_VALUE_OPTIONS" />
        <SegmentedControl v-model="segment" :options="MANY_OPTIONS" wrap size="xs" />
        <SegmentedControl v-model="segment" :options="SEGMENT_OPTIONS" orientation="vertical" class="max-w-48" />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="ListLayoutToggle"
      note="The list/grid switch every catalogue list carries, always the last item in the page header actions. Icon-only; the state is per list (useListLayout)."
    >
      <div class="flex items-center gap-2">
        <ListLayoutToggle v-model="catalogueLayout" />
        <span class="text-caption text-muted-foreground">{{ catalogueLayout }}</span>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppSelect"
      note="Shares fieldVariants with AppInput. Native picker with appearance:none; the caret is drawn by the base rule in main.css and follows the theme. Opening one still gives the OS menu, which is the point on mobile."
    >
      <div class="flex flex-wrap items-end gap-3">
        <label v-for="size in FIELD_SIZES" :key="size" class="flex flex-col gap-1">
          <span class="text-eyebrow font-semibold text-muted-foreground">{{ size }}</span>
          <AppSelect v-model="selectValue" :size="size" :aria-label="`Select ${size}`">
            <option value="a">Created</option>
            <option value="b">A much longer option label</option>
          </AppSelect>
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-eyebrow font-semibold text-muted-foreground">ListFilterSelect</span>
          <ListFilterSelect v-model="selectValue" aria-label="Filter">
            <option value="a">Created</option>
            <option value="b">Updated</option>
          </ListFilterSelect>
        </label>
      </div>
    </CatalogueSection>

    <CatalogueSection title="ColorInput" note="A native colour swatch, model '#rrggbb'. Labelled beside the swatch, or with an aria-label where the text around it already names it. Shapes: field (default), dot (a chip of the colour, as a faction row uses), wheel (pick-any-colour beside a row of presets).">
      <div class="flex flex-wrap items-center gap-4">
        <ColorInput v-model="colourValue" label="Colour" />
        <ColorInput v-model="colourValue" aria-label="Colour" />
        <ColorInput v-model="colourValue" label="Disabled" disabled />
        <ColorInput v-model="colourValue" shape="dot" aria-label="Colour dot" />
        <ColorInput v-model="colourValue" shape="wheel" aria-label="Colour wheel" />
      </div>
    </CatalogueSection>

    <CatalogueSection title="CoinAmount / CoinInput" note="A purse in a campaign's own coins (#934). Shown with the default 5e currency and a two-coin dollars-and-cents one, so a hard-coded coin list is visible at a glance. CoinInput's max caps each field.">
      <div class="flex flex-col gap-3">
        <CoinAmount :coins="coinsFive" :currency="coinCurrencyFive" />
        <CoinAmount :coins="coinsDollars" :currency="coinCurrencyDollars" size="sm" />
        <CoinAmount :coins="{}" :currency="coinCurrencyDollars" />
        <CoinInput v-model="coinsFive" :currency="coinCurrencyFive" />
        <CoinInput v-model="coinsDollars" :currency="coinCurrencyDollars" :max="{ d: 20 }" class="max-w-xs" />
      </div>
    </CatalogueSection>

    <CatalogueSection title="TagChip / TagChips" note="The muted tag chip (#1185): a card's tags, a sheet's facts, a kind or a count beside a heading. TagChips caps a list at max and can say '+N' for the rest; TagChip with `to` is a link chip that lights on hover. Layout and case are classes at the call site.">
      <div class="flex flex-col gap-3">
        <TagChips :tags="catalogueTags" />
        <TagChips :tags="catalogueTags" :max="3" overflow />
        <TagChips :tags="catalogueTags" :max="3" />
        <div class="flex flex-wrap items-center gap-2">
          <TagChip>Plain</TagChip>
          <TagChip class="uppercase">Kind</TagChip>
          <TagChip class="inline-flex items-center gap-1"><IconStar class="h-2.5 w-2.5" />With a glyph</TagChip>
          <TagChip to="/dev/components"><IconStar class="h-2.5 w-2.5 shrink-0" />Link chip</TagChip>
          <TagChip class="max-w-24 truncate">A chip too long for its box</TagChip>
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection title="AppInput" note="size × tone from fieldVariants: the same recipe AppSelect and EntityCombobox use. An input and a select at the same size must line up; the day/month/year row on the Dashboard is the case that matters.">
      <div class="flex flex-col gap-3">
        <div v-for="tone in FIELD_TONES" :key="tone" class="flex flex-wrap items-end gap-3">
          <span class="text-label text-muted-foreground w-16 shrink-0 self-center">{{ tone }}</span>
          <label v-for="size in FIELD_SIZES" :key="size" class="flex flex-col gap-1">
            <span class="text-eyebrow font-semibold text-muted-foreground">{{ size }}</span>
            <AppInput
              v-model="inputValue"
              :size="size"
              :tone="tone"
              placeholder="Placeholder"
              class="w-40"
            />
          </label>
          <AppInput v-model="numberValue" type="number" :tone="tone" align="center" class="w-20" />
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppInput: wrap"
      note="For a field that holds one sentence (canon truths, clues, steps). A one-row textarea that grows with its text, same chrome as the plain input, so a short value looks identical. Enter commits instead of adding a line; pasted line breaks become spaces."
    >
      <div class="flex flex-wrap items-start gap-3">
        <div class="w-48">
          <AppInput v-model="wrapValue" wrap size="body" tone="filled" aria-label="Wrapping field, narrow" />
        </div>
        <div class="w-48">
          <AppInput v-model="inputValue" size="body" tone="filled" placeholder="Plain input, for comparison" />
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppRange"
      note="size × accent from rangeVariants (#1424). A native range input with one track and a thumb drawn in components.css (.app-range), so it looks the same in Chrome, Safari and Firefox and keeps arrow keys, Home/End and the screen-reader value. `success` is a meaning (a recorded soundboard layer against a generated one), not a colour. The caller sets only the width. Tab to a slider to see its focus ring; check this page at a narrow width."
    >
      <div class="flex flex-col gap-3">
        <div v-for="size in RANGE_SIZES" :key="size" class="flex flex-wrap items-center gap-4">
          <span class="text-label text-muted-foreground w-16 shrink-0">{{ size }}</span>
          <AppRange
            v-for="accent in RANGE_ACCENTS"
            :key="accent"
            v-model="rangeValue"
            :size="size"
            :accent="accent"
            class="w-40"
            :aria-label="`${size} ${accent}`"
          />
          <AppRange v-model="rangeValue" :size="size" disabled class="w-40" aria-label="disabled" />
          <span class="text-caption tabular-nums text-muted-foreground">{{ rangeValue }}</span>
        </div>
        <AppRange v-model="rangeValue" aria-label="Full width" />
      </div>
    </CatalogueSection>

    <CatalogueSection title="UsePips" note="A count of uses as rings, filled while still available: spell slots and a feature with few uses. A tap lands on the count pointed at. Each pip is a 44px tall target (44px wide on touch).">
      <div class="flex flex-wrap items-center gap-6">
        <UsePips label="Second Wind" :max="3" :used="pipsUsed" @set-used="(used: number) => (pipsUsed = used)" />
        <UsePips label="Disabled" :max="3" :used="pipsUsed" disabled />
        <UsePips label="Read only" :max="3" :used="pipsUsed" readonly />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="StopSlider"
      note="A few ordered choices drawn as one slider, each stop's name a button under it (#1449, how much AI a campaign has). For a scale where each stop includes the one before; unrelated options are a SegmentedControl. Check at a narrow width: a long name wraps inside its column."
    >
      <div class="flex max-w-md flex-col gap-4">
        <StopSlider v-model="stopValue" :stops="STOP_DEMO" label="Demo stops" />
        <StopSlider v-model="stopValue" :stops="STOP_DEMO" label="Disabled stops" disabled />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppCheckbox"
      note="size × labelRole from checkboxVariants. One box recipe: the 100 raw checkboxes it replaced had drifted into twelve visual states (#751). Two accents only: `amber` is semantic (DM-private, like the amber DM Notes panel). There is no `gold`: gold-500 is a fixed literal that happens to equal the default theme's primary, so five soundboard checkboxes had silently opted out of theming; switch this page to ?theme=tome to see what that would have looked like. labelWeight/labelTone are opt-out axes: omit them and the role's own bundle stands. Bound to a string[] it behaves as Vue's checkbox group."
    >
      <div class="flex flex-col gap-3">
        <div v-for="size in CHECKBOX_SIZES" :key="size" class="flex flex-wrap items-center gap-4">
          <span class="text-label text-muted-foreground w-16 shrink-0">{{ size }}</span>
          <AppCheckbox
            v-for="role in CHECKBOX_LABEL_ROLES"
            :key="role"
            v-model="checkboxValue"
            :size="size"
            :label-role="role"
            :label="role"
          />
          <AppCheckbox v-model="checkboxValue" :size="size" label="disabled" disabled />
        </div>
        <div class="flex flex-wrap items-center gap-4">
          <AppCheckbox
            v-for="accent in CHECKBOX_ACCENTS"
            :key="accent"
            v-model="checkboxValue"
            :accent="accent"
            :label="accent"
          />
        </div>
        <div class="flex flex-wrap items-center gap-4">
          <AppCheckbox v-model="checkboxValue" label-role="label-lg" label="label-lg (role default)" />
          <AppCheckbox v-model="checkboxValue" label-role="label-lg" label-weight="normal" label="…label-weight" />
          <AppCheckbox v-model="checkboxValue" label-role="label-lg" label-tone="foreground" label="…label-tone" />
        </div>
        <AppCheckbox
          v-model="checkboxValue"
          label="With a hint line"
          hint="A hint forces start alignment, so the box sits on the first line."
          class="max-w-64"
        />
        <AppCheckbox v-model="checkboxValue" label-layout="row" class="max-w-64 rounded px-2 py-1 hover:bg-accent">
          <span class="min-w-0 flex-1 truncate">label-layout="row": slot with trailing meta</span>
          <span class="text-label text-muted-foreground shrink-0">42</span>
        </AppCheckbox>
        <div class="flex flex-wrap items-center gap-4">
          <AppCheckbox
            v-for="entry in ['dawn', 'dusk', 'midnight']"
            :key="entry"
            v-model="checkboxGroup"
            :value="entry"
            :label="entry"
          />
          <span class="text-caption text-muted-foreground">array model: [{{ checkboxGroup.join(", ") }}]</span>
        </div>
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="AppModal: sizes"
      note="Open one and check the backdrop tint against this theme, that Escape and a backdrop click both close it, and that Tab cycles inside the panel rather than escaping into the page behind."
    >
      <div class="flex flex-wrap items-center gap-2">
        <AppButton
          v-for="size in MODAL_SIZES"
          :key="size"
          variant="outline"
          size="sm"
          :label="size"
          @click="openModal = size"
        />
      </div>

      <AppModal
        :open="openModal !== null"
        :size="openModal ?? 'md'"
        label="Catalogue modal"
        @close="openModal = null"
      >
        <div class="flex flex-col gap-3 p-5">
          <h2 class="text-heading font-bold text-foreground">Size “{{ openModal }}”</h2>
          <p class="text-body text-muted-foreground">
            The shell owns the backdrop, the blur, the panel box, dismissal, focus containment
            and the open animation. Everything in here is the caller's.
          </p>
          <div class="flex gap-2">
            <AppButton variant="subtle" size="sm" label="A control" />
            <AppButton variant="primary" size="sm" label="Close" @click="openModal = null" />
          </div>
        </div>
      </AppModal>
    </CatalogueSection>

    <CatalogueSection
      title="ModalHeader: tones"
      note="Each opens a modal headed by ModalHeader. Two things are worth checking here that a screenshot cannot show: inspect the panel and confirm aria-labelledby points at the heading's id with no call site passing it, and that the tinted circle is aria-hidden. The 'danger, asks a question' one also carries aria-describedby and refuses a backdrop click; Escape still closes it."
    >
      <div class="flex flex-wrap items-center gap-2">
        <AppButton
          v-for="tone in HEADER_TONES"
          :key="tone"
          variant="outline"
          size="sm"
          :label="tone"
          @click="openHeader = tone"
        />
      </div>

      <AppModal
        :open="activeHeaderDemo !== null"
        size="md"
        :backdrop-dismiss="activeHeaderDemo?.tone !== 'danger'"
        @close="openHeader = null"
      >
        <ModalHeader
          v-if="activeHeaderDemo"
          :title="activeHeaderDemo.title"
          :subtitle="activeHeaderDemo.subtitle"
          :subtitle-role="activeHeaderDemo.tone === 'danger' ? 'body' : 'caption'"
          :icon="activeHeaderDemo.icon"
          :tone="activeHeaderDemo.tone"
          :closeable="activeHeaderDemo.tone !== 'danger'"
          @close="openHeader = null"
        />
        <div class="flex justify-end gap-2 px-5 py-4">
          <AppButton variant="subtle" size="sm" label="Cancel" @click="openHeader = null" />
          <AppButton variant="primary" size="sm" label="Confirm" @click="openHeader = null" />
        </div>
      </AppModal>
    </CatalogueSection>

    <CatalogueSection
      title="BannerLoader"
      note="The one loading indicator, at every size it is used. Sized by height; the strip count and sway follow the size, so the smallest must still visibly move and the largest must show no seams. LoadingSpinner is the block form: the flag centred with a line under it."
    >
      <div class="flex flex-wrap items-end gap-6">
        <div v-for="h in LOADER_HEIGHTS" :key="h" class="flex flex-col items-center gap-2">
          <BannerLoader :class="h" />
          <span class="text-caption-sm text-muted-foreground">{{ h }}</span>
        </div>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-4 border-t border-border pt-4">
        <span class="inline-flex items-center gap-2 text-caption text-muted-foreground">
          <BannerLoader class="h-4" /> Importing 12 monsters…
        </span>
        <AppButton variant="primary" size="sm" label="Saving" loading />
        <AppButton variant="subtle" size="md" label="Saving" loading />
        <AppButton variant="ghost" size="sm" aria-label="Loading" loading />
      </div>
      <LoadingSpinner message="Gathering your minis…" />
    </CatalogueSection>

    <CatalogueSection
      title="Skeletons"
      note="Content placeholders for a list while its code or data arrives (not a progress indicator: BannerLoader stays that). Each variant mirrors its real card: rows = EntityMobileCard rows, gallery = EntityMobileCard gallery, grid = EntityGridCard, text = the thumbnail-less cards (quests, notes, encounters, spells, documents), tiles = EntityListRow (factions, pantheons), stack = the player journal's one-column cards; the fill column track is the item catalogue's auto-fill grid. Check the sheen on every theme, and that reduced motion leaves still blocks."
    >
      <div class="grid gap-6 lg:grid-cols-2">
        <div>
          <p class="mb-2 text-caption text-muted-foreground">rows</p>
          <ListSkeleton variant="rows" :count="3" />
        </div>
        <div>
          <p class="mb-2 text-caption text-muted-foreground">gallery</p>
          <ListSkeleton variant="gallery" :count="4" />
        </div>
      </div>
      <p class="mb-2 mt-6 text-caption text-muted-foreground">grid</p>
      <ListSkeleton variant="grid" :count="4" />
      <p class="mb-2 mt-6 text-caption text-muted-foreground">text</p>
      <ListSkeleton variant="text" :count="4" />
      <p class="mb-2 mt-6 text-caption text-muted-foreground">stack</p>
      <ListSkeleton variant="stack" :count="3" />
      <p class="mb-2 mt-6 text-caption text-muted-foreground">tiles</p>
      <ListSkeleton variant="tiles" :columns="3" :count="3" />
      <p class="mb-2 mt-6 text-caption text-muted-foreground">grid, columns="fill"</p>
      <ListSkeleton variant="grid" columns="fill" :count="6" />
      <p class="mb-2 mt-6 text-caption text-muted-foreground">SkeletonBlock</p>
      <div class="flex items-center gap-3">
        <SkeletonBlock class="size-14 rounded-lg" />
        <SkeletonBlock class="h-4 w-48" />
        <SkeletonBlock class="h-9 w-24 rounded-lg" />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="VirtualGrid"
      note="A windowed grid: only the rows near the viewport are mounted. 500 generated cards; the counter is how many cards exist in the DOM right now, and should stay near a screenful while you scroll the page. Columns come from useBreakpointColumns (1 / 2 / 3 / 4). Cards have varying heights on purpose: rows are measured after mount."
    >
      <p class="mb-3 text-caption text-muted-foreground">
        {{ virtualDemoMounted }} of {{ VIRTUAL_DEMO_ITEMS.length }} cards mounted
      </p>
      <VirtualGrid
        :items="VIRTUAL_DEMO_ITEMS"
        :item-key="(item) => item.id"
        :columns="virtualDemoColumns"
        :estimate-row-height="96"
      >
        <template #default="{ item }">
          <div
            class="rounded-lg border border-border bg-muted p-3 text-caption text-foreground"
            :data-virtual-demo-card="item.id"
          >
            <p class="font-bold">Card {{ item.id + 1 }}</p>
            <p v-for="n in item.lines" :key="n" class="text-muted-foreground">Line {{ n }}</p>
          </div>
        </template>
      </VirtualGrid>
    </CatalogueSection>

    <CatalogueSection
      title="SpellsByLevelGrid: class level and spell level"
      note="One editor for every per-level spell map on a subclass. Left: keyed by class level (1-20), used by granted spells and each variant option. Right: keyed by spell level (1-9), used by the expanded list."
    >
      <div class="grid gap-6 md:grid-cols-2">
        <SpellsByLevelGrid v-model="gridClass" :all-spell-options="gridSpells" level-kind="class" />
        <SpellsByLevelGrid v-model="gridSpell" :all-spell-options="gridSpells" level-kind="spell" />
      </div>
    </CatalogueSection>

    <CatalogueSection
      title="Deck: pads, lanes, tools and Now chips"
      note="The soundboard deck's presentational pieces (#1136), drawn from hand-written cells. Check every light in more than one theme: lit is the full category colour with dark ink, fading and ducked are tints, blocked says why in words."
    >
      <DeckCatalogue />
    </CatalogueSection>

    <CatalogueSection
      title="Low art: entries, ledger, phone and skeletons"
      note="This section turns Low art on while it is on screen (#1179). Check each theme and a narrow width: the art-free card with a CR tab and with a foot label, the ledger with column heads, the phone row and card, both skeletons and the bookmark tabs in md and sm."
    >
      <LowArtCatalogue />
    </CatalogueSection>

    <CatalogueSection
      title="ThemeField / SoundPickerDialog"
      note="A theme label field that opens a list where each label can be listened to. SoundPickerDialog is the list itself, fed rows by its caller."
    >
      <SoundPickerCatalogue />
    </CatalogueSection>
  </div>
</template>

<script setup lang="ts">
/**
 * /dev/components — the rendered matrix for the shared control primitives (#622).
 *
 * It exists because the two regressions that got through #620 were both visual and
 * both invisible to lint, typecheck and the unit tests: thirteen padding-free links
 * silently gained a box, and seven Save buttons silently lost their label. A grid
 * shows either at a glance.
 *
 * Dev-only and unauthenticated, matching SheetCalibrationView, so a headless
 * browser can screenshot it per theme via `?theme=<id>` without a login.
 */
import { computed, onBeforeUnmount, ref, type Component } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { LocationQueryValue } from "vue-router";
import { IconWand, IconChevronRight, IconDelete, IconClose, IconStar, IconWarning, IconInfo, IconGenerate, IconDM, IconSettings } from "@/lib/icons";
import { useTheme } from "@/composables/useTheme";
import AppButton from "@/components/common/controls/AppButton.vue";
import KeyCap from "@/components/common/controls/KeyCap.vue";
import BannerLoader from "@/components/brand/BannerLoader.vue";
import LoadingSpinner from "@/components/common/feedback/LoadingSpinner.vue";
import ListSkeleton from "@/components/common/feedback/ListSkeleton.vue";
import SkeletonBlock from "@/components/common/feedback/SkeletonBlock.vue";
import AppCheckbox from "@/components/common/controls/AppCheckbox.vue";
import AppRange from "@/components/common/controls/AppRange.vue";
import StopSlider from "@/components/common/controls/StopSlider.vue";
import UsePips from "@/components/common/controls/UsePips.vue";
import { RANGE_ACCENTS, RANGE_SIZES } from "@/components/common/controls/rangeVariants";
import { CHECKBOX_SIZES, CHECKBOX_LABEL_ROLES, CHECKBOX_ACCENTS } from "@/components/common/controls/checkboxVariants";
import AppInput from "@/components/common/controls/AppInput.vue";
import ColorInput from "@/components/common/controls/ColorInput.vue";
import AppModal from "@/components/common/overlays/AppModal.vue";
import ModalHeader from "@/components/common/overlays/ModalHeader.vue";
import { HEADER_TONES, type HeaderTone } from "@/components/common/overlays/modalHeaderVariants";
import AppSelect from "@/components/common/controls/AppSelect.vue";
import ListFilterSelect from "@/components/common/list/ListFilterSelect.vue";
import ListActionButton from "@/components/common/list/ListActionButton.vue";
import PageHeaderAction from "@/components/common/list/PageHeaderAction.vue";
import ListLayoutToggle from "@/components/common/list/ListLayoutToggle.vue";
import type { ListLayout } from "@/composables/useListLayout";
import SegmentedControl from "@/components/common/controls/SegmentedControl.vue";
import ToggleSwitch from "@/components/common/controls/ToggleSwitch.vue";
import { SWITCH_SIZES } from "@/components/common/controls/toggleSwitchVariants";
import VirtualGrid from "@/components/common/list/VirtualGrid.vue";
import { useBreakpointColumns } from "@/composables/useGridColumns";
import CatalogueSection from "./CatalogueSection.vue";
import LowArtCatalogue from "./LowArtCatalogue.vue";
import SoundPickerCatalogue from "./SoundPickerCatalogue.vue";
import TagChip from "@/components/common/TagChip.vue";
import TagChips from "@/components/common/TagChips.vue";
import DeckCatalogue from "@/components/soundboard/deck/DeckCatalogue.vue";
import CoinAmount from "@/components/currency/CoinAmount.vue";
import CoinInput from "@/components/currency/CoinInput.vue";
import { defaultCurrencyFor } from "@/systems/registry";
import type { Coins, CurrencyConfig } from "@/lib/currency/currency";
import SpellsByLevelGrid from "@/components/levelup/SpellsByLevelGrid.vue";
import {
  BUTTON_VARIANTS,
  BUTTON_SIZES,
  BUTTON_COLOUR_TONES,
  BUTTON_EMPHASES,
  BUTTON_FILLS,
  BUTTON_PRESSES,
  BUTTON_ACTIVE_FILLS,
  BUTTON_ICON_SIZES,
  type ButtonSize,
} from "@/components/common/controls/appButtonVariants";
import { FIELD_SIZES, FIELD_TONES } from "@/components/common/controls/fieldVariants";
import FamiliarBeakCatalogue from "./FamiliarBeakCatalogue.vue";

// Every height a call site uses, smallest to the loading screen's.
const LOADER_HEIGHTS = ["h-3", "h-3.5", "h-4", "h-5", "h-6", "h-8", "h-10", "h-14", "h-26"] as const;

const SWITCH_ROWS = [
  { size: "md", label: "GENERATE PORTRAIT ART", labelClass: "text-label-lg font-bold uppercase text-foreground", note: "IlluminateDofPanel: a panel option row" },
  { size: "lg", label: "Keep screen awake", labelClass: "text-heading-sm text-foreground", note: "PlayerSettingsAppearance: a settings row with a description" },
] as const satisfies readonly { size: (typeof SWITCH_SIZES)[number]; label: string; labelClass: string; note: string }[];

const switchStates = ref<Record<string, boolean>>({ md: true, lg: true });
const insetValue = ref("");
const rangeValue = ref(40);
const STOP_DEMO = [
  { value: "none", label: "No AI" },
  { value: "search", label: "Smart search only" },
  { value: "everything", label: "Everything" },
] as const;
const stopValue = ref<(typeof STOP_DEMO)[number]["value"]>("search");
const pipsUsed = ref(1);
const wrapValue = ref("Debts outlive the people who owe them, and a ledger page is never really closed.");

const SEGMENT_OPTIONS = [
  { value: "url", label: "URL" },
  { value: "upload", label: "Upload" },
  { value: "browse", label: "Browse" },
] as const;

const EMPTY_VALUE_OPTIONS = [
  { value: "", label: "General · all campaigns" },
  { value: "campaign", label: "This campaign" },
] as const;

const MANY_OPTIONS = Array.from({ length: 9 }, (_, i) => ({
  value: `d${i}`,
  label: `Discipline ${i + 1}`,
}));

const VIRTUAL_DEMO_ITEMS = Array.from({ length: 500 }, (_, id) => ({ id, lines: 1 + (id % 4) }));
const virtualDemoColumns = useBreakpointColumns({ base: 1, sm: 2, lg: 3, xl: 4 });
const virtualDemoMounted = ref(0);
// Counted from the DOM, because the point of the section is that it stays small.
const virtualDemoTimer = window.setInterval(() => {
  virtualDemoMounted.value = document.querySelectorAll("[data-virtual-demo-card]").length;
}, 300);
onBeforeUnmount(() => window.clearInterval(virtualDemoTimer));

const isIconSize = (size: ButtonSize) => size.startsWith("icon-");


/** Every width the shell offers. A size missing here is a size nobody ever looks at. */
const MODAL_SIZES = ["sm", "md", "lg", "xl", "full"] as const;
const openModal = ref<(typeof MODAL_SIZES)[number] | null>(null);

/**
 * Copy per tone. The row itself iterates `HEADER_TONES`, so this is a lookup
 * rather than the list — a tone added to the component without being listed in
 * the enumeration is a compile error, and one added there without copy here is
 * a type error. Neither can end up as a tint nobody looks at.
 *
 * Titles name the real dialog a tone is used by, where there is one.
 */
const HEADER_DEMO_COPY: Record<HeaderTone, { title: string; subtitle?: string; icon: Component }> = {
  neutral: { title: "Neutral", icon: IconInfo },
  primary: { title: "Long Rest", icon: IconInfo },
  danger: { title: "Are you sure?", subtitle: "Delete the owlbear? This cannot be undone.", icon: IconWarning },
  success: { title: "Success", icon: IconInfo },
  info: { title: "Info", icon: IconInfo },
  arcane: { title: "Add Innate Spell", icon: IconGenerate },
  caution: { title: "Pro feature", subtitle: "Upgrade to keep building.", icon: IconDM },
  gold: { title: "Board settings", subtitle: "Preferences for this soundboard.", icon: IconSettings },
};

const openHeader = ref<HeaderTone | null>(null);
const activeHeaderDemo = computed(() =>
  openHeader.value ? { tone: openHeader.value, ...HEADER_DEMO_COPY[openHeader.value] } : null,
);

const segment = ref<string>("url");
const catalogueLayout = ref<ListLayout>("grid");
const emptyable = ref<string>("campaign");
const selectValue = ref<string>("a");
const checkboxValue = ref(true);
const gridSpells = [
  { id: "a", name: "Misty Step (lvl 2)" },
  { id: "b", name: "Fireball (lvl 3)" },
  { id: "c", name: "Hold Person (lvl 2)" },
];
const gridClass = ref<Record<string, string[]>>({ "3": ["a"], "5": ["b", "c"] });
const gridSpell = ref<Record<string, string[]>>({ "1": ["c"] });
const checkboxGroup = ref<string[]>(["dawn"]);
const inputValue = ref<string | number | null>("Ancient Red Dragon");
const colourValue = ref("#d9a441");
const coinCurrencyFive = defaultCurrencyFor("dnd5e-2014");
const coinCurrencyDollars: CurrencyConfig = {
  default_key: "c",
  denominations: [
    { key: "d", name: "Dollar", abbr: "$", value: 100, color: "#22aa44", makes_change: true },
    { key: "c", name: "Cent", abbr: "c", value: 1, color: "#aa2244", makes_change: true },
  ],
};
const catalogueTags = ["merchant", "guild", "smuggler", "harbour", "informant"];

const coinsFive = ref<Coins>({ gp: 12, sp: 3 });
const coinsDollars = ref<Coins>({ d: 5, c: 30 });
const numberValue = ref<string | number | null>(12);

const route = useRoute();
const router = useRouter();
const { themes, previewTheme, initTheme, activeThemeId } = useTheme();

// A preview, not a choice: it shows exactly the theme asked for (a player's own
// pick does not apply here), and leaving puts the campaign's theme back.
onBeforeUnmount(() => initTheme());

function firstQuery(v: LocationQueryValue | LocationQueryValue[]): string | undefined {
  const val = Array.isArray(v) ? v[0] : v;
  return val ?? undefined;
}

const theme = computed<string>({
  get: () => firstQuery(route.query.theme) ?? activeThemeId.value,
  set: (id) => {
    previewTheme(id);
    router.replace({ query: { ...route.query, theme: id } });
  },
});

// Apply a theme arriving by query string, so a headless pass gets what it asked for.
const requested = firstQuery(route.query.theme);
if (requested && requested !== activeThemeId.value) previewTheme(requested);
</script>
