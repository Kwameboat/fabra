/**
 * Turns an assistant answer (Markdown, as shown in the app) into WhatsApp text.
 * WhatsApp uses *bold*, _italic_ and plain URLs; it has no headings, tables or link syntax.
 */
export interface LinkSource {
  title: string;
  url: string;
}

const MAX = 4096;

export function toWhatsAppText(markdown: string, sources: LinkSource[] = [], appUrl?: string): string {
  let s = markdown.replace(/\r\n/g, "\n");
  // [title](url) → "title: url" (or just the url when the title is the url).
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t: string, u: string) => (t.trim() === u ? u : `${t.trim()}: ${absolute(u, appUrl)}`));
  // Headings → bold line.
  s = s.replace(/^#{1,6}\s+(.+)$/gm, (_, t: string) => `*${t.trim().replace(/\*+/g, "")}*`);
  // **bold** / __bold__ → *bold*.
  s = s.replace(/\*\*(.+?)\*\*/g, "*$1*").replace(/__(.+?)__/g, "*$1*");
  // Bullets "- " or "* " → "• ".
  s = s.replace(/^\s*[-*]\s+/gm, "• ");
  // Table rows → "a · b · c"; separator rows dropped.
  s = s
    .split("\n")
    .filter((line) => !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line))
    .map((line) => (/^\s*\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1).split("|").map((c) => c.trim()).join(" · ") : line))
    .join("\n");
  // Inline code / code fences: WhatsApp shows ``` as monospace, single backticks are noise.
  s = s.replace(/(?<!`)`([^`\n]+)`(?!`)/g, "$1");
  s = s.replace(/\n{3,}/g, "\n\n").trim();

  const links = sources
    .map((src) => ({ title: src.title, url: absolute(src.url, appUrl) }))
    .filter((src) => /^https?:\/\//.test(src.url) && !s.includes(src.url))
    .slice(0, 3);
  if (links.length) s += `\n\n${links.map((l) => `${l.title}: ${l.url}`).join("\n")}`;
  return s.length > MAX ? `${s.slice(0, MAX - 1)}…` : s;
}

function absolute(url: string, appUrl?: string): string {
  if (/^https?:\/\//.test(url) || !appUrl || !url.startsWith("/")) return url;
  return new URL(url, appUrl).toString();
}

/** Opt-out / opt-in keywords customers commonly send. */
export function keywordOf(text: string | null): "stop" | "start" | null {
  const t = (text ?? "").trim().toLowerCase();
  if (/^(stop|unsubscribe|stop updates)$/.test(t)) return "stop";
  if (/^(start|subscribe|start updates)$/.test(t)) return "start";
  return null;
}
