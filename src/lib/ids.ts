const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** Short random id such as "k3m9xq": readable in URLs, no look-alike characters. */
export function shortId(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function uid(prefix: string): string {
  return `${prefix}-${shortId(8)}`;
}

/** A custom-sport id from its name: "Pickle ball!" → "pickle-ball". */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
