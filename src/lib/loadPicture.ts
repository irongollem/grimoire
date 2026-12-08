/** Decode a picture from a URL or a Blob. A URL is asked for with CORS so a canvas fed it can be read back. */
export function loadPicture(src: string | Blob): Promise<HTMLImageElement> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  return new Promise((resolve, reject) => {
    const img = new Image();
    // A canvas fed a cross-origin picture can only be read back when it was asked for with CORS.
    if (typeof src === "string") img.crossOrigin = "anonymous";
    img.onload = () => {
      if (typeof src !== "string") URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      if (typeof src !== "string") URL.revokeObjectURL(url);
      reject(new Error("The picture could not be read."));
    };
    img.src = url;
  });
}
