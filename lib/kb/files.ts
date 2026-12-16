/** Parses a knowledge-base markdown file with a small front-matter block (no server deps: used by the seed). */
export interface KbFile {
  slug: string;
  title: string;
  category: string;
  tags: string[];
  sourceUrls: string[];
  body: string;
}

export function parseKbFile(slug: string, text: string): KbFile {
  const m = text.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`${slug}: missing front matter`);
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  if (!meta.title || !meta.category) throw new Error(`${slug}: title and category are required`);
  const list = (v?: string) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return { slug, title: meta.title, category: meta.category, tags: list(meta.tags), sourceUrls: list(meta.sources), body: m[2]!.trim() };
}
