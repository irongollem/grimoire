import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/vue";
import { classifyPlainError, matchesIgnored, plainErrorMessage, wrapsIgnoredFailure } from "./plainErrors";

const IGNORED = [/NetworkError when attempting to fetch resource/, /Load failed/, "The operation was aborted"];

/** What the SDK builds for a thrown plain object, before `beforeSend`. */
function syntheticEvent(): ErrorEvent {
  return {
    type: undefined,
    exception: {
      values: [{ type: "Error", value: "Object captured as exception with keys: code, details, hint, message" }],
    },
  };
}

/** The object postgrest-js returns when the fetch itself rejects (DUNGEON-GRIMOIRE-J). */
const transportFailure = {
  code: "",
  details: "",
  hint: "",
  message: "TypeError: NetworkError when attempting to fetch resource. (ypdokpdpvtmyzkltnmsq.supabase.co)",
};

describe("plainErrorMessage", () => {
  it("reads the message of an error-shaped plain object", () => {
    expect(plainErrorMessage(transportFailure)).toBe(transportFailure.message);
  });

  it("leaves real Errors, primitives and messageless objects to the SDK", () => {
    expect(plainErrorMessage(new Error("boom"))).toBeNull();
    expect(plainErrorMessage("boom")).toBeNull();
    expect(plainErrorMessage(null)).toBeNull();
    expect(plainErrorMessage({ code: "42501" })).toBeNull();
    expect(plainErrorMessage({ message: "" })).toBeNull();
  });
});

describe("matchesIgnored", () => {
  it("matches strings as substrings and RegExps by test, as ignoreErrors does", () => {
    expect(matchesIgnored("x The operation was aborted y", IGNORED)).toBe(true);
    expect(matchesIgnored("TypeError: Load failed", IGNORED)).toBe(true);
    expect(matchesIgnored("permission denied for table quests", IGNORED)).toBe(false);
  });
});

describe("classifyPlainError", () => {
  it("drops a dropped connection thrown as a plain object", () => {
    expect(classifyPlainError(syntheticEvent(), transportFailure, IGNORED)).toBeNull();
  });

  it("titles and groups any other plain object by its code and message", () => {
    const original = { code: "42501", details: "", hint: "", message: "permission denied for table quests" };
    const event = classifyPlainError(syntheticEvent(), original, IGNORED);
    expect(event?.exception?.values?.[0]).toMatchObject({
      type: "PostgrestError 42501",
      value: "permission denied for table quests",
    });
    expect(event?.fingerprint).toEqual(["plain-object-error", "42501", "permission denied for table quests"]);
  });

  it.each([
    ["no code", { message: "oops" }, "PostgrestError", ""],
    ["an empty code", { code: "", message: "oops" }, "PostgrestError", ""],
    ["a non-string code", { code: 42, message: "oops" }, "PostgrestError", ""],
    ["a string code", { code: "PGRST116", message: "oops" }, "PostgrestError PGRST116", "PGRST116"],
  ])("titles and groups an object with %s", (_label, original, type, codeInFingerprint) => {
    const event = classifyPlainError(syntheticEvent(), original, IGNORED);
    expect(event?.exception?.values?.[0]?.type).toBe(type);
    expect(event?.fingerprint).toEqual(["plain-object-error", codeInFingerprint, "oops"]);
  });

  it("leaves an event from a real Error untouched", () => {
    const event = syntheticEvent();
    expect(classifyPlainError(event, new Error("NetworkError when attempting to fetch resource"), IGNORED)).toBe(event);
    expect(event.fingerprint).toBeUndefined();
  });
});

// DUNGEON-GRIMOIRE-1E: an iPhone dropped an embed-content request that never reached the edge. supabase-js titles every
// unanswered call "Failed to send a request to the Edge Function" and keeps the browser's own error on `context`.
describe("wrapsIgnoredFailure (DUNGEON-GRIMOIRE-1E)", () => {
  /** supabase-js's FunctionsFetchError, shaped as it is thrown. */
  function fetchError(inner: Error) {
    return Object.assign(new Error("Failed to send a request to the Edge Function"), { name: "FunctionsFetchError", context: inner });
  }

  it("ignores a dropped connection supabase-js wrapped on `context`", () => {
    expect(wrapsIgnoredFailure(fetchError(new TypeError("Load failed")), IGNORED)).toBe(true);
  });

  it("ignores it when our own code rewrapped it on `cause`", () => {
    const rewrapped = new Error("Failed to send a request to the Edge Function", { cause: fetchError(new TypeError("Load failed")) });
    expect(wrapsIgnoredFailure(rewrapped, IGNORED)).toBe(true);
  });

  it("still reports a function that answered with an error status", () => {
    // FunctionsHttpError keeps the Response on `context`; a refusal is a real fault, not a tunnel.
    const refused = Object.assign(new Error("Edge Function returned a non-2xx status code"), { context: new Response("{}", { status: 500 }) });
    expect(wrapsIgnoredFailure(refused, IGNORED)).toBe(false);
  });

  it("still reports an unanswered call whose cause is not a dropped connection", () => {
    expect(wrapsIgnoredFailure(fetchError(new TypeError("Invalid header value")), IGNORED)).toBe(false);
  });
});
