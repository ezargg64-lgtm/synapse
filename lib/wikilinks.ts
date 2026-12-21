export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= 120 && SLUG_REGEX.test(slug);
}

/** Turn arbitrary text into a slug: "Hello, World!" -> "hello-world". */
export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
}

// [[target]] or [[target|label]]. Target cannot contain brackets, pipes or newlines.
const WIKILINK_REGEX = /\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]*))?\]\]/g;

export type Wikilink = { slug: string; label: string };

/** All wikilinks in order of appearance (duplicates kept). Targets are slugified. */
export function extractWikilinks(markdown: string): Wikilink[] {
  const out: Wikilink[] = [];
  for (const match of markdown.matchAll(WIKILINK_REGEX)) {
    const raw = match[1].trim();
    const slug = isValidSlug(raw) ? raw : slugify(raw);
    if (!isValidSlug(slug)) continue;
    const label = match[2]?.trim() || raw;
    out.push({ slug, label });
  }
  return out;
}

/** Unique, valid target slugs referenced by the markdown. */
export function parseWikilinks(markdown: string): string[] {
  return [...new Set(extractWikilinks(markdown).map((l) => l.slug))];
}
