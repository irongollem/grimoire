/*
 * Canvases that draw nothing and remember what was drawn onto what, for the tests of the code that composes
 * pictures (#1456).
 */
import type { CanvasLike, MakeCanvas } from "@/mapwright/lib/ink/render";

export function recordingCanvases(): { make: MakeCanvas; drawnOn(canvas: CanvasLike): CanvasLike[]; written: string[] } {
  const written: string[] = [];
  const drawn = new Map<CanvasLike, CanvasLike[]>();
  const make: MakeCanvas = (width, height) => {
    const canvas = { width, height, pixels: [] as number[], getContext: (): unknown => context };
    const images: CanvasLike[] = [];
    drawn.set(canvas, images);
    const noop = () => {};
    const known: Record<string, unknown> = {
      canvas,
      drawImage: (image: CanvasLike) => images.push(image),
      fillText: (text: string) => written.push(text),
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: (data: { data: Uint8ClampedArray }) => {
        canvas.pixels = Array.from(data.data);
      },
      createPattern: () => ({}),
      createRadialGradient: () => ({ addColorStop: noop }),
    };
    const context = new Proxy(known, { get: (held, name: string) => held[name] ?? noop, set: () => true });
    return canvas;
  };
  return { make, drawnOn: (canvas) => drawn.get(canvas) ?? [], written };
}
