import { cva, type VariantProps } from "class-variance-authority";

/**
 * Variants and sizes are derived from what the call sites were already doing, so
 * adding one means finding a real cluster rather than inventing a look.
 *
 * Sizes reuse the #552 typography roles, which carry `tracking-wider` — that is
 * where a button's letter-spacing comes from, not from the call site.
 *
 * Lives outside the SFC because `<script setup>` cannot export, and because a pure
 * class map is worth testing without mounting anything.
 */
// No `shrink-0` here on purpose. Flex behaviour belongs to whoever owns the row,
// not to the button: `shrink-0` and a call-site `flex-1` are different
// tailwind-merge groups, so cn() keeps both and `flex-shrink: 0` wins — a button
// told to grow and share space silently refuses to shrink and pushes the row past
// its container. ListActionButton and PageHeaderAction add it back, because an
// action row overflowing a phone is the case it was written for.
export const buttonVariants = cva(
  "inline-flex items-center justify-center font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        /** Gold CTA. One per surface — "New X", "Save", "Create". */
        primary: "bg-primary text-primary-foreground hover:opacity-90",
        // Live play: the action that starts something at the table (Start session,
        // Begin combat). Identical to `primary` on tome and grimoire; the Vellum
        // themes paint it oxblood through [data-variant="live"] in vellum.css.
        live: "bg-primary text-primary-foreground hover:opacity-90",
        /** Outlined, full-strength text. Generate, Import, Populate. */
        outline: "border border-border text-foreground hover:bg-accent hover:text-accent-foreground",
        /** Outlined, muted text. The single most common control in the app. */
        subtle: "border border-border text-muted-foreground hover:text-foreground hover:border-primary/50",
        /** No chrome at all — inline actions inside dense rows. */
        ghost: "text-muted-foreground hover:text-foreground",
        /**
         * Text-only, no box. Gold by default — "Open →", "Add", "+ Condition" — but
         * it reads `tone`, so a destructive text action ("Unequip", "Remove symbol
         * image") is red *at rest* rather than only on hover.
         *
         * That last part is why `tone` had to reach here: `ghost`'s ladder only fires
         * on `:hover`, and `destructive` draws a box these sites never had. 35 sites
         * across 31 files were stranded between the two.
         */
        link: "text-primary hover:opacity-80",
        destructive: "border border-destructive/40 text-destructive hover:bg-destructive/10",
        /** Filled pill — tags, counts, secondary navigation chips. */
        chip: "bg-muted text-muted-foreground hover:bg-muted/70 hover:text-foreground",
        /**
         * A row in a dropdown, popover or picker list — 38 sites across 22 files
         * (ItemSendMenu, CampaignSwitcher, the Scriptorium's slash menu, the spell/item search
         * results, PlayerLayout's account menu…).
         *
         * These were the one cluster wave 1 could not convert at all, and the reason
         * is in the base string above: `justify-center` is right for a button and
         * wrong for a menu row, which is left-aligned and full-bleed. `justify-start`
         * here beats it because cva emits variant classes after the base and both are
         * the same tailwind-merge group. Pair with `block` for the full-width form.
         *
         * It fills on hover rather than only changing text colour, which is what
         * separates it from `ghost`: a menu row's whole band is the hit target, so the
         * highlight has to cover the band.
         */
        menu: "justify-start text-left font-normal text-foreground hover:bg-muted",
        /**
         * A pill whose colour carries meaning. Pair with `tone` and `emphasis`;
         * the table below is the only place a tint is spelled out, so a new one
         * does not get to invent its own opacity ladder.
         */
        tinted: "border",
        /**
         * An equipment well: a full-width, left-aligned, two-line box (eyebrow label
         * over the item's name) that is a button in every state. The paper doll's
         * slots, and the weapon and Other rows on /play/inventory (EquipSlotRow).
         *
         * Its resting look is the EMPTY one: dashed `primary/50`, muted ink, lighting
         * up on hover. The other states ride existing axes rather than new ones:
         * filled is `active` (solid border, primary tint, see the compound below), and
         * "empty but something fits" is `tone="caution"`. A quiet well (empty, nothing
         * fits) has no axis worth adding for one site, so its caller overrides the
         * border and ink tokens. `block` stretches it; pair with `size="well"`.
         */
        well: "min-w-0 flex-col items-stretch justify-center text-left font-normal border border-dashed border-primary/50 text-muted-foreground hover:border-primary hover:bg-primary/5",
        /**
         * A tool in a tool rail or toolbelt: quiet until it is the armed one. The
         * box has a transparent border at rest so arming it (`active`: primary edge
         * and tint, see the compound below) moves nothing. Pair with `size="tile"`
         * for the icon-over-word tile, or any text size for a labelled button in a
         * grid. The map editor's rail and options slip, and the Play toolbelt.
         */
        tool: "border border-transparent text-muted-foreground hover:text-foreground hover:border-primary/50",
        /**
         * A dashed box for "this opens something that is not on screen yet": the
         * Portrait button on a low-art sheet, which fetches its picture on the click
         * (#1179). Dashed because the thing behind it is not drawn, as an empty well is.
         */
        dashed: "border border-dashed border-foreground/40 text-foreground hover:border-primary hover:bg-primary/5",
        /**
         * A colour swatch: a bordered square whose fill is the colour, set by the caller through `style`
         * (the colour IS the state, so no variant can name it). No hover change and no text. Pair with `icon-xs` or
         * `icon-sm`; `active` rings the swatch in use. The Illuminator's paint colours.
         */
        swatch: "border border-border",
        /**
         * A picture to choose: the image fills the box, and a primary edge on hover or focus says which one is under
         * the pointer. Transparent at rest so the edge moves nothing. Pair with `size="picture"`. The art picker's
         * grid (#1422).
         */
        picture: "overflow-hidden border-2 border-transparent bg-muted hover:border-primary focus-visible:border-primary",
      },
      size: {
        /**
         * No padding, no radius — a word of text that happens to be clickable
         * ("Cancel", "Save", "Add", "Open →") sitting inline in a row. Dozens of
         * `ghost` and `link` sites have no box at all, and giving them one would
         * change the layout around them.
         */
        "inline-xs": "gap-1 text-label",
        inline: "gap-1 text-label-lg",
        /**
         * The chromeless sizes in the *reading* face rather than the display one.
         *
         * `inline-xs` and `inline` are the only sizes with no box at all, but both
         * name a #552 label role, which carries Cinzel. A boxless action sitting in a
         * sentence of Crimson prose — "Undo", "Clear", a "Delete" at the end of a
         * body-text row — had nothing to reach for, so 29 sites stayed native and 10
         * more became AppButtons that cancel the forced face with a call-site
         * `class="text-body"`. That override is the anti-pattern; these are the fix.
         */
        "inline-body": "gap-1 text-body",
        "inline-caption": "gap-1 text-caption",
        xs: "gap-1 rounded px-2 py-0.5 text-label",
        sm: "gap-1.5 rounded-md px-3 py-1.5 text-label-lg",
        /** min-h-11 is a ≥44px tap target; a mouse at ≥md reverts to py-2, a finger keeps it at any width. */
        md: "gap-1.5 rounded-md px-3 py-2 min-h-11 md:pointer-fine:min-h-0 text-label-lg",
        /**
         * Boxless like `inline`, but 44px tall under a finger: a link standing on
         * its own line ("Privacy Policy", "Manage account") on a page a player
         * reads on a tablet.
         */
        "inline-touch": "gap-1 text-label-lg pointer-coarse:min-h-11",
        lg: "gap-1.5 rounded-md px-4 py-2 font-cinzel text-sm tracking-wider",
        /**
         * The one size that is NOT Cinzel. Every other size names a #552 label role,
         * which carries the display face and its letter-spacing — right for a button,
         * wrong for a row whose content is *reading* text: an @mention autocomplete
         * listing entity names, a mobile overflow sheet's nav rows, an item picker.
         *
         * Two agents reported this independently as the thing blocking `menu` from
         * covering their rows, having correctly refused to override the forced font
         * with a call-site class. 12 sites across 9 files.
         */
        body: "gap-2 rounded-md px-3 py-1.5 text-body",
        /**
         * The reading font at 0.75rem — the button-side twin of the field `caption`
         * size added in the same sweep. 16 sites across 13 files, typically a pair of
         * tight secondary actions ("Regenerate" / "Discard") under a generated result,
         * where `body` at 0.875rem visibly outweighs the text it sits beneath.
         */
        caption: "gap-1.5 rounded-md px-3 py-1.5 text-caption",
        /**
         * Fixed 1.625rem height, for a control dropped into a text editor's toolbar
         * row — RichTextEditor's `#toolbar-end` slot and the panes around it. The
         * height is fixed rather than padding-derived because these sit shoulder to
         * shoulder with the editor's own toolbar buttons and have to align to the
         * pixel; a `py-*` size drifts as soon as the type role changes.
         *
         * Introduced for 17 sites across 4 files, one of which had already resorted
         * to a `class="h-6.5"` override to line up. Today: ScriptoriumEditorToolbar,
         * ScriptoriumPreviewPane, PlayerNotesWidget and RestButtons.
         */
        toolbar: "gap-1 rounded px-2 h-6.5 text-label",
        /**
         * A strip closing a card edge to edge: the dashboard widget's "Show more"
         * footer. Pair with `block`. No radius, because the strip has no corners
         * of its own; the card it sits in clips them. Taller than `xs` because the
         * whole width is the target and it is pressed with a thumb as often as a
         * pointer.
         *
         * A size rather than `xs` plus `class="rounded-none py-1.5"`, which is what
         * the footer first shipped with: two overrides at a call site is a recipe
         * the catalogue cannot show and the next strip would copy by hand.
         */
        strip: "gap-1 px-3 py-1.5 text-label",
        /**
         * 20px. The floor was `icon-xs` (24px) and nine controls sat below it, which
         * is why they each stayed a hand-rolled `<button>` through five waves of the
         * #648 sweep: the ItemRow and CoinRow quantity steppers and PlayerLoadout at
         * 16px, the Spotify prev/next and the CharacterCreateAbilitiesStep steppers
         * at 20px.
         *
         * ONE size rather than two, and 20px rather than 16px, because the 16/20
         * split was not a distinction — ItemRow's stepper and
         * CharacterCreateAbilitiesStep's stepper are the same control written by two
         * authors. 20px is also the larger tap target, and two of the nine are
         * thumb-operated transport buttons where 16px is genuinely small.
         *
         * Do NOT add a 16px sibling: the ten remaining sub-24px controls are
         * colour-swatch pips where the colour IS the state, which is a fill problem,
         * not a size one.
         */
        /**
         * The box of an equipment well: a fingertip tall (2.75rem) at every width,
         * unlike `md`, whose min-h reverts at `md:`. Padding is tighter than `sm`
         * because the two lines inside carry their own type roles, so this names none.
         */
        well: "rounded-md px-2 py-1 min-h-11",
        /**
         * A tool tile: icon over a short word, a key cap pinned to the corner. A size
         * rather than call-site classes because it re-declares the whole box (fixed
         * height, minimum width, column flow), which is what a size is for. `relative`
         * anchors `KeyCap corner`; the word names its own role through the caller.
         */
        tile: "relative h-12 min-w-14 flex-col justify-center gap-0.5 rounded-md px-1 text-caption-sm",
        /**
         * An icon-only tool tile for a two-column rail: a fixed square, the key cap in its corner,
         * the tool's name in its tooltip.
         */
        "tile-icon": "relative size-11 justify-center rounded-md text-caption-sm",
        "icon-2xs": "h-5 w-5 rounded text-label",
        "icon-xs": "h-6 w-6 rounded text-label-lg",
        /** A square that fills its grid cell, no padding: the picture is the whole button. */
        picture: "aspect-square w-full rounded-md p-0",
        "icon-sm": "h-8 w-8 rounded-md text-label-lg",
      },
      /**
       * The control's outline. `pill` rounds it fully — a circular icon button, a
       * filter chip, a pill-shaped search field.
       *
       * The largest recipe still unexpressible after six waves: 88 sites, of which
       * 56 across 45 files are circular icon buttons alone (the mobile search clear,
       * the AI generate-dialog close, avatar actions). An axis rather than three new
       * sizes, because the shape is orthogonal to the box — every size can be a pill.
       *
       * Declared after `size` on purpose: cva emits variants in key order, so
       * `rounded-full` lands after the size's own `rounded`/`rounded-md` and wins the
       * border-radius group in tailwind-merge. Moving this key above `size` silently
       * un-rounds every pill, which is why the ordering is asserted.
       */
      shape: { default: "", pill: "rounded-full" },
      /**
       * The background the control carries **at rest** — the companion to `fill`,
       * which only ever paints one on hover. Together they cover the two halves a
       * call site can ask for.
       *
       * Intended for the bordered-neutral variants (`subtle`, `outline`) and `ghost`:
       * a copy button, an accordion header, a picker card that reads as a raised
       * surface before you touch it. The variants whose background IS their identity
       * — `primary`, `chip`, `tinted` — already paint one and should not be given a
       * second.
       *
       * 41 sites, 25 of them `bg-card` across 17 files. The `muted` value normalizes
       * five different opacities (/20 /30 /40 /50 and bare) onto one, which is the
       * same trade every size in this sweep makes.
       */
      surface: { none: "", card: "bg-card", muted: "bg-muted/40" },
      // ^ declared BEFORE `active` on purpose. cva emits in key order and both write
      // the background group, so with `surface` last a selected button carrying
      // `surface="card"` silently lost `active`'s `bg-primary/10` tint — the toggle
      // still worked, it just stopped looking selected. Found at a call site that
      // worked around it rather than reporting it; the ordering is now asserted.
      /**
       * Selected state for toggles and segmented pickers.
       *
       * Deliberately carries no `border-primary`: `ghost`, `link` and `chip` set no
       * border *width*, so a border colour on them paints nothing, and adding the
       * width unconditionally would make every ghost toggle jump 1px when selected.
       * The bordered variants pick the colour up through the compound rules below.
       */
      active: {
        /**
         * Gold is the default because that is what every selected toggle in the app
         * looked like — but it is only the default now, not the only option. See the
         * active × tone compounds below: 28 toggles across 24 files have a selected
         * state that is deliberately NOT gold (Spotify green on the soundboard's
         * repeat/shuffle, emerald on the vendor offer, destructive red on the
         * crafting proficiency locks), and each of them stayed hand-rolled through
         * three waves of this sweep because `active` ignored `tone`.
         */
        true: "text-primary hover:text-primary",
        false: "",
      },
      /**
       * Whether a selected control paints a background, or only recolours.
       *
       * `tint` is the default and is what `active` has always done, so nothing moves.
       * `none` exists for the fifteen controls whose selected state is the glyph's
       * COLOUR and nothing else — the inspiration star, the favourite star,
       * CastButton, the Spotify transport, the bottom-nav tabs. A star with a filled
       * box behind it reads as two competing signals, which is why every one of those
       * fifteen stayed hand-rolled rather than adopt `active`.
       *
       * The tint moved out of `active.true` and into compounds below so that this
       * axis can suppress it. Ordering matters there and is commented at the site.
       */
      activeFill: { tint: "", none: "" },
      block: { true: "w-full", false: "" },
      /**
       * Whether the button paints a *background* on hover, as opposed to only
       * recolouring its text.
       *
       * This is the single largest recipe the #648 sweep could not express: 104
       * `hover:bg-muted` and 116 `hover:bg-<tone>/N` occurrences across 69 and 84
       * files. `ghost` deliberately has no background at any time, and every one of
       * those sites wanted one on hover — so they each wrote it inline, and
       * RichTextEditor's toolbar (29 buttons behind one `tbCls()` helper) could not
       * convert a single control without it.
       *
       * Separate from `variant` rather than a `ghost-fill` variant, because it
       * composes: a toolbar toggle is `ghost` + fill, a menu row is `menu` (which
       * carries its own fill, since a row's whole band is the hit target), and a
       * destructive icon button is `ghost` + fill + `tone="danger"`.
       *
       *   none   — text-only hover. The default; every existing call site keeps it.
       *   muted  — neutral wash. Toolbar buttons, list rows, icon actions.
       *   tone   — tinted by `tone`, via the compounds below.
       */
      fill: { none: "", muted: "hover:bg-muted", tone: "" },
      /**
       * Press feedback for touch, on `active:` rather than `hover:`.
       *
       * `fill`'s twin, and it exists because `fill` cannot serve the mobile-only
       * screens. A `:hover` state on a touch device sticks after the tap — the
       * button stays lit until you touch something else — so `NpcDetailMobile`,
       * `NpcEditMobile`, `MonsterSheetMobile`, `MonsterEditMobile` and
       * `DmBottomNav` all deliberately use `active:` instead and could not adopt
       * the primitive at all. Eight controls across those five files, every one a
       * `md:hidden` surface: unlike most rejected axis proposals, the sites here
       * agree with each other and the reason is functional rather than cosmetic.
       *
       * Compose it with `fill` rather than instead of it — a control that is both
       * pointer- and touch-reachable wants `fill="muted" press="muted"`.
       */
      press: {
        none: "",
        muted: "active:bg-muted",
        tone: "",
        /**
         * For the solid fills — `primary`, `link`, `tinted`+`solid` — whose feedback
         * is a dim rather than a wash. It also cancels the `hover:opacity-90` those
         * variants bake in, which is the point: on a touch-only screen that hover
         * sticks after the tap, and the alternative was every call site writing
         * `class="hover:opacity-100 active:opacity-90"` to undo the primitive — the
         * exact override this axis exists to remove. tailwind-merge resolves the two
         * `hover:opacity-*` against each other, and this one is emitted later.
         */
        dim: "hover:opacity-100 active:opacity-90",
      },
      /**
       * What a `tinted` button means. Semantic rather than hue-named so the palette
       * stays changeable: each maps to a `--color-tone-*` custom property a theme
       * can reassign, whereas `tone="red"` would pin the colour here.
       *
       * Read by `tinted`, by `ghost` (see the ghost/danger compound below), and by
       * `fill="tone"` on any variant. Ignored otherwise.
       */
      tone: {
        /**
         * No tone — the default, and the reason this value exists at all.
         *
         * `tone` used to default to `primary`, which made "explicitly primary"
         * indistinguishable from "unspecified": a `{ variant: "ghost", tone: "primary" }`
         * compound would have fired on every plain ghost button in the app. That
         * blocked `ghost` + primary hover (`text-muted-foreground hover:text-primary`)
         * through four waves of the #648 sweep, reported four separate times.
         *
         * Safe to change because all 36 `tinted` call sites already pass an explicit
         * tone — checked before moving the default, since `tinted` is the variant that
         * would silently lose its colour otherwise.
         */
        neutral: "",
        /** The theme's accent — soundboard source tabs, "Drop chest in chat". */
        primary: "",
        /** Damage, destructive rolls. */
        danger: "",
        /** Healing, "with party", a connected integration. */
        success: "",
        /** Temporary HP, a browsable library — informational, not an outcome. */
        info: "",
        /** Magic and AI: spell slots, metamagic, generation. */
        arcane: "",
        /** Attunement, save DCs — noteworthy without being an outcome. */
        caution: "",
      },
      /**
       * How loud a `tinted` button is.
       *   soft    — resting pill, tints further on hover (DMG, HEAL, +Temp)
       *   strong  — selected/active, already at full tint (soundboard source tabs)
       *   outline — outlined until hovered (Drop chest in chat, roll actions)
       */
      /**
       *   soft    — resting pill, tints further on hover (DMG, HEAL, +Temp)
       *   strong  — selected/active, already at full tint (soundboard source tabs)
       *   outline — outlined until hovered (Drop chest in chat, roll actions)
       *   solid   — an opaque fill. The confirm-destructive and upgrade CTAs, which
       *             had no home at all: `primary` is gold by definition and
       *             `destructive` is outline-only, so 14 sites across 14 files stayed
       *             hand-rolled on raw `bg-destructive` / `bg-amber-500`.
       *
       * `solid` did not finish that job on its own. Eight of those buttons were still
       * native at #752 — not because the emphasis was missing but because
       * `--tone-danger` was a lighter red than `--destructive`, so converting one
       * repainted it. Six carried a comment saying no variant existed, which by then
       * was false. Reconciling the token (one red, aliased in theme.css) is what
       * actually converted them; there is no `destructive`+`solid` compound and none
       * is needed — a solid red CTA is `tinted`+`danger`+`solid`, a solid amber one
       * `tinted`+`caution`+`solid`, and every call site in the app now agrees.
       */
      emphasis: { soft: "", strong: "", outline: "", solid: "" },
    },
    compoundVariants: [
      // ── tinted × tone × emphasis ──────────────────────────────────────────
      // Spelled out cell by cell because Tailwind extracts classes statically and
      // `bg-tone-<x>/10` cannot be composed at runtime. The colour itself still is
      // not pinned here — each `tone-*` resolves through a custom property.
      /**
       * `tinted` + the untoned default: a plain pill, no colour. It exists because a
       * *dynamic* badge is all-or-nothing — AdminUsersTab's plan badge is
       * free/tester/pro and AdminProvidersTab's is text/image/audio/embedding, and in
       * both the two or three coloured states mapped cleanly while the one neutral
       * state had nowhere to go, so the whole control stayed hand-rolled. One missing
       * state blocks the control, not just that state.
       */
      { variant: "tinted", tone: "neutral", emphasis: "soft", class: "bg-muted border-border text-muted-foreground" },
      { variant: "tinted", tone: "neutral", emphasis: "strong", class: "bg-muted border-border text-foreground" },
      { variant: "tinted", tone: "neutral", emphasis: "outline", class: "border-border text-muted-foreground hover:bg-muted" },

      { variant: "tinted", tone: "primary", emphasis: "soft", class: "bg-tone-primary/10 border-tone-primary/30 text-tone-primary hover:bg-tone-primary/20" },
      { variant: "tinted", tone: "primary", emphasis: "strong", class: "bg-tone-primary/25 border-tone-primary/60 text-tone-primary" },
      { variant: "tinted", tone: "primary", emphasis: "outline", class: "border-tone-primary/40 text-tone-primary hover:bg-tone-primary/10" },

      { variant: "tinted", tone: "danger", emphasis: "soft", class: "bg-tone-danger/10 border-tone-danger/30 text-tone-danger hover:bg-tone-danger/20" },
      { variant: "tinted", tone: "danger", emphasis: "strong", class: "bg-tone-danger/25 border-tone-danger/60 text-tone-danger" },
      { variant: "tinted", tone: "danger", emphasis: "outline", class: "border-tone-danger/40 text-tone-danger hover:bg-tone-danger/10" },

      { variant: "tinted", tone: "success", emphasis: "soft", class: "bg-tone-success/10 border-tone-success/30 text-tone-success hover:bg-tone-success/20" },
      { variant: "tinted", tone: "success", emphasis: "strong", class: "bg-tone-success/25 border-tone-success/60 text-tone-success" },
      { variant: "tinted", tone: "success", emphasis: "outline", class: "border-tone-success/40 text-tone-success hover:bg-tone-success/10" },

      { variant: "tinted", tone: "info", emphasis: "soft", class: "bg-tone-info/10 border-tone-info/30 text-tone-info hover:bg-tone-info/20" },
      { variant: "tinted", tone: "info", emphasis: "strong", class: "bg-tone-info/25 border-tone-info/60 text-tone-info" },
      { variant: "tinted", tone: "info", emphasis: "outline", class: "border-tone-info/40 text-tone-info hover:bg-tone-info/10" },

      { variant: "tinted", tone: "arcane", emphasis: "soft", class: "bg-tone-arcane/10 border-tone-arcane/30 text-tone-arcane hover:bg-tone-arcane/20" },
      { variant: "tinted", tone: "arcane", emphasis: "strong", class: "bg-tone-arcane/25 border-tone-arcane/60 text-tone-arcane" },
      { variant: "tinted", tone: "arcane", emphasis: "outline", class: "border-tone-arcane/40 text-tone-arcane hover:bg-tone-arcane/10" },

      { variant: "tinted", tone: "caution", emphasis: "soft", class: "bg-tone-caution/10 border-tone-caution/30 text-tone-caution hover:bg-tone-caution/20" },
      { variant: "tinted", tone: "caution", emphasis: "strong", class: "bg-tone-caution/25 border-tone-caution/60 text-tone-caution" },
      { variant: "tinted", tone: "caution", emphasis: "outline", class: "border-tone-caution/40 text-tone-caution hover:bg-tone-caution/10" },

      // ── tinted × tone × solid ─────────────────────────────────────────────
      // `caution` takes black text rather than white: amber at full opacity fails
      // contrast against white, which is why the two hand-rolled amber CTAs this
      // replaces both wrote `text-black` themselves.
      { variant: "tinted", tone: "primary", emphasis: "solid", class: "bg-tone-primary border-tone-primary text-on-primary hover:opacity-90" },
      { variant: "tinted", tone: "danger", emphasis: "solid", class: "bg-tone-danger border-tone-danger text-on-danger hover:opacity-90" },
      { variant: "tinted", tone: "success", emphasis: "solid", class: "bg-tone-success border-tone-success text-on-success hover:opacity-90" },
      { variant: "tinted", tone: "info", emphasis: "solid", class: "bg-tone-info border-tone-info text-on-info hover:opacity-90" },
      { variant: "tinted", tone: "arcane", emphasis: "solid", class: "bg-tone-arcane border-tone-arcane text-on-arcane hover:opacity-90" },
      { variant: "tinted", tone: "caution", emphasis: "solid", class: "bg-tone-caution border-tone-caution text-on-caution hover:opacity-90" },
      { variant: "tinted", tone: "neutral", emphasis: "solid", class: "bg-muted border-border text-foreground hover:opacity-90" },

      // ── fill="tone" × tone ────────────────────────────────────────────────
      // Spelled out for the same reason as the tinted table: Tailwind extracts
      // classes statically, so `hover:bg-tone-<x>/10` cannot be composed at runtime.
      { fill: "tone", tone: "primary", class: "hover:bg-tone-primary/10" },
      { fill: "tone", tone: "danger", class: "hover:bg-tone-danger/10" },
      { fill: "tone", tone: "success", class: "hover:bg-tone-success/10" },
      { fill: "tone", tone: "info", class: "hover:bg-tone-info/10" },
      { fill: "tone", tone: "arcane", class: "hover:bg-tone-arcane/10" },
      { fill: "tone", tone: "caution", class: "hover:bg-tone-caution/10" },
      { press: "tone", tone: "primary", class: "active:bg-tone-primary/10" },
      { press: "tone", tone: "danger", class: "active:bg-tone-danger/10" },
      { press: "tone", tone: "success", class: "active:bg-tone-success/10" },
      { press: "tone", tone: "info", class: "active:bg-tone-info/10" },
      { press: "tone", tone: "arcane", class: "active:bg-tone-arcane/10" },
      { press: "tone", tone: "caution", class: "active:bg-tone-caution/10" },

      /**
       * The chromeless "remove this row" ✕ — 58 sites across 51 files, every one of
       * them a bare button whose only affordance was `hover:text-destructive`.
       *
       * It has to be a compound on `ghost` rather than a use of `destructive`,
       * because `destructive` draws a border and a resting box; these sites have no
       * box at all, and giving them one would put a visible outline around every ✕
       * in every editor list. Without this rule the sweep's only honest options were
       * to leave 58 sites native or to drop the red hover — and dropping it was
       * being independently judged "an accepted loss" file by file, which is how an
       * affordance disappears from an app without anyone deciding to remove it.
       */
      { variant: "ghost", tone: "danger", class: "hover:text-destructive" },
      /**
       * The "add another one" affordance — `text-muted-foreground hover:text-primary`,
       * used for add rows such as QuestObjectivesList, DiceRoller and EncounterLoot.
       * Only expressible once `neutral` became the default tone; before that this
       * rule would have repainted every ghost button.
       */
      { variant: "ghost", tone: "primary", class: "hover:text-primary" },
      /**
       * The rest of the ladder — a dim icon that takes on a semantic colour when you
       * point at it ("Drop to chat" going coin-gold, a heal action going green).
       *
       * `danger` above resolves to `text-destructive` rather than `text-tone-danger`
       * only because it predates these and is what the 58 converted remove-row
       * crosses already render. The two names now paint the same colour by
       * construction — `--tone-danger` is `var(--destructive)` since #752, because
       * "this deletes something" and "danger" were never two statements — so the
       * pair is interchangeable and renaming either way is churn.
       *
       * What is NOT optional is that they stay one colour. They diverged once
       * (hsl 0 84% 60% vs 0 72% 45%) and the cost was six solid-fill CTAs that
       * could not adopt the primitive without visibly changing shade, so they
       * stayed hand-rolled for five waves. `theme.test.ts` pins the alias.
       */
      /**
       * `subtle` gets the same ladder, recolouring its border alongside its text —
       * a bordered stepper or chip that goes gold/red/green when you point at it.
       * Its base already hovers `border-primary/50`, so only the toned cases and the
       * text half need spelling out. 15 sites across 14 files.
       */
      // `link` is toned at REST, not on hover — that is the whole point of it reading
      // `tone`. `primary` needs no rule: it is what the variant already renders.
      /**
       * `outline` + a neutral wash and nothing else — a bordered Copy, Render or
       * Cancel that lights up its background on hover without recolouring its text.
       * 29 sites across 25 files, reported by five separate passes.
       *
       * Only the text half needs stating: `fill="muted"` already beats the variant's
       * `hover:bg-accent`, because both are the background group. Its
       * `hover:text-accent-foreground` sits in a *different* group, so nothing
       * cancels it and every one of those sites read as "outline is wrong for this"
       * rather than "outline is one rule short". Setting it back to the resting
       * colour is what makes the hover a pure wash.
       */
      { variant: "outline", fill: "muted", class: "hover:text-foreground" },

      { variant: "link", tone: "danger", class: "text-destructive" },
      { variant: "link", tone: "success", class: "text-tone-success" },
      { variant: "link", tone: "info", class: "text-tone-info" },
      { variant: "link", tone: "arcane", class: "text-tone-arcane" },
      { variant: "link", tone: "caution", class: "text-tone-caution" },

      { variant: "subtle", tone: "primary", class: "hover:text-primary" },
      { variant: "subtle", tone: "danger", class: "hover:text-destructive hover:border-destructive/50" },
      { variant: "subtle", tone: "success", class: "hover:text-tone-success hover:border-tone-success/50" },
      { variant: "subtle", tone: "info", class: "hover:text-tone-info hover:border-tone-info/50" },
      { variant: "subtle", tone: "arcane", class: "hover:text-tone-arcane hover:border-tone-arcane/50" },
      { variant: "subtle", tone: "caution", class: "hover:text-tone-caution hover:border-tone-caution/50" },

      { variant: "ghost", tone: "success", class: "hover:text-tone-success" },
      { variant: "ghost", tone: "info", class: "hover:text-tone-info" },
      { variant: "ghost", tone: "arcane", class: "hover:text-tone-arcane" },
      { variant: "ghost", tone: "caution", class: "hover:text-tone-caution" },

      /**
       * The destructive menu row — "Sign Out", "Delete monster". Unlike `ghost`,
       * which only reddens on hover, a destructive *row* reads red at rest: it is
       * one entry in a list of otherwise-neutral options and has to be
       * distinguishable before you point at it.
       *
       * Its hover fill has to be restated because `menu`'s base sets
       * `hover:bg-muted`, and the two are the same tailwind-merge group — without
       * this the row would redden its text but still wash neutral on hover.
       *
       * This compound is here because two agents in wave 3 tried to convert those
       * two sites, found the combination silently produced no red, and correctly
       * left them native rather than ship a dead affordance.
       */
      { variant: "menu", tone: "danger", class: "text-destructive hover:bg-destructive/10" },

      /**
       * The rest of the ladder for `menu`. Like `danger` above these colour the row
       * AT REST — a "Cursed…" entry that reads arcane before you point at it — but
       * unlike `danger` they keep the neutral `hover:bg-muted` fill from the base.
       * That asymmetry is deliberate and comes from the call sites: a destructive row
       * earns a red hover band, an arcane one is just a differently-coloured option
       * in an otherwise ordinary list.
       *
       * `subtle`, `ghost` and `link` each got a full ladder when their gap surfaced;
       * `menu` only ever got `danger`, so `tone="arcane"` on a row was silently a
       * no-op and the site stayed hand-rolled.
       */
      { variant: "menu", tone: "primary", class: "text-primary" },
      { variant: "menu", tone: "success", class: "text-tone-success" },
      { variant: "menu", tone: "info", class: "text-tone-info" },
      { variant: "menu", tone: "arcane", class: "text-tone-arcane" },
      { variant: "menu", tone: "caution", class: "text-tone-caution" },

      // A selected swatch is ringed, not tinted: its fill is the colour it holds.
      { variant: "swatch", active: true, class: "ring-2 ring-primary ring-offset-1 ring-offset-card" },

      // ── well × state ──────────────────────────────────────────────────────
      // A filled well is `active`: the generic compounds below give it the tint, this
      // makes the border solid and restates the hover fill the variant's base owns.
      // A caution well is an empty one that could take something.
      { variant: "well", active: true, class: "border-solid border-primary/40 hover:border-primary/40 hover:bg-primary/15" },
      { variant: "well", tone: "caution", class: "border-tone-caution bg-tone-caution/10 text-ink-caution hover:border-tone-caution hover:bg-tone-caution/15" },

      // ── active × tone ─────────────────────────────────────────────────────
      // `primary` is intentionally absent: it is the default `tone`, so a compound
      // for it would fire on every plain `:active` button in the app and repaint the
      // existing look. The gold above stays the untoned default; these five are opt-in.
      { active: true, tone: "danger", class: "text-tone-danger hover:text-tone-danger" },
      { active: true, tone: "success", class: "text-tone-success hover:text-tone-success" },
      { active: true, tone: "info", class: "text-tone-info hover:text-tone-info" },
      { active: true, tone: "arcane", class: "text-tone-arcane hover:text-tone-arcane" },
      { active: true, tone: "caution", class: "text-tone-caution hover:text-tone-caution" },

      // ── active × activeFill ───────────────────────────────────────────────
      // The selected tint. It used to live in `active.true`; it is a compound now so
      // `activeFill="none"` can withhold it. The untoned gold MUST stay above the
      // five toned fills: compounds are emitted in source order, so a toned selected
      // button needs `bg-tone-<x>/15` to land after `bg-primary/10` to win the
      // background group — exactly the override that worked before, when the gold
      // was a variant (always emitted before any compound).
      { active: true, activeFill: "tint", class: "bg-primary/10" },
      { active: true, activeFill: "tint", tone: "danger", class: "bg-tone-danger/15" },
      { active: true, activeFill: "tint", tone: "success", class: "bg-tone-success/15" },
      { active: true, activeFill: "tint", tone: "info", class: "bg-tone-info/15" },
      { active: true, activeFill: "tint", tone: "arcane", class: "bg-tone-arcane/15" },
      { active: true, activeFill: "tint", tone: "caution", class: "bg-tone-caution/15" },
      // After the tint on purpose: the armed tool restates the background and edge.
      { variant: "tool", active: true, class: "border-primary/70 bg-primary/15 text-foreground hover:text-foreground hover:border-primary/70" },

      // Only the variants that already draw a border get the selected border colour,
      // and only while the button is untoned. Gating on `tone` matters: without it a
      // `tone="success"` selected button rendered green text on a green fill inside a
      // GOLD border, and the rule also outranked `tinted`'s own per-tone border from
      // the table above. The toned borders follow immediately below.
      { variant: "outline", active: true, tone: ["neutral", "primary"], class: "border-primary" },
      { variant: "subtle", active: true, tone: ["neutral", "primary"], class: "border-primary" },
      { variant: "destructive", active: true, tone: ["neutral", "primary"], class: "border-primary" },
      { variant: "tinted", active: true, tone: ["neutral", "primary"], class: "border-primary" },

      // Applied regardless of variant: a border colour on a variant that sets no
      // border *width* paints nothing, which is the same reasoning the `active`
      // comment gives for leaving the width alone.
      { active: true, tone: "danger", class: "border-tone-danger" },
      { active: true, tone: "success", class: "border-tone-success" },
      { active: true, tone: "info", class: "border-tone-info" },
      { active: true, tone: "arcane", class: "border-tone-arcane" },
      { active: true, tone: "caution", class: "border-tone-caution" },
    ],
    defaultVariants: {
      variant: "subtle", size: "sm", active: false, block: false,
      tone: "neutral", emphasis: "soft", fill: "none", press: "none", surface: "none", shape: "default",
      activeFill: "tint",
    },
  },
);

