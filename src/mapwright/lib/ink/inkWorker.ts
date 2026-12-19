/* The renderer's Web Worker: everything it does is inkJobs.ts. */
import { snapshotBuffers } from "@/mapwright/lib/town/growth";
import { browserEnv, createInkQueue, createInkRunner, type InkReply, type InkRequest } from "@/mapwright/lib/ink/inkJobs";

const post = (reply: InkReply) => {
  const bitmap = "ok" in reply && reply.ok ? reply.result.bitmap : undefined;
  const transfer = "snapshot" in reply ? snapshotBuffers(reply.snapshot) : bitmap ? [bitmap] : [];
  globalThis.postMessage(reply, { transfer });
};

/** An older browser has no canvas or no fonts in a worker; the page then draws for itself. */
const able = typeof OffscreenCanvas !== "undefined" && "fonts" in globalThis;
const queue = able ? createInkQueue(createInkRunner(browserEnv((w, h) => new OffscreenCanvas(w, h))), post) : null;

globalThis.onmessage = (event: MessageEvent<InkRequest>) => {
  if (queue) queue(event.data);
  else post({ id: event.data.id, ok: false, unsupported: true, message: "No canvas in this worker." });
};
