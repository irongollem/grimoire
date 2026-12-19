import { describe, expect, it } from "vitest";
import type { KernelReply, KernelRequest, PathJob } from "@/mapwright/lib/jobs";
import { createKernelClient, type KernelWorkerLike } from "@/mapwright/lib/kernelClient";

const job: PathJob = {
  kind: "path",
  terrain: {
    seed: 1,
    profile: { top: 6, bottom: 2, relief: 1, gain: 0.5, bias: 10, waterDepth: 2, rise: 2, greenery: 0 },
    strokes: [],
    pins: [],
  },
  cost: { slope: 0, water: null, cover: 0 },
  from: [0, 0],
  to: [16, 0],
  lod: 2,
  within: { x0: -64, y0: -64, x1: 64, y1: 64 },
};

class FakeWorker implements KernelWorkerLike {
  onmessage: KernelWorkerLike["onmessage"] = null;
  onerror: KernelWorkerLike["onerror"] = null;
  sent: KernelRequest[] = [];
  stopped = false;
  postMessage(message: KernelRequest) {
    this.sent.push(message);
  }
  terminate() {
    this.stopped = true;
  }
  reply(reply: KernelReply) {
    this.onmessage?.({ data: reply } as MessageEvent<KernelReply>);
  }
}

function fakeClient() {
  const made: FakeWorker[] = [];
  const client = createKernelClient(() => {
    made.push(new FakeWorker());
    return made[made.length - 1];
  });
  return { client, made };
}

const result = (cost: number) => ({ found: true, points: [], cost, limited: false, expanded: 0 });

describe("the kernel client", () => {
  it("gives each caller its own reply, in whatever order they arrive, from one worker", async () => {
    // Bug: replies matched by arrival order, or a worker started per job.
    const { client, made } = fakeClient();
    const first = client.run(job);
    const second = client.run(job);
    const [a, b] = made[0].sent;
    made[0].reply({ id: b.id, ok: true, result: result(2) });
    made[0].reply({ id: a.id, ok: true, result: result(1) });
    expect((await first).cost).toBe(1);
    expect((await second).cost).toBe(2);
    expect(made).toHaveLength(1);
  });

  it("rejects with the worker's message when a job failed", async () => {
    // Bug: an error reply resolved as a result.
    const { client, made } = fakeClient();
    const run = client.run(job);
    made[0].reply({ id: made[0].sent[0].id, ok: false, message: "too large" });
    await expect(run).rejects.toThrow("too large");
  });

  it("rejects everything owed when the worker dies, and starts afresh after", async () => {
    // Bug: a promise that never settles, or jobs posted to a dead worker.
    const { client, made } = fakeClient();
    const owed = [client.run(job), client.run(job)];
    made[0].onerror?.({ message: "boom" } as ErrorEvent);
    for (const run of owed) await expect(run).rejects.toThrow("boom");
    expect(made[0].stopped).toBe(true);
    const next = client.run(job);
    expect(made).toHaveLength(2);
    client.dispose();
    await expect(next).rejects.toThrow("stopped");
    expect(made[1].stopped).toBe(true);
  });

  it("rejects and forgets a job the worker could not be sent, and serves the next", async () => {
    // Bug: a DataCloneError leaving its entry owed for ever.
    const { client, made } = fakeClient();
    const first = client.run(job);
    made[0].reply({ id: made[0].sent[0].id, ok: true, result: result(1) });
    await first;
    const send = made[0].postMessage.bind(made[0]);
    made[0].postMessage = () => {
      throw new DOMException("could not be cloned", "DataCloneError");
    };
    await expect(client.run(job)).rejects.toThrow("could not be cloned");
    expect(client.owed).toBe(0);
    made[0].postMessage = send;
    const later = client.run(job);
    expect(client.owed).toBe(1);
    made[0].reply({ id: made[0].sent[1].id, ok: true, result: result(3) });
    expect((await later).cost).toBe(3);
    expect(made).toHaveLength(1);
  });

  it("does the job itself where there is no Worker", async () => {
    // Bug: the fallback posting to nothing.
    const path = await createKernelClient(null).run(job);
    expect(path.points).toHaveLength(5);
  });
});
