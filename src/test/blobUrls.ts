import { afterEach, beforeEach, vi } from "vitest";

// A test DOM makes object URLs that cannot be read back. Voice clips are now Blob URLs, so a test that asks "which
// clip played" needs to turn the URL into the bytes behind it. Call `useBlobUrls()` at the top of a test file.

const blobs = new Map<string, Blob>();
let counter = 0;

export function useBlobUrls(): void {
  beforeEach(() => {
    blobs.clear();
    counter = 0;
    vi.spyOn(URL, "createObjectURL").mockImplementation((object) => {
      counter += 1;
      const url = `blob:test/${counter}`;
      blobs.set(url, object as Blob);
      return url;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());
}

/** The text a Blob URL made by `useBlobUrls` holds. */
export async function textOfUrl(url: string): Promise<string> {
  const blob = blobs.get(url);
  if (blob === undefined) throw new Error(`no blob behind ${url}`);
  return blob.text();
}

export const textsOfUrls = (urls: readonly string[]): Promise<string[]> => Promise.all(urls.map(textOfUrl));
