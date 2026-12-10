// Keyboard handling for the cartographer editor, as a pure decision function.
//
// The view owns the effects (undo, centring, mutating refs) and calls
// preventDefault exactly when this returns an action — which is what the
// original inline handler did on every branch that acted, and never on a
// branch that fell through.

import type { Tool } from "@/cartographer/lib/tools";
import { resolveZoomKey, type ZoomTarget } from "@/lib/canvasControls/zoomKeys";
import type { MapEditorLayer } from "@/lib/locations/placeRoute";

/** The editor's three tabs under their code names: Base image, Drawing, Zoning. */
export type EditorLayer = "picture" | "drawing" | "plan";

/** The workbench's own name for an address layer (it keeps its code names: picture, drawing, plan). */
export function editorLayerOf(layer: MapEditorLayer): EditorLayer {
  if (layer === "base") return "picture";
  return layer === "zoning" ? "plan" : "drawing";
}

/** 1, 2 and 3 pick the tabs in the order the bar draws them. */
const LAYER_KEYS: Record<string, EditorLayer> = { "1": "picture", "2": "drawing", "3": "plan" };

export type KeyAction =
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "center" }
  /** Zoom shortcut: one step in or out, fit the whole map, or 100%. */
  | { kind: "zoom"; to: ZoomTarget }
  /** Place tool: degrees to add before taking mod 360. Q/E are 90° steps, [/] are 1° trims. */
  | { kind: "rotatePlace"; delta: number }
  /** Place tool: removes the selected prop (a no-op when none is). */
  | { kind: "deleteDressing" }
  /** Place tool: puts the armed item down without leaving the tool. */
  | { kind: "disarmPlace" }
  /** Angled wall: Enter ends the run in progress, keeping the segments drawn so far. */
  | { kind: "finishAngledWall" }
  /** Angled wall: Escape throws the unfinished run away and stays in the tool. */
  | { kind: "abandonAngledWall" }
  /** The wall finder is open: Escape closes it and writes nothing (#1197). */
  | { kind: "cancelWallFinder" }
  /** Select, Angled wall or Light: removes the selected angled wall or placed light (a no-op when none is). */
  | { kind: "deleteSelected" }
  /** Select: puts down whatever is picked (prop, light, wall or cell). */
  | { kind: "clearSelection" }
  /** Round brush: radius change in cells (`[` shrinks, `]` grows). */
  | { kind: "resizeBrush"; delta: number }
  /** Zoning's round brush: the same keys and step as the Drawing's, on its own radius. */
  | { kind: "resizeZoneBrush"; delta: number }
  /** B while Brush is already selected: switch its optional perimeter walls on or off. */
  | { kind: "toggleBrushWalls" }
  /** X: the active and second tile sets trade places, as Photoshop's X trades its two colours. */
  | { kind: "swapTileSets" }
  /** 1, 2, 3: switch to the Base image, Drawing or Zoning tab (only where the map has tabs). */
  | { kind: "selectLayer"; layer: EditorLayer }
  /** G: show or hide the square grid on every tab. */
  | { kind: "toggleGrid" }
  /** Z, D, F, E on the Zoning tab: the id of the Zoning tool whose key it is. */
  | { kind: "selectZoningTool"; tool: string }
  | { kind: "selectTool"; tool: Tool };

export interface KeyEventLike {
  key: string;
  /** The physical key (`KeyboardEvent.code`), for shortcuts whose `key` changes with Shift or layout. */
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** True when focus is in an input, textarea or contenteditable — the view derives this from ev.target. */
  targetIsTextEntry: boolean;
  /** Held keys must not repeatedly flip the brush's wall mode. */
  repeat?: boolean;
}

export interface KeyContext {
  activeTool: Tool;
  tools: ReadonlyArray<{ id: Tool; shortcut?: string; disabled?: boolean }>;
  /** The map has the Base image / Drawing / Zoning tabs (a site's map); 1, 2 and 3 do nothing without them. */
  hasLayerTabs?: boolean;
  /**
   * The tab that is up. Only the Drawing owns the tool letters, and on Zoning the same letters (D door, F fill, E
   * eraser on the Drawing) mean Zoning's tools; absent means a map without tabs, which is the Drawing.
   */
  layer?: EditorLayer;
  /** Zoning's tools and their keys (#1125 frame 19). Answered only while `layer` is "plan". */
  zoningTools?: ReadonlyArray<{ id: string; shortcut: string }>;
  /** Zoning's Zone tool has its round Brush in hand, so [ and ] size it. */
  zoneBrushActive?: boolean;
  /** "Find walls in the picture" is open, so Escape closes it before it means anything else. */
  wallFinderOpen?: boolean;
  /** Place has something armed (an object or a prop); Escape then puts it down before it leaves the tool. */
  placeArmed?: boolean;
  /** Angled wall has points down that are not yet a wall; Enter ends the run, Escape abandons it. */
  angledRunOpen?: boolean;
  /** An angled wall or a placed light is selected, so Delete has something to remove. */
  selectionDeletable?: boolean;
  /** Select has a placed prop picked, so Q/E and [ ] turn it (#1125). */
  selectedPropInSelect?: boolean;
  /** Anything at all is picked, so Escape puts it down before it means "back to Select". */
  selectionPresent?: boolean;
}