export type ButtonVariants = VariantProps<typeof buttonVariants>;
export type ButtonVariant = NonNullable<ButtonVariants["variant"]>;
export type ButtonSize = NonNullable<ButtonVariants["size"]>;
export type ButtonTone = NonNullable<ButtonVariants["tone"]>;
export type ButtonEmphasis = NonNullable<ButtonVariants["emphasis"]>;
export type ButtonFill = NonNullable<ButtonVariants["fill"]>;
export type ButtonPress = NonNullable<ButtonVariants["press"]>;
export type ButtonActiveFill = NonNullable<ButtonVariants["activeFill"]>;
export type ButtonShape = NonNullable<ButtonVariants["shape"]>;
export type ButtonSurface = NonNullable<ButtonVariants["surface"]>;

/* ── Enumerations for the component catalogue (#622) ──────────────────────────
   `cva` does not expose its own config, so the catalogue at /dev/components
   cannot read the variant and size keys back off `buttonVariants`. Listing them
   here would normally rot the moment someone adds a variant — which is exactly
   the failure the catalogue exists to prevent — so the two assertions below make
   that a compile error instead of a silently missing column. */

type Assert<T extends true> = T;

export const BUTTON_VARIANTS = [
  "primary", "live", "outline", "subtle", "ghost", "link", "destructive", "chip", "tinted", "menu", "well", "tool", "dashed", "swatch", "picture",
] as const satisfies readonly ButtonVariant[];

