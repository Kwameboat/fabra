/** Rough token count (≈4 characters per token for English); good enough for chunk sizing. */
export const approxTokens = (s: string) => Math.ceil(s.length / 4);

export interface ChunkOptions {
  targetTokens?: number;
  maxTokens?: number;
  overlapTokens?: number;
}

/**
 * Splits markdown into ~500–800-token chunks on paragraph boundaries, carrying the nearest
 * heading and a short overlap from the previous chunk so each chunk reads on its own.
 */
export function chunkMarkdown(title: string, body: string, opts: ChunkOptions = {}): string[] {
  const target = opts.targetTokens ?? 600;
  const max = opts.maxTokens ?? 800;
  const overlap = opts.overlapTokens ?? 80;

  // Paragraphs; very long ones are split by sentence.
  const paras: Array<{ text: string; heading: string | null }> = [];
  let heading: string | null = null;
  for (const block of body.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    const text = block.trim();
    if (!text) continue;
    const h = text.match(/^#{1,6}\s+(.+)$/m);
    if (h && text.split("\n").length === 1) {
      heading = h[1]!.trim();
      paras.push({ text, heading });
      continue;
    }
    if (approxTokens(text) <= max) paras.push({ text, heading });
    else {
      let buf = "";
      for (const sentence of text.split(/(?<=[.!?])\s+/)) {
        if (buf && approxTokens(buf + sentence) > target) {
          paras.push({ text: buf.trim(), heading });
          buf = "";
        }
        buf += `${sentence} `;
      }
      if (buf.trim()) paras.push({ text: buf.trim(), heading });
    }
  }

  const chunks: string[] = [];
  let current: string[] = [];
  let currentHeading: string | null = null;
  const flush = () => {
    if (!current.length) return;
    const prefix = `${title}${currentHeading && !current[0]!.startsWith("#") ? ` — ${currentHeading}` : ""}\n\n`;
    chunks.push(prefix + current.join("\n\n"));
  };
  for (const p of paras) {
    const size = approxTokens(current.join("\n\n"));
    if (current.length && size + approxTokens(p.text) > target) {
      flush();
      // Overlap: carry the tail of the previous chunk.
      const tail = current.join("\n\n");
      const carry = tail.slice(Math.max(0, tail.length - overlap * 4));
      current = [`…${carry.slice(carry.indexOf(" ") + 1)}`];
      currentHeading = p.heading;
    }
    if (!current.length) currentHeading = p.heading;
    current.push(p.text);
  }
  flush();
  return chunks.length ? chunks : [`${title}\n\n${body.trim()}`];
}
