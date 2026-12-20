import { describe, expect, it, vi } from "vitest";
import { createInkClient, InkSupersededError, type InkPort, type InkWorkerLike } from "@/mapwright/lib/ink/inkClient";
import { createInkQueue, type InkRunner } from "@/mapwright/lib/ink/inkJobs";
import type { TownSnapshot } from "@/mapwright/lib/town/growth";
import type { InkPhase, InkReply, InkRequest, LandRenderJob, RenderResult, TownRenderJob } from "@/mapwright/lib/ink/inkJobs";

const job = {} as Omit<TownRenderJob, "kind">;
const result = (souls: number) => ({ souls }) as RenderResult;

class FakeWorker implements InkWorkerLike {
  onmessage: InkWorkerLike["onmessage"] = null;
  onerror: InkWorkerLike["onerror"] = null;
  sent: InkRequest[] = [];
  stopped = false;
  postMessage(message: InkRequest) {
    this.sent.push(message);
  }
  terminate() {
    this.stopped = true;
  }
  reply(reply: InkReply) {
    this.onmessage?.({ data: reply } as MessageEvent<InkReply>);
  }
}

function fakeClient(page?: (post: (reply: InkReply) => void) => Promise<InkPort>) {
  const made: FakeWorker[] = [];
  const client = createInkClient(() => {
    made.push(new FakeWorker());
    return made[made.length - 1];
  }, page);
  return { client, made };
}

