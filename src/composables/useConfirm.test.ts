import { describe, expect, it } from "vitest";
import { useConfirm } from "@/composables/useConfirm";

describe("useConfirm", () => {
  it("answers an open dialog 'no' when another opens over it (bug: its caller waits for ever and its screen stays locked)", async () => {
    const { confirm, _resolve, dialog } = useConfirm();
    const first = confirm("Replace the picture?");
    const second = confirm("Discard changes?");
    await expect(first).resolves.toBe(false);
    expect(dialog.value?.message).toBe("Discard changes?");
    _resolve(true);
    await expect(second).resolves.toBe(true);
  });
});
