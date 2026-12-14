import { describe, expect, it } from "vitest";
import { parseInvite } from "./inviteToken";

const TOKEN = "3f2b6c1e-9a4d-4e8b-b1c2-0d5e7f8a9b10";

describe("parseInvite", () => {
  it.each([
    ["the bare token", TOKEN],
    ["a pasted link", `https://app.example/join/${TOKEN}`],
    ["a link with a trailing slash", `https://app.example/join/${TOKEN}/`],
    ["a token with the spaces a paste leaves", `  ${TOKEN}\n`],
  ])("reads %s, so a good invite is never refused", (_what, input) => {
    expect(parseInvite(input)).toEqual({ token: TOKEN });
  });

  it("asks for an invite when the box is empty, rather than calling nothing invalid", () => {
    expect(parseInvite("   ")).toEqual({ error: "Enter an invite link or code." });
  });

  it.each([
    ["a word", "sugarwell"],
    ["a link to somewhere else", "https://app.example/join/nope"],
    ["only slashes", "//"],
    ["a token with text stuck to it", `${TOKEN}x`],
  ])("refuses %s instead of opening a join page that can only fail", (_what, input) => {
    expect(parseInvite(input)).toEqual({ error: "That doesn't look like a valid invite link or code." });
  });
});
