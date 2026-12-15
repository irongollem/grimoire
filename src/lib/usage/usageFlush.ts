/**
 * Sends the buffered usage counters to `record_usage` (#1437 d1). Lazy-loaded.
 * Silent by design: a failed send puts the counts back and the next flush
 * retries; the server also no-ops past 30 calls an hour.
 */
import { supabase } from "../supabase";
import { drain, restore } from "./usageBuffer";
import type { UsageItem } from "./usageEvents";

const MAX_ITEMS_PER_CALL = 60;
const MAX_N_PER_ITEM = 200;
export const FLUSH_INTERVAL_MS = 5 * 60 * 1000;

function splitLarge(items: UsageItem[]): UsageItem[] {
  const out: UsageItem[] = [];
  for (const item of items) {
    let left = item.n;
    while (left > 0) {
      const n = Math.min(left, MAX_N_PER_ITEM);
      out.push({ ...item, n });
      left -= n;
    }
  }
  return out;
}

export async function flushUsage(): Promise<void> {
  const items = splitLarge(drain());
  for (let at = 0; at < items.length; at += MAX_ITEMS_PER_CALL) {
    const chunk = items.slice(at, at + MAX_ITEMS_PER_CALL);
    try {
      const { error } = await supabase.rpc("record_usage", { p_items: chunk });
      if (error) {
        restore(items.slice(at));
        return;
      }
    } catch {
      restore(items.slice(at));
      return;
    }
  }
}

export function startUsageFlushing(): () => void {
  const onVisibility = () => {
    if (document.visibilityState === "hidden") void flushUsage();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const timer = setInterval(() => {
    void flushUsage(); // an empty buffer makes no call
  }, FLUSH_INTERVAL_MS);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    clearInterval(timer);
  };
}
