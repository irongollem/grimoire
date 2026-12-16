import type { RolledAction, RolledPart } from "@/lib/ask/askRoll";

/** The toast a Copy needs: only its failure path. */
interface CopyToast {
  error(message: string): unknown;
  fromError(cause: unknown): string;
}

/** The Copy button of a rolled preview: puts the part's text on the clipboard, and says so in a toast when it cannot (as the table card's Copy does). */
export function copyAction(key: string, toast: CopyToast): RolledAction {
  return {
    label: "Copy",
    doneLabel: "Copied",
    async run(parts: readonly RolledPart[]) {
      const text = parts.find((p) => p.key === key)?.value ?? "";
      try {
        await navigator.clipboard.writeText(text);
      } catch (cause) {
        toast.error(toast.fromError(cause));
        return { label: "Copy", ok: false, credits: 0, error: toast.fromError(cause) };
      }
      return { label: "Copy", ok: true, credits: 0 };
    },
  };
}
