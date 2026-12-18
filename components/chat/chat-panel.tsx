"use client";

import {
  ArrowUp,
  BookOpen,
  Camera,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Plane,
  Receipt,
  RotateCcw,
  Scale,
  ShieldAlert,
  SquarePen,
  Store,
  ThumbsDown,
  ThumbsUp,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { RichText } from "./rich-text";

interface Source {
  kind: "kb" | "web" | "link";
  title: string;
  url: string;
  lastReviewed?: string | null;
}
interface Msg {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: Source[];
  hasPhoto?: boolean;
  rating?: 1 | -1 | null;
}

const STORAGE_KEY = "fabra_chat_conversation";
// Default starters for the floating chat (kept here, not in the launcher, so they load with the chat code).
const DEFAULT_SUGGESTIONS = ["How much to ship 20 kg from China?", "How do I pay a 1688 supplier?", "What is volumetric weight?"];
const SUGGESTION_ICONS: LucideIcon[] = [Receipt, Wallet, Plane, Scale, ShieldAlert, Store];

export interface ChatPanelProps {
  assistantName: string;
  suggestions?: string[];
  className?: string;
  /** Text to send right away (e.g. a suggested question tapped on /ask). */
  autoSend?: string | null;
  channel?: "app" | "web";
  /**
   * "page": full-page chat on /ask. The page scrolls and the composer floats above the bottom nav.
   * "panel": self-contained box (the floating chat). Messages scroll inside it.
   */
  variant?: "page" | "panel";
  /** Heading shown in the chat's top bar (the /ask page passes its h1 here). */
  title?: ReactNode;
  /** Extra buttons at the right of the top bar, e.g. Close. */
  actions?: ReactNode;
  /** Shown under the suggestions before the first message, e.g. guide links. */
  emptyExtra?: ReactNode;
}

export function ChatPanel({ assistantName, suggestions = DEFAULT_SUGGESTIONS, className, autoSend, channel = "app", variant = "panel", title, actions, emptyExtra }: ChatPanelProps) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<{ message: string; retry: string | null } | null>(null);
  const [needPhone, setNeedPhone] = useState(false);
  const [photo, setPhoto] = useState<{ path: string; name: string; preview: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLFormElement>(null);
  const sentAuto = useRef<string | null>(null);
  const firstScroll = useRef(true);
  const isPage = variant === "page";

  // Restore the last conversation on this device.
  useEffect(() => {
    const id = window.localStorage.getItem(STORAGE_KEY);
    if (!id) return;
    fetch(`/api/chat?conversationId=${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { messages?: Msg[] } | null) => {
        if (d?.messages) {
          setConversationId(id);
          setMessages(d.messages);
        } else window.localStorage.removeItem(STORAGE_KEY);
      })
      .catch(() => undefined);
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    if (!messages.length && !busy) return;
    const behavior: ScrollBehavior = firstScroll.current ? "auto" : "smooth";
    firstScroll.current = false;
    if (isPage) window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
    else listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior });
  }, [messages, busy, error, isPage]);

  // Grow the text box with its content, up to a few lines.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  // On the full page, lift the floating composer above the phone keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    const form = composerRef.current;
    if (!isPage || !vv || !form) return;
    const update = () => {
      const keyboard = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      form.style.setProperty("--kb", `${keyboard}px`);
      form.dataset.keyboard = keyboard > 80 ? "open" : "closed";
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [isPage]);

  async function send(raw: string) {
    const body = raw.trim();
    if ((!body && !photo) || busy || uploading) return;
    setError(null);
    setBusy(true);
    setText("");
    const pending: Msg = { id: `local-${Date.now()}`, role: "user", content: body || "Find products like this photo.", sources: [], hasPhoto: !!photo };
    setMessages((m) => [...m, pending]);
    const imagePath = photo?.path ?? null;
    if (photo) URL.revokeObjectURL(photo.preview);
    setPhoto(null);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId, text: body, imagePath, channel }) });
      const data = (await res.json()) as { conversationId?: string; messageId?: string; content?: string; sources?: Source[]; error?: string; code?: string };
      if (!res.ok) {
        if (data.code === "NO_CONVERSATION") {
          window.localStorage.removeItem(STORAGE_KEY);
          setConversationId(null);
        }
        if (data.code === "DAILY_ANON") setNeedPhone(true);
        // Take the unanswered question back out so a retry doesn't show it twice.
        setMessages((m) => m.filter((x) => x.id !== pending.id));
        setError({ message: data.error ?? "Something went wrong. Please try again.", retry: body && !imagePath ? body : null });
        return;
      }
      setConversationId(data.conversationId!);
      window.localStorage.setItem(STORAGE_KEY, data.conversationId!);
      setMessages((m) => [...m, { id: data.messageId!, role: "assistant", content: data.content!, sources: data.sources ?? [], rating: null }]);
    } catch {
      setMessages((m) => m.filter((x) => x.id !== pending.id));
      setError({ message: "You seem to be offline. Check your connection and try again.", retry: body && !imagePath ? body : null });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (autoSend && sentAuto.current !== autoSend) {
      sentAuto.current = autoSend;
      void send(autoSend);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSend]);

  async function upload(file: File) {
    setError(null);
    const form = new FormData();
    form.set("photo", file);
    setUploading(true);
    try {
      const res = await fetch("/api/chat/upload", { method: "POST", body: form });
      const data = (await res.json()) as { imagePath?: string; error?: string };
      if (!res.ok || !data.imagePath) setError({ message: data.error ?? "Couldn't upload that photo.", retry: null });
      else setPhoto({ path: data.imagePath, name: file.name, preview: URL.createObjectURL(file) });
    } catch {
      setError({ message: "Couldn't upload that photo.", retry: null });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function rate(id: string, rating: 1 | -1, comment?: string) {
    setMessages((m) => m.map((x) => (x.id === id ? { ...x, rating } : x)));
    await fetch("/api/chat/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messageId: id, rating, comment: comment ?? null }) }).catch(() => undefined);
  }

  function newChat() {
    window.localStorage.removeItem(STORAGE_KEY);
    setConversationId(null);
    setMessages([]);
    setError(null);
    setNeedPhone(false);
    setText("");
    inputRef.current?.focus();
  }

  const empty = messages.length === 0 && !busy;
  const canSend = !busy && !uploading && (!!text.trim() || !!photo);

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      {/* Top bar */}
      <div
        className={cn(
          "z-20 flex items-center gap-3 border-b border-border/70 px-3 py-2.5",
          isPage ? "sticky top-[4rem] -mx-4 bg-paper/90 px-4 backdrop-blur-xl" : "bg-white pt-[max(0.625rem,env(safe-area-inset-top))] sm:pt-2.5",
        )}
      >
        <Avatar className="size-9" />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate font-display text-base font-bold">{title ?? assistantName}</div>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-kente-green" aria-hidden /> Online · answers with sources
          </p>
        </div>
        {messages.length ? (
          <button type="button" onClick={newChat} className="flex min-h-10 items-center gap-1.5 rounded-full border bg-white px-3 text-sm font-semibold hover:border-ink/40">
            <SquarePen className="size-4" aria-hidden /> New chat
          </button>
        ) : null}
        {actions}
      </div>

      {/* Messages */}
      <div
        ref={listRef}
        className={cn("flex flex-col gap-5", isPage ? "pb-14 pt-5" : "min-h-0 flex-1 overflow-y-auto overscroll-contain bg-paper px-3 py-4")}
        aria-live="polite"
        aria-label="Chat messages"
      >
        {empty ? (
          <div className={cn("flex flex-col items-center text-center", isPage ? "pt-6" : "pt-2")}>
            <Avatar className="size-14 shadow-[0_10px_28px_-10px_rgb(233_168_0/0.9)]" />
            <p className={cn("mt-4 font-display font-bold tracking-tight", isPage ? "text-[1.7rem] leading-tight" : "text-xl")}>How can I help today?</p>
            <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
              I&apos;m {assistantName}. Paste a product link, send a photo, or ask about shipping, customs, duty, paying suppliers or selling in Ghana.
            </p>
            {suggestions.length ? (
              <ul className={cn("mt-6 grid w-full gap-2.5 text-left", isPage && "sm:grid-cols-2")} aria-label="Suggested questions">
                {suggestions.map((s, i) => {
                  const Icon = SUGGESTION_ICONS[i % SUGGESTION_ICONS.length]!;
                  return (
                    <li key={s} className="animate-rise" style={{ animationDelay: `${i * 40}ms` }}>
                      <button
                        type="button"
                        onClick={() => void send(s)}
                        className="flex min-h-13 w-full items-center gap-3 rounded-2xl text-left border border-border/80 bg-white px-3.5 py-2.5 text-sm font-medium shadow-soft transition hover:-translate-y-px hover:border-ink/30"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gold-soft text-ink" aria-hidden>
                          <Icon className="size-4" />
                        </span>
                        {s}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {emptyExtra ? <div className="mt-8 w-full text-left">{emptyExtra}</div> : null}
          </div>
        ) : null}

        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} data-role="user" className="animate-rise ml-auto max-w-[85%] rounded-[1.35rem] rounded-br-md bg-ink px-4 py-2.5 text-[0.95rem] text-white shadow-soft">
              {m.hasPhoto ? (
                <p className="mb-1 flex items-center gap-1.5 text-xs text-white/75">
                  <Camera className="size-3.5" aria-hidden /> Photo attached
                </p>
              ) : null}
              <p className="whitespace-pre-wrap break-words">{m.content}</p>
            </div>
          ) : (
            <div key={m.id} className="animate-rise flex gap-2.5">
              <Avatar className="mt-0.5 size-7" />
              <div className="min-w-0 flex-1">
                <div data-role="assistant" className="rounded-[1.35rem] rounded-tl-md border border-border/70 bg-white px-4 py-3 text-[0.95rem] leading-relaxed shadow-soft">
                  <RichText text={m.content} />
                  {m.sources.length ? <SourceChips sources={m.sources} /> : null}
                  {!m.id.startsWith("local-") ? <MessageActions text={m.content} rating={m.rating ?? null} onRate={(r, c) => void rate(m.id, r, c)} /> : null}
                </div>
              </div>
            </div>
          ),
        )}

        {busy ? (
          <div className="flex gap-2.5" role="status">
            <Avatar className="mt-0.5 size-7" />
            <div className="flex items-center gap-1 rounded-[1.35rem] rounded-tl-md border border-border/70 bg-white px-4 py-3.5 shadow-soft">
              <span className="sr-only">{assistantName} is thinking…</span>
              {[0, 1, 2].map((d) => (
                <span key={d} className="size-2 animate-bounce rounded-full bg-ink/45" style={{ animationDelay: `${d * 150}ms` }} aria-hidden />
              ))}
            </div>
          </div>
        ) : null}

        {error ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm">
            <p className="flex-1 font-medium text-destructive">{error.message}</p>
            {error.retry && !needPhone ? (
              <button type="button" onClick={() => void send(error.retry!)} className="flex min-h-9 items-center gap-1.5 rounded-full border bg-white px-3 font-semibold">
                <RotateCcw className="size-3.5" aria-hidden /> Try again
              </button>
            ) : null}
          </div>
        ) : null}
        {needPhone && conversationId ? (
          <PhoneUnlock
            conversationId={conversationId}
            onDone={() => {
              setNeedPhone(false);
              setError(null);
            }}
          />
        ) : null}
      </div>

      {/* Composer */}
      <form
        ref={composerRef}
        className={cn(
          "z-20",
          isPage
            ? "fixed inset-x-0 bottom-[calc(5.4rem+env(safe-area-inset-bottom))] px-3 pt-6 [background:linear-gradient(to_top,var(--color-paper)_55%,transparent)] data-[keyboard=open]:bottom-[var(--kb)] data-[keyboard=open]:pb-2"
            : "border-t border-border/70 bg-white p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]",
        )}
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <div className={cn(isPage && "mx-auto max-w-3xl")}>
          <div className={cn("rounded-[1.6rem] border border-input bg-white p-1.5 transition-shadow focus-within:border-ink/40", isPage ? "shadow-lift" : "shadow-soft")}>
            {photo || uploading ? (
              <div className="flex items-center gap-2 px-1.5 pb-1.5 pt-1">
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo.preview} alt="" className="size-12 rounded-xl object-cover" />
                ) : (
                  <span className="size-12 animate-pulse rounded-xl bg-secondary" aria-hidden />
                )}
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{photo ? photo.name : "Uploading photo…"}</span>
                {photo ? (
                  <button
                    type="button"
                    aria-label="Remove photo"
                    className="flex size-8 items-center justify-center rounded-full hover:bg-secondary"
                    onClick={() => {
                      URL.revokeObjectURL(photo.preview);
                      setPhoto(null);
                    }}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                ) : null}
              </div>
            ) : null}
            <div className="flex items-end gap-1">
              <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" id={`chat-photo-${variant}`} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
              <label
                htmlFor={`chat-photo-${variant}`}
                className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-ink"
                title="Send a photo"
              >
                <Camera className="size-5" aria-hidden />
                <span className="sr-only">Send a photo</span>
              </label>
              <label htmlFor={`chat-input-${variant}`} className="sr-only">
                Message {assistantName}
              </label>
              <textarea
                ref={inputRef}
                id={`chat-input-${variant}`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(text);
                  }
                }}
                rows={1}
                maxLength={4000}
                enterKeyHint="send"
                placeholder={`Message ${assistantName}`}
                className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-1.5 py-2 text-base leading-6 outline-none placeholder:text-muted-foreground/80 focus-visible:outline-none"
              />
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Send message"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ink text-white transition-[background-color,transform] active:scale-95 disabled:bg-secondary disabled:text-muted-foreground/70"
              >
                <ArrowUp className="size-5" strokeWidth={2.5} aria-hidden />
              </button>
            </div>
          </div>
          <p className="mt-1.5 text-center text-[11px] text-muted-foreground">Answers can be wrong. Check the official source for anything important.</p>
        </div>
      </form>
    </div>
  );
}

function Avatar({ className }: { className?: string }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-ink ring-2 ring-white", className)} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/fabra-mark.svg" alt="" className="size-[62%]" />
    </span>
  );
}

function SourceChips({ sources }: { sources: Source[] }) {
  const [all, setAll] = useState(false);
  const list = sources.slice(0, 6);
  const shown = all ? list : list.slice(0, 3);
  return (
    <div className="mt-3 border-t border-border/70 pt-2.5">
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Sources</p>
      <ul className="flex flex-wrap gap-1.5" aria-label="Sources">
        {shown.map((s) => {
          const Icon = s.kind === "kb" ? BookOpen : s.kind === "web" ? Globe : ExternalLink;
          const external = s.kind === "web";
          return (
            <li key={s.url} className="max-w-full">
              <a
                href={s.url}
                target={external ? "_blank" : undefined}
                rel={external ? "noopener noreferrer nofollow" : undefined}
                className="flex min-h-8 max-w-full items-center gap-1.5 rounded-full border bg-paper px-2.5 py-1 text-xs font-medium hover:border-ink/40"
              >
                <Icon className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{s.title}</span>
                {s.kind === "kb" ? (
                  <span className="shrink-0 whitespace-nowrap font-normal text-muted-foreground">· {s.lastReviewed ? `reviewed ${s.lastReviewed}` : "not yet reviewed"}</span>
                ) : null}
              </a>
            </li>
          );
        })}
        {list.length > shown.length ? (
          <li>
            <button type="button" onClick={() => setAll(true)} className="min-h-8 rounded-full px-2.5 text-xs font-semibold text-muted-foreground hover:text-ink">
              +{list.length - shown.length} more
            </button>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

const actionBtn = "flex size-8 items-center justify-center rounded-full transition-colors hover:bg-secondary hover:text-ink";

function MessageActions({ text, rating, onRate }: { text: string; rating: 1 | -1 | null; onRate: (r: 1 | -1, comment?: string) => void }) {
  const [asking, setAsking] = useState(false);
  const [comment, setComment] = useState("");
  const [copied, setCopied] = useState(false);
  return (
    <div className="-mb-1 mt-2 text-xs text-muted-foreground">
      <div className="-ml-1.5 flex items-center gap-0.5">
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy answer"}
          className={actionBtn}
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? <Check className="size-4 text-kente-green" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        </button>
        <button type="button" aria-label="Helpful" aria-pressed={rating === 1} onClick={() => onRate(1)} className={cn(actionBtn, rating === 1 && "text-kente-green")}>
          <ThumbsUp className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Not helpful"
          aria-pressed={rating === -1}
          onClick={() => {
            onRate(-1);
            setAsking(true);
          }}
          className={cn(actionBtn, rating === -1 && "text-destructive")}
        >
          <ThumbsDown className="size-4" aria-hidden />
        </button>
        {rating ? <span className="ml-1">Thanks for the feedback.</span> : null}
      </div>
      {asking ? (
        <form
          className="mt-1.5 flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            onRate(-1, comment);
            setAsking(false);
          }}
        >
          <label className="sr-only" htmlFor="fb-comment">
            What was wrong?
          </label>
          <input id="fb-comment" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What was wrong? (optional)" className="min-h-9 flex-1 rounded-full border bg-paper px-3 text-sm text-ink" maxLength={1000} />
          <button type="submit" className="rounded-full bg-ink px-3.5 font-semibold text-white">
            Send
          </button>
        </form>
      ) : null}
    </div>
  );
}

function PhoneUnlock({ conversationId, onDone }: { conversationId: string; onDone: () => void }) {
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      className="space-y-2 rounded-2xl border bg-white p-4 text-sm shadow-soft"
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await fetch("/api/chat/phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId, phone }) });
        if (res.ok) onDone();
        else setErr(((await res.json()) as { error?: string }).error ?? "Try again.");
      }}
    >
      <label htmlFor="unlock-phone" className="block font-semibold">
        Add your WhatsApp number to keep chatting
      </label>
      <div className="flex gap-2">
        <input id="unlock-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="024 123 4567" className="min-h-11 flex-1 rounded-xl border px-3" />
        <Button type="submit">Continue</Button>
      </div>
      {err ? <p className="text-destructive">{err}</p> : null}
      <p className="text-xs text-muted-foreground">We use it only to reply about your questions. See our privacy policy.</p>
    </form>
  );
}
