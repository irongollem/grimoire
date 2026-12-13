import type { PaintTool } from "@/illuminator/paint/session/types";

/** The tools that change the recipe's picture, and the ones that paint on it (#1181). */
export type PictureTool = "crop" | "edges" | "grade" | "vignette" | "texture" | "wash" | "focus";
export type WorkbenchTool = PictureTool | PaintTool;
