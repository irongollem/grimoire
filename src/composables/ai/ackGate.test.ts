import { describe, expect, it } from "vitest";
import { createAckGate } from "./ackGate";

describe("createAckGate", () => {
  // One Continue ran two queued AI actions when a second caller joined the open question; and the
  // likeness gate, which kept one resolver, left the first action waiting forever. Each caller must
  // hear back, and only the one the DM was asked about may go ahead.
  it("declines an action asked while the dialog is up, and lets only the first through", async () => {
    const gate = createAckGate();
    const first = gate.ask();
    const second = gate.ask();
    expect(gate.open.value).toBe(true);
    await expect(second).resolves.toBe(false);

    gate.confirm();

    await expect(first).resolves.toBe(true);
    expect(gate.open.value).toBe(false);
  });

  it("asks afresh after an answer, so a cancelled notice asks again on the next action", async () => {
    const gate = createAckGate();
    const first = gate.ask();
    gate.cancel();
    await expect(first).resolves.toBe(false);

    const again = gate.ask();
    expect(gate.open.value).toBe(true);
    gate.confirm();
    await expect(again).resolves.toBe(true);
  });
});