export const BUTTON_SIZES = [
  "inline-xs", "inline", "inline-body", "inline-caption", "inline-touch", "xs", "sm", "md", "lg", "body", "caption", "toolbar", "strip", "well", "tile", "tile-icon", "icon-2xs", "icon-xs", "icon-sm", "picture",
] as const satisfies readonly ButtonSize[];

// `[X] extends [never]` rather than `X extends never`: a naked conditional
// distributes over `never` and collapses to `never`, which would make the guard
// vacuously pass.
export type AssertVariantsListed = Assert<
  [Exclude<ButtonVariant, (typeof BUTTON_VARIANTS)[number]>] extends [never] ? true : false
>;
export type AssertSizesListed = Assert<
  [Exclude<ButtonSize, (typeof BUTTON_SIZES)[number]>] extends [never] ? true : false
>;

export const BUTTON_TONES = [
  "neutral", "primary", "danger", "success", "info", "arcane", "caution",
] as const satisfies readonly ButtonTone[];

/**
 * The tones that actually carry a colour. `tinted` and `fill="tone"` are meaningless
 * without one, so the catalogue and the tests iterate this rather than BUTTON_TONES.
 */
export const BUTTON_COLOUR_TONES = BUTTON_TONES.filter((t) => t !== "neutral");

export const BUTTON_EMPHASES = ["soft", "strong", "outline", "solid"] as const satisfies readonly ButtonEmphasis[];

