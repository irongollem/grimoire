/* The kernel's Web Worker: everything it does is jobs.ts. */
import { answer, type KernelRequest } from "@/mapwright/lib/jobs";

globalThis.onmessage = (event: MessageEvent<KernelRequest>) => {
  const { reply, transfer } = answer(event.data);
  globalThis.postMessage(reply, { transfer });
};
