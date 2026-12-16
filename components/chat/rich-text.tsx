import { Fragment } from "react";

/** Minimal, safe rendering of assistant text: paragraphs, bullet/numbered lists, **bold** and links. */
export function RichText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-2">
      {blocks.map((block, i) => {
        const lines = block.split("\n").filter((l) => l.trim());
        if (lines.length && lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
          const ordered = /^\s*\d/.test(lines[0]!);
          const items = lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""))}</li>);
          return ordered ? (
            <ol key={i} className="list-decimal space-y-1 pl-5">
              {items}
            </ol>
          ) : (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {items}
            </ul>
          );
        }
        return (
          <p key={i}>
            {lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 ? <br /> : null}
                {inline(l.replace(/^#{1,6}\s+/, ""))}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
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
