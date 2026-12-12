import { describe, expect, it } from "vitest";
import { createAckGate } from "./ackGate";

describe("createAckGate", () => {
  // The likeness gate kept one resolver: a second action asked while the dialog was up replaced it,
  // and the first action never heard back.
  it("answers every caller that asked while the dialog was up", async () => {
    const gate = createAckGate();
    const first = gate.ask();
    const second = gate.ask();
    expect(gate.open.value).toBe(true);

    gate.confirm();

    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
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
