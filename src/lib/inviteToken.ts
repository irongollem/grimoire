/**
 * What a player pastes to join a campaign: the invite link, or the bare token at its end. There is no short code.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ParsedInvite = { token: string } | { error: string };

export function parseInvite(input: string): ParsedInvite {
  const raw = input.trim();
  if (!raw) return { error: "Enter an invite link or code." };
  const token = raw.includes("/") ? raw.split("/").filter(Boolean).pop() : raw;
  if (!token || !UUID_RE.test(token)) return { error: "That doesn't look like a valid invite link or code." };
  return { token };
}
