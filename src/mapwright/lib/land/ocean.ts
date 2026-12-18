/*
 * Which water is the sea. Apart from sites.ts so that the drainage (rivers.ts, which sites.ts reads) can ask it
 * without a cycle: sites.ts's `oceanOf` is this function (the two are held equal in lakes.test.ts).
 */
import type { LandGrid } from "@/mapwright/public/land";

/**
 * 1 on every water node that joins the sheet's rim by water: the ocean. A closed basin of water inland is a lake and
 * is 0, so a lake shore is never taken for a coast with a harbour on it.
 */
export function seaOf(grid: LandGrid): Uint8Array {
  const { cols, rows, height } = grid;
  const ocean = new Uint8Array(cols * rows);
  const queue: number[] = [];
  const open = (i: number): void => {
    if (height[i] <= 0 && ocean[i] === 0) {
      ocean[i] = 1;
      queue.push(i);
    }
  };
  for (let c = 0; c < cols; c++) {
    open(c);
    open((rows - 1) * cols + c);
  }
  for (let r = 0; r < rows; r++) {
    open(r * cols);
    open(r * cols + cols - 1);
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const c = i % cols;
    if (c > 0) open(i - 1);
    if (c < cols - 1) open(i + 1);
    if (i >= cols) open(i - cols);
    if (i < cols * (rows - 1)) open(i + cols);
  }
  return ocean;
}
