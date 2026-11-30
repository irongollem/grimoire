/**
 * The new ability a character's sheet asked the editor for, handed back in memory (never in the address, which anyone can send
 * as a link): the sheet says it is waiting (`expectNewFeature`), the editor delivers what it made only to that waiting sheet
 * and only on the way back it was asked for (`deliverNewFeature`), and the sheet takes it once (`takeNewFeature`). A typed or
 * shared address cannot set any of it, and a reload starts with nothing.
 */
interface Waiting { memberId: string; returnTo: string }
interface Delivered { memberId: string; featureId: string }

let waiting: Waiting | null = null;
let delivered: Delivered | null = null;

/** The sheet of this character is about to open the editor, to be sent back to `returnTo`. */
export function expectNewFeature(memberId: string, returnTo: string): void {
  waiting = { memberId, returnTo };
  delivered = null;
}

/** The editor made `featureId` and is sending the person back to `returnTo`: kept only if a sheet is waiting for that way back. */
export function deliverNewFeature(returnTo: string, featureId: string): void {
  if (waiting === null || waiting.returnTo !== returnTo) return;
  delivered = { memberId: waiting.memberId, featureId };
  waiting = null;
}

/** The editor was left without making anything: nothing is waiting any more. */
export function abandonNewFeature(): void {
  waiting = null;
  delivered = null;
}

/** What was made for this character, once; null the second time, for another character, and when nothing was made. */
export function takeNewFeature(memberId: string): string | null {
  if (delivered === null || delivered.memberId !== memberId) return null;
  const id = delivered.featureId;
  delivered = null;
  return id;
}