describe("the ink client", () => {
  it("hands on the growth in order and before the picture, and nothing after it", async () => {
    // Bug: a snapshot posted out of order or late, painting a half-grown town over the finished map.
    const heard: string[] = [];
    const snapshot = (stage: string) => ({ stage }) as TownSnapshot;
    const run: InkRunner = async (_job, _onPhase, onGrowth) => {
      onGrowth?.(snapshot("land"));
      onGrowth?.(snapshot("town"));
      return result(1);
    };
    let post!: (reply: InkReply) => void;
    const client = createInkClient(null, async (to) => createInkQueue(run, (post = to)));
    await client.render({ output: "bitmap" } as Omit<TownRenderJob, "kind">, undefined, (s) => heard.push(s.stage)).then(() => heard.push("picture"));
    post({ id: 1, snapshot: snapshot("roads") });
    expect(heard).toEqual(["land", "town", "picture"]);
  });

  it("gives each caller its own phases and picture, and closes a picture nobody awaits", async () => {
    // Bug: replies matched by arrival order, or an unclaimed bitmap held for ever.
    const { client, made } = fakeClient();
    const phases: InkPhase[] = [];
    const first = client.render(job);
    const second = client.render(job, (phase) => phases.push(phase));
    made[0].reply({ id: 2, phase: "model" });
    made[0].reply({ id: 2, ok: true, result: result(2) });
    made[0].reply({ id: 1, ok: true, result: result(1) });
    expect((await first).souls).toBe(1);
    expect((await second).souls).toBe(2);
    expect(phases).toEqual(["model"]);
    const close = vi.fn();
    made[0].reply({ id: 1, ok: true, result: { bitmap: { close } } as unknown as RenderResult });
    expect(close).toHaveBeenCalledOnce();
  });

  it("tells a superseded drawing apart from a failed one", async () => {
    // Bug: the page showing an error each time the slider overtakes a drawing.
    const { client, made } = fakeClient();
    const skipped = client.render(job);
    const failed = client.render(job);
    made[0].reply({ id: 1, ok: false, superseded: true, message: "replaced" });
    made[0].reply({ id: 2, ok: false, message: "too large" });
    await expect(skipped).rejects.toBeInstanceOf(InkSupersededError);
    await expect(failed).rejects.not.toBeInstanceOf(InkSupersededError);
    await expect(failed).rejects.toThrow("too large");
  });

  it("sends a land as a land job, and lets a land bitmap supersede a town's and a town's a land's", async () => {
    // Bug: the land method posting a town job, or the supersede rule looking at one kind only, so a roll that
    // switches maker leaves the old drawing to land on the new screen.
    const { client, made } = fakeClient();
    const town = client.render({ output: "bitmap" } as Omit<TownRenderJob, "kind">);
    const land = client.renderLand({ output: "bitmap" } as Omit<LandRenderJob, "kind">);
    expect(made[0].sent.map((request) => request.job.kind)).toEqual(["render", "render-land"]);
    await expect(town).rejects.toBeInstanceOf(InkSupersededError);
    const next = client.render({ output: "bitmap" } as Omit<TownRenderJob, "kind">);
    await expect(land).rejects.toBeInstanceOf(InkSupersededError);
    made[0].reply({ id: 3, ok: true, result: result(3) });
    expect((await next).souls).toBe(3);
  });

  it("rejects everything owed when the worker dies, and starts afresh after", async () => {
    // Bug: a promise that never settles, or jobs posted to a dead worker.
    const { client, made } = fakeClient();
    const owed = client.render(job);
    made[0].onerror?.({ message: "boom" } as ErrorEvent);
    await expect(owed).rejects.toThrow("boom");
    const next = client.render(job);
    expect(made).toHaveLength(2);
    client.dispose();
    await expect(next).rejects.toThrow("stopped");
    expect(made[1].stopped).toBe(true);
  });

  it("draws on the page when the worker cannot, including what it had already been sent", async () => {
    // Bug: an older browser getting an error instead of its map.
    const served: number[] = [];
    const { client, made } = fakeClient(async (post) => ({ id }: InkRequest) => {
      served.push(id);
      post({ id, ok: true, result: result(id) });
    });
    const first = client.render(job);
    made[0].reply({ id: 1, ok: false, unsupported: true, message: "no canvas" });
    expect((await first).souls).toBe(1);
    expect((await client.render(job)).souls).toBe(2);
    expect(served).toEqual([1, 2]);
    expect(made[0].stopped).toBe(true);
    expect(made).toHaveLength(1);
  });

  it("rejects every older bitmap, running or waiting, as soon as a newer one is asked for", async () => {
    // Bug: a superseded picture that was already running still resolving, so the caller had to check it itself.
    const { client, made } = fakeClient();
    const running = client.render({ ...job, output: "bitmap" });
    const waiting = client.render({ ...job, output: "bitmap" });
    const phases: InkPhase[] = [];
    const newest = client.render({ ...job, output: "bitmap" }, (phase) => phases.push(phase));
    await expect(running).rejects.toBeInstanceOf(InkSupersededError);
    await expect(waiting).rejects.toBeInstanceOf(InkSupersededError);
    const close = vi.fn();
    made[0].reply({ id: 1, phase: "model" });
    made[0].reply({ id: 1, ok: true, result: { bitmap: { close } } as unknown as RenderResult });
    expect(close).toHaveBeenCalledOnce();
    made[0].reply({ id: 3, ok: true, result: result(3) });
    expect((await newest).souls).toBe(3);
  });

  it("does not let a bitmap supersede a PNG, or a PNG a bitmap", async () => {
    // Bug: a download lost because the slider moved after it.
    const { client, made } = fakeClient();
    const png = client.render({ ...job, output: "png" });
    const first = client.render({ ...job, output: "bitmap" });
    const second = client.render({ ...job, output: "png" });
    made[0].reply({ id: 1, ok: true, result: result(1) });
    made[0].reply({ id: 2, ok: true, result: result(2) });
    made[0].reply({ id: 3, ok: true, result: result(3) });
    expect((await png).souls).toBe(1);
    expect((await first).souls).toBe(2);
    expect((await second).souls).toBe(3);
  });

  it("stops the page's own drawing when disposed, even before its generator has loaded", async () => {
    // Bug: dispose on the page fallback freeing nothing: jobs waiting on the import still ran after unmount.
    let load: (port: InkPort) => void = () => {};
    const ported = vi.fn();
    const dispose = vi.fn();
    const client = createInkClient(null, () => new Promise<InkPort>((resolve) => (load = resolve)));
    const owed = client.render(job);
    client.dispose();
    await expect(owed).rejects.toThrow("stopped");
    load(Object.assign(ported, { dispose }));
    await Promise.resolve();
    await Promise.resolve();
    expect(ported).not.toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledOnce();
  });
});
