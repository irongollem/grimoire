/**
 * The shelf's Names row (#1449, design frame 01): a Name card built from a culture's parts, opened from the first row of
 * Make. It is not an AI row: parts and a chain run in the browser, so it is offered at every stop of the AI slider,
 * No AI included, and carries no AI mark.
 */
import { IconPen } from "@/lib/icons";
import type { ShelfSource } from "@/lib/familiarShelf/shelf";

export const nameRow: ShelfSource = ({ openNames }) => [
  { id: "names", group: "make", label: "Names", hint: "by culture", ai: false, icon: IconPen, open: openNames },
];