export const BUTTON_FILLS = ["none", "muted", "tone"] as const satisfies readonly ButtonFill[];
export const BUTTON_PRESSES = ["none", "muted", "tone", "dim"] as const satisfies readonly ButtonPress[];
export const BUTTON_ACTIVE_FILLS = ["tint", "none"] as const satisfies readonly ButtonActiveFill[];

export const BUTTON_SHAPES = ["default", "pill"] as const satisfies readonly ButtonShape[];

export const BUTTON_SURFACES = ["none", "card", "muted"] as const satisfies readonly ButtonSurface[];

export type AssertSurfacesListed = Assert<
  [Exclude<ButtonSurface, (typeof BUTTON_SURFACES)[number]>] extends [never] ? true : false
>;

export type AssertShapesListed = Assert<
  [Exclude<ButtonShape, (typeof BUTTON_SHAPES)[number]>] extends [never] ? true : false
>;

export type AssertFillsListed = Assert<
  [Exclude<ButtonFill, (typeof BUTTON_FILLS)[number]>] extends [never] ? true : false
>;

export type AssertPressesListed = Assert<
  [Exclude<ButtonPress, (typeof BUTTON_PRESSES)[number]>] extends [never] ? true : false
>;
export type AssertActiveFillsListed = Assert<
  [Exclude<ButtonActiveFill, (typeof BUTTON_ACTIVE_FILLS)[number]>] extends [never] ? true : false
