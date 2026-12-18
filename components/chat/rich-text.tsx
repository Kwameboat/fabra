import { Fragment } from "react";

const LIST_RE = /^\s*([-*•]|\d+[.)])\s+/;

/** Minimal, safe rendering of assistant text: headings, paragraphs, bullet/numbered lists, **bold** and links. */
export function RichText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-3">
      {blocks.map((block, i) => (
        <Block key={i} lines={block.split("\n").filter((l) => l.trim())} />
      ))}
    </div>
  );
}

/** A block can mix a heading line, plain lines and list lines; each run is rendered on its own. */
function Block({ lines }: { lines: string[] }) {
  const out: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (LIST_RE.test(line)) {
      const items: string[] = [];
      while (i < lines.length && LIST_RE.test(lines[i]!)) items.push(lines[i++]!);
      const ordered = /^\s*\d/.test(items[0]!);
      const lis = items.map((l, j) => <li key={j}>{inline(l.replace(LIST_RE, ""))}</li>);
      out.push(
        ordered ? (
          <ol key={out.length} className="list-decimal space-y-1 pl-5 marker:text-muted-foreground">
            {lis}
          </ol>
        ) : (
          <ul key={out.length} className="list-disc space-y-1 pl-5 marker:text-muted-foreground">
            {lis}
          </ul>
        ),
      );
      continue;
    }
    if (isHeading(line, i, lines.length)) {
      out.push(
        <p key={out.length} className="font-display font-bold tracking-tight">
          {inline(line.replace(/^#{1,6}\s+/, "").replace(/^\*\*(.+)\*\*$/, "$1"))}
        </p>,
      );
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && !LIST_RE.test(lines[i]!) && !(para.length && /^#{1,6}\s/.test(lines[i]!))) para.push(lines[i++]!);
    out.push(
      <p key={out.length}>
        {para.map((l, j) => (
          <Fragment key={j}>
            {j > 0 ? <br /> : null}
            {inline(l)}
          </Fragment>
        ))}
      </p>,
    );
  }
  return out.length === 1 ? out[0] : <div className="space-y-1.5">{out}</div>;
}

/** "# Title", "**Title**" on its own line, or a short first line with no end punctuation that has text under it. */
function isHeading(line: string, index: number, count: number) {
  const t = line.trim();
  if (/^#{1,6}\s+/.test(t) || /^\*\*[^*]+\*\*$/.test(t)) return true;
  return index === 0 && count > 1 && t.length <= 60 && !/[.,;:!?)"”]$/.test(t);
}

function inline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)]+|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g);
  return parts.map((p, i) => {
    if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>;
    const md = p.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    const href = md?.[2] ?? (/^https?:\/\//.test(p) ? p.replace(/[.,;:]+$/, "") : null);
    if (href) {
      return (
        <a key={i} href={href} className="break-all underline" target={sameSite(href) ? undefined : "_blank"} rel="noopener noreferrer nofollow">
          {md?.[1] ?? prettyUrl(href)}
        </a>
      );
    }
    return <Fragment key={i}>{p}</Fragment>;
  });
}

function sameSite(href: string) {
  return typeof window !== "undefined" && href.startsWith(window.location.origin);
}

function prettyUrl(href: string) {
  try {
    const u = new URL(href);
    return u.pathname.length > 1 ? `${u.hostname}${u.pathname.length > 30 ? `${u.pathname.slice(0, 28)}…` : u.pathname}` : u.hostname;
  } catch {
    return href;
  }
}
