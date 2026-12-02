import { safeLocalStorage } from "@/lib/safeLocalStorage";

/**
 * The presentation this device closed, per campaign (#1299): a reload does not bring a closed card back, because
 * the closed moment is remembered here. Closing is per device, so nothing goes to the server.
 */
const KEY = (campaignId: string) => `grimoire:presented-closed:${campaignId}`;

export function readClosedPresentation(campaignId: string): string | null {
  try {
    return safeLocalStorage().getItem(KEY(campaignId));
  } catch {
    return null;
  }
}

export function writeClosedPresentation(campaignId: string, at: string): void {
  try {
    safeLocalStorage().setItem(KEY(campaignId), at);
  } catch {
    // A device that cannot remember closes it for this visit only.
  }
}