// Delete and Backspace are the same key on the two keyboard families.
const DRESSING_DELETE_KEYS = new Set(["delete", "backspace"]);
/** The tools in which a selected angled wall or placed light can be taken away with Delete. */
const SELECTION_TOOLS = new Set<Tool>(["select", "angledWall", "freehandWall", "light"]);

export const BRUSH_RADIUS_MIN = 0.5;
export const BRUSH_RADIUS_MAX = 6;
export const BRUSH_RADIUS_STEP = 0.25;

export function clampBrushRadius(radius: number): number {
  return Math.min(BRUSH_RADIUS_MAX, Math.max(BRUSH_RADIUS_MIN, radius));
}

const STAMP_ROTATIONS: Record<string, number> = { q: 270, e: 90, "[": 359, "]": 1 };

export function resolveKeyAction(ev: KeyEventLike, ctx: KeyContext): KeyAction | null {
  if (ev.targetIsTextEntry) return null;

  // Undo / redo — checked before the blanket modifier guard below.
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "z") {
    return ev.shiftKey ? { kind: "redo" } : { kind: "undo" };
  }

  const zoom = resolveZoomKey(ev);
  if (zoom) return { kind: "zoom", to: zoom };

  // Leave all other OS shortcuts alone.
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return null;

  const key = ev.key.toLowerCase();
  if (key === "c") return { kind: "center" };

  // Photoshop's swap. Shift+X means nothing (it used to be the swap while X was Wrap).
  if (key === "x") return ev.shiftKey ? null : { kind: "swapTileSets" };
  if (key === "g") return { kind: "toggleGrid" };
  // Shift+1 is the zoom-to-fit chord, resolved above; with Shift the digit is not a tab key.
  if (ctx.hasLayerTabs && !ev.shiftKey && key in LAYER_KEYS) return { kind: "selectLayer", layer: LAYER_KEYS[key] };

  // Z, D, F and E on Zoning. Checked before anything Drawing-shaped, because three of the letters are Drawing
  // shortcuts too, and the Drawing's tools must not be picked behind the DM's back while another tab is up.
  if (ctx.layer === "plan" && !ev.shiftKey) {
    const zoning = ctx.zoningTools?.find((t) => t.shortcut === key);
    if (zoning) return { kind: "selectZoningTool", tool: zoning.id };
    if (ctx.zoneBrushActive && (key === "[" || key === "]")) {
      return { kind: "resizeZoneBrush", delta: key === "[" ? -BRUSH_RADIUS_STEP : BRUSH_RADIUS_STEP };
    }
  }
  const onDrawing = ctx.layer === undefined || ctx.layer === "drawing";

  // Escape always means "back to Select" — none of the free letters
  // read naturally for it, and unlike every other tool it needs a way back
  // that works no matter which tool is currently active. Goes through the
  // same lookup-and-disabled-check as a shortcut letter rather than a bare
  // `{ kind: "selectTool", tool: "select" }`, so it stays a no-op if a future
  // context ever disables the tool instead of assuming it's always there.
  if (key === "escape") {
    if (ctx.wallFinderOpen) return { kind: "cancelWallFinder" };
    if (ctx.activeTool === "place" && ctx.placeArmed) return { kind: "disarmPlace" };
    if (ctx.activeTool === "angledWall" && ctx.angledRunOpen) return { kind: "abandonAngledWall" };
    if (ctx.activeTool === "select" && ctx.selectionPresent) return { kind: "clearSelection" };
    const select = ctx.tools.find((t) => t.id === "select");
    return select && !select.disabled ? { kind: "selectTool", tool: select.id } : null;
  }

  // Everything below is the Drawing's own: its tools, its picks, its brush.
  if (!onDrawing) return null;

  if (ctx.activeTool === "angledWall" && key === "enter" && ctx.angledRunOpen) return { kind: "finishAngledWall" };

  if (ctx.selectionDeletable && DRESSING_DELETE_KEYS.has(key) && SELECTION_TOOLS.has(ctx.activeTool)) {
    return { kind: "deleteSelected" };
  }

  if (ctx.activeTool === "brush" && (key === "[" || key === "]")) {
    return { kind: "resizeBrush", delta: key === "[" ? -BRUSH_RADIUS_STEP : BRUSH_RADIUS_STEP };
  }

  if (ctx.activeTool === "brush" && key === "b") {
    const brush = ctx.tools.find((tool) => tool.id === "brush");
    return brush && !brush.disabled && !ev.repeat ? { kind: "toggleBrushWalls" } : null;
  }

  // Q/E turn what Place holds, checked before the shortcut lookup so `e` turns it
  // instead of picking the Eraser. The editor decides whether that is the selected
  // prop or the armed item's rotation.
  if (ctx.activeTool === "select" && ctx.selectedPropInSelect && key in STAMP_ROTATIONS) {
    return { kind: "rotatePlace", delta: STAMP_ROTATIONS[key] };
  }
  if (ctx.activeTool === "place") {
    if (key in STAMP_ROTATIONS) return { kind: "rotatePlace", delta: STAMP_ROTATIONS[key] };
    if (DRESSING_DELETE_KEYS.has(key)) return { kind: "deleteDressing" };
  }

  const tool = ctx.tools.find((t) => t.shortcut === key);
  if (tool && !tool.disabled) return { kind: "selectTool", tool: tool.id };

  return null;
}
