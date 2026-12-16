import { cva, type VariantProps } from "class-variance-authority";

/**
 * AppRange's one recipe (#1424). Before it, twelve components each drew a raw `<input type="range">` with their
 * own track classes (h-1 or h-1.5, rounded or not, bg-border or the browser's own), three of them inside
 * per-feature wrappers (RangeControl, PanelRange, PaintSlider) that were themselves copies of one control.
 *
 * The track is the input's own box (`appearance-none`, `bg-border`); the thumb is drawn by `.app-range` in
 * components.css from `currentColor` and `--range-thumb`, because no utility reaches a `::-webkit-slider-thumb`
 * and `accent-color` only colours a thumb the browser draws itself, which it stops doing once the track is
 * restyled (Safari) or never did (Firefox). So the accent axis sets the text colour, and the size axis sets the
 * thumb's diameter beside the track's height.
 */
export const rangeVariants = cva(
  "app-range w-full min-w-0 cursor-pointer appearance-none rounded-full bg-border disabled:cursor-not-allowed disabled:opacity-40",
  {
    variants: {
      size: {
        /** Dense rows: the soundboard's per-track volume and trim. */
        sm: "h-1 [--range-thumb:0.75rem]",
        /** Default: panels and toolbars. */
        md: "h-1.5 [--range-thumb:0.875rem]",
        /** A choice made with the slider itself (StopSlider): a thumb big enough to be the subject. */
        lg: "h-1 [--range-thumb:1.375rem]",
      },
      /**
       * `success` is a meaning, not a colour: in the soundboard it marks a recorded layer against a generated
       * one (VolumeSlider). Anything else is `primary`, which follows the theme.
       */
      accent: {
        primary: "text-primary",
        success: "text-tone-success",
      },
    },
    defaultVariants: { size: "md", accent: "primary" },
  },
);

export type RangeVariants = VariantProps<typeof rangeVariants>;
export type RangeSize = NonNullable<RangeVariants["size"]>;
export type RangeAccent = NonNullable<RangeVariants["accent"]>;

/* Enumerations for the catalogue at /dev/components, guarded like BUTTON_VARIANTS (see appButtonVariants.ts). */
type Assert<T extends true> = T;

export const RANGE_SIZES = ["sm", "md", "lg"] as const satisfies readonly RangeSize[];
export const RANGE_ACCENTS = ["primary", "success"] as const satisfies readonly RangeAccent[];

export type AssertRangeSizesListed = Assert<[Exclude<RangeSize, (typeof RANGE_SIZES)[number]>] extends [never] ? true : false>;
export type AssertRangeAccentsListed = Assert<
  [Exclude<RangeAccent, (typeof RANGE_ACCENTS)[number]>] extends [never] ? true : false
>;
