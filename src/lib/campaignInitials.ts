/** "The Kind Country" is KC: a leading article says nothing about which campaign this is. */
export function campaignInitials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const telling = words.length > 1 && /^(the|an?)$/i.test(words[0]) ? words.slice(1) : words;
  return telling
    .slice(0, 2)
    .map((word) => Array.from(word)[0].toUpperCase())
    .join("");
}
