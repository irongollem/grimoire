/*
 * One pointer on the glass pane over the rolled map (#1456): the pane lies exactly over the canvas, and what the
 * pointer does goes to the tool in hand, in the recipe's metres.
 */
import { shallowRef, watch, type ShallowRef } from "vue";
import { useResizeObserver } from "@vueuse/core";
import { metresAt } from "@/mapwright/lib/brush/sheetPoint";
import type { Point, View } from "@/mapwright/public/types";

export interface SheetGesture {
  begin(point: Point, options: { tapSlopMetres: number; metresPerPixel: number }): void;
  to(point: Point): void;
  end(): void;
  cancel(): void;
}

export function useSheetPointer(inputs: {
  svg: Readonly<ShallowRef<SVGSVGElement | null>>;
  canvas: () => HTMLCanvasElement | null;
  view: () => View;
  /** The tool that takes the pointer; null leaves the page to scroll. */
  tool: () => SheetGesture | null;
}) {
  // The canvas sits centred in its parent, so both can move it.
  const box = shallowRef({ left: 0, top: 0, width: 0, height: 0 });
  function measure() {
    const canvas = inputs.canvas();
    if (!canvas) return;
    box.value = { left: canvas.offsetLeft, top: canvas.offsetTop, width: canvas.offsetWidth, height: canvas.offsetHeight };
  }
  useResizeObserver(() => [inputs.canvas(), inputs.canvas()?.parentElement], measure);
  watch([inputs.canvas, inputs.view], measure, { immediate: true, flush: "post" });

  /** The one pointer at work. A second finger is not listened to. */
  let pointer: number | null = null;
  let working: SheetGesture | null = null;

  function at(event: PointerEvent): { point: Point; scale: number } | null {
    const rect = inputs.canvas()?.getBoundingClientRect();
    if (!rect || !rect.width) return null;
    const view = inputs.view();
    return { point: metresAt(view, rect, event.clientX, event.clientY), scale: rect.width / view.width };
  }

  function down(event: PointerEvent) {
    const tool = inputs.tool();
    if (!tool || event.button !== 0 || pointer !== null) return;
    const hit = at(event);
    if (!hit) return;
    event.preventDefault();
    // The press no longer moves focus, so it is let go by hand: a box being typed in gives up its value first, and
    // Enter afterwards goes to the drawing, not to the button last pressed.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    pointer = event.pointerId;
    working = tool;
    inputs.svg.value?.setPointerCapture?.(event.pointerId);
    // A finger wobbles more than a mouse before it means to drag.
    const slop = event.pointerType === "touch" ? 10 : 4;
    tool.begin(hit.point, { tapSlopMetres: slop / hit.scale, metresPerPixel: 1 / hit.scale });
  }

  function move(event: PointerEvent) {
    if (event.pointerId !== pointer) return;
    const hit = at(event);
    if (hit) working?.to(hit.point);
  }

  function up(event: PointerEvent) {
    if (event.pointerId !== pointer) return;
    pointer = null;
    working?.end();
  }

  /** The browser took the pointer away (a system gesture): what was half drawn is not kept. */
  function abort(event: PointerEvent) {
    if (event.pointerId !== pointer) return;
    pointer = null;
    working?.cancel();
  }

  return { box, down, move, up, abort };
}
