import { describe, expect, it } from "vitest";
import type { AskItem } from "@/composables/ask/askItems";
import { hasTold } from "./askInterviewStory";

const reply = (id: number, text: string): AskItem => ({ kind: "reply", id, text, who: null });
const user = (id: number, text: string): AskItem => ({ kind: "user", id, text });

describe("hasTold", () => {
  // Bug caught: Turn this into my canon enabled on nothing told, or on what was said before the interview began.
  it("is true only once the DM has said something since the interview's opening", () => {
    const opened = [user(1, "Earlier question"), reply(3, "Tell me.")];
    expect(hasTold(opened, 3)).toBe(false);
    expect(hasTold([...opened, user(4, "A siege.")], 3)).toBe(true);
  });
});
