import { parsePublicUrl } from "@/lib/storage";

/**
 * Whether a picture can be opened in the Illuminator: any picture served from our storage, in either URL shape.
 * The recipe only ever reads the original, so it need not live in the bucket the bakes go to. An outside picture
 * cannot be read back into a canvas (it would taint it), so it stays as it is.
 */
export function canIlluminate(url: string | null): url is string {
  return url !== null && parsePublicUrl(url) !== null;
}
