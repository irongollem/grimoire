import { describe, expect, it } from "vitest";
import { Heap } from "@/mapwright/lib/heap";

function drain<T>(heap: Heap<T>): T[] {
  const out: T[] = [];
  while (heap.size > 0) out.push(heap.pop() as T);
  return out;
}

describe("Heap", () => {
  it("pops in order whatever the pushes, repeats included (a sift that stops early or picks one child)", () => {
    const values = Array.from({ length: 200 }, (_, i) => (i * 73) % 101);
    const heap = new Heap<number>((a, b) => a < b);
    for (const value of values) heap.push(value);
    expect(drain(heap)).toEqual([...values].sort((a, b) => a - b));
  });

  it("keeps order when pushes come between pops (the last item left where the top was)", () => {
    const heap = new Heap<number>((a, b) => a < b);
    for (const value of [5, 9, 7]) heap.push(value);
    expect(heap.pop()).toBe(5);
    heap.push(1);
    heap.push(8);
    expect(drain(heap)).toEqual([1, 7, 8, 9]);
  });

  it("answers undefined when empty and can be used again", () => {
    const heap = new Heap<number>((a, b) => a < b);
    expect(heap.pop()).toBeUndefined();
    heap.push(2);
    expect(heap.pop()).toBe(2);
    expect(heap.pop()).toBeUndefined();
  });
});