>;

export type AssertTonesListed = Assert<
  [Exclude<ButtonTone, (typeof BUTTON_TONES)[number]>] extends [never] ? true : false
>;
export type AssertEmphasesListed = Assert<
  [Exclude<ButtonEmphasis, (typeof BUTTON_EMPHASES)[number]>] extends [never] ? true : false
>;

/**
 * Grows an `icon-xs` button to a 44px thumb target below `md`. 1.5rem is a fine
 * pointer target and a poor finger one, and every icon-only control small enough
 * to be worth `icon-xs` has the same problem.
 *
 * Separate from `CARD_OVERLAY_ACTION` because the scrim and the touch target are
 * two unrelated decisions that happened to ship together: the reveal control's
 * `inline` form needs the second without the first, and inlining the same two
 * classes there is how a rule like this stops being one rule.
 */
/**
 * How big the glyph inside a button is.
 *
 * `:icon` used to hard-code `h-3.5 w-3.5`, so any call site wanting another size
 * had to bypass the prop entirely and hand-write the icon through the `#icon`
 * slot. 58 sites had done exactly that — 20 at h-3, 19 at h-4, 9 at h-5 — which is
 * the same "primitive forces a value, call sites route around it" failure as
 * AppSelect's `tone` and `weight`, wearing a disguise: using a slot is not a class
 * override, so it never tripped the rule that would have surfaced it.
 *
 * Not derived from the button `size`, which would have been the tidier story:
 * measured across those call sites the correlation is genuinely weak (`inline-xs`
 * takes h-3 eight times and h-5 six times), so deriving it would be inventing a
 * rule the app does not follow. The slot remains for icons that need more than a
 * size — a colour, an opacity, a conditional `animate-pulse`, a non-icon component.
 */
export const BUTTON_ICON_SIZES = ["xs", "sm", "md", "lg"] as const;
export type ButtonIconSize = (typeof BUTTON_ICON_SIZES)[number];

export const ICON_SIZE_CLASS: Record<ButtonIconSize, string> = {
  xs: "h-3 w-3",
  sm: "h-3.5 w-3.5",
  md: "h-4 w-4",
  lg: "h-5 w-5",
};

// A finger needs 44px on a tablet as much as on a phone, whatever its width.
export const ICON_TOUCH_TARGET = "max-md:h-11 max-md:w-11 pointer-coarse:h-11 pointer-coarse:w-11";

/**
 * The dark scrim a control wears when it floats over card artwork.
 *
 * Not a `variant`, because it is not a new meaning: it is `ghost` plus a scrim,
 * and the scrim is the whole point. It is fixed dark rather than theme-tinted
 * because it sits on top of a portrait or an illustration, where a background
 * that follows the theme vanishes against half the pictures in the app — and
 * for the same reason, whatever you pair it with needs a fixed *light* colour
 * rather than a theme token. See `RevealControl`'s `overlay` form for what
 * happens when that half is forgotten.
 *
 * It lives here, exported, because the alternative is what actually happened:
 * the same recipe hand-written into NpcList, MonsterList and RevealControl,
 * and then drifting.
 */
export const CARD_OVERLAY_SCRIM = "bg-black/50 backdrop-blur-sm hover:bg-black/70";

/**
 * The icon-only version — Reveal and Edit in an entity card's corner, and the
 * buttons in a mobile detail screen's app bar. Pair it with `size="icon-xs"`
 * and a text colour.
 *
 * Kept distinct from the bare scrim because the touch override is square: a
 * *labelled* overlay button (the item vault's "Edit") would get `w-11` forced
 * onto it and crush its own label, so labelled ones take `CARD_OVERLAY_SCRIM`
 * plus a `min-h` of their own.
 */
export const CARD_OVERLAY_ACTION = `${CARD_OVERLAY_SCRIM} ${ICON_TOUCH_TARGET}`;
