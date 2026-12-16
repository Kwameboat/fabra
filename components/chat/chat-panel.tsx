"use client";

import { BookOpen, Camera, ExternalLink, Globe, Loader2, Send, ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

export interface ChatPanelProps {
  assistantName: string;
  suggestions?: string[];
  className?: string;
  /** Text to send right away (e.g. a suggested question tapped on /ask). */
  autoSend?: string | null;
  channel?: "app" | "web";
}

export function ChatPanel({ assistantName, suggestions = [], className, autoSend, channel = "app" }: ChatPanelProps) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needPhone, setNeedPhone] = useState(false);
  const [photo, setPhoto] = useState<{ path: string; name: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sentAuto = useRef<string | null>(null);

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

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  async function send(raw: string) {
    const body = raw.trim();
    if ((!body && !photo) || busy) return;
    setError(null);
    setBusy(true);
    setText("");
    const pending: Msg = { id: `local-${Date.now()}`, role: "user", content: body || "Find products like this photo.", sources: [], hasPhoto: !!photo };
    setMessages((m) => [...m, pending]);
    const imagePath = photo?.path ?? null;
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
        setError(data.error ?? "Something went wrong. Please try again.");
        return;
      }
      setConversationId(data.conversationId!);
      window.localStorage.setItem(STORAGE_KEY, data.conversationId!);
      setMessages((m) => [...m, { id: data.messageId!, role: "assistant", content: data.content!, sources: data.sources ?? [], rating: null }]);
    } catch {
      setError("You seem to be offline. Check your connection and try again.");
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
    setBusy(true);
    try {
      const res = await fetch("/api/chat/upload", { method: "POST", body: form });
      const data = (await res.json()) as { imagePath?: string; error?: string };
      if (!res.ok || !data.imagePath) setError(data.error ?? "Couldn't upload that photo.");
      else setPhoto({ path: data.imagePath, name: file.name });
    } catch {
      setError("Couldn't upload that photo.");
    } finally {
      setBusy(false);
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
  }

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite" aria-label="Chat messages">
        {messages.length === 0 ? (
          <div className="space-y-3 text-sm">
            <p>
              Hi! I&apos;m {assistantName}. Paste a product link, send a photo, or ask about shipping, customs, duty, paying suppliers or selling in Ghana.
            </p>
            {suggestions.length ? (
              <ul className="flex flex-wrap gap-2" aria-label="Suggested questions">
                {suggestions.map((s) => (
                  <li key={s}>
                    <button type="button" onClick={() => void send(s)} className="rounded-full border bg-white px-3 py-2 text-left text-sm hover:border-ink">
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {messages.map((m) => (
          <div key={m.id} data-role={m.role} className={cn("max-w-[90%] rounded-lg px-3 py-2 text-sm", m.role === "user" ? "ml-auto bg-ink text-white" : "bg-white shadow-sm")}>
            {m.hasPhoto ? <p className="mb-1 text-xs opacity-80">📷 Photo attached</p> : null}
            {m.role === "assistant" ? <RichText text={m.content} /> : <p className="whitespace-pre-wrap">{m.content}</p>}
            {m.role === "assistant" && m.sources.length ? <SourceChips sources={m.sources} /> : null}
            {m.role === "assistant" && !m.id.startsWith("local-") ? <Feedback rating={m.rating ?? null} onRate={(r, c) => void rate(m.id, r, c)} /> : null}
          </div>
        ))}
        {busy ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> {assistantName} is thinking…
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
        {needPhone && conversationId ? <PhoneUnlock conversationId={conversationId} onDone={() => { setNeedPhone(false); setError(null); }} /> : null}
      </div>

      <form
        className="border-t bg-white p-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        {photo ? (
          <p className="mb-2 flex items-center justify-between rounded bg-secondary px-2 py-1 text-xs">
            📷 {photo.name}
            <button type="button" className="underline" onClick={() => setPhoto(null)}>
              Remove
            </button>
          </p>
        ) : null}
        <div className="flex items-end gap-2">
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" id="chat-photo" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
          <label htmlFor="chat-photo" className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-input bg-white" title="Send a photo">
            <Camera className="size-5" aria-hidden />
            <span className="sr-only">Send a photo</span>
          </label>
          <label htmlFor="chat-input" className="sr-only">
            Message {assistantName}
          </label>
          <textarea
            id="chat-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(text);
              }
            }}
            rows={1}
            maxLength={4000}
            placeholder="Ask anything or paste a link"
            className="max-h-32 min-h-11 flex-1 resize-none rounded-md border border-input bg-white px-3 py-2.5 text-base"
          />
          <Button type="submit" size="icon" disabled={busy || (!text.trim() && !photo)} aria-label="Send message">
            <Send aria-hidden />
          </Button>
        </div>
        {messages.length ? (
          <button type="button" onClick={newChat} className="mt-1 text-xs text-muted-foreground underline">
            New chat
          </button>
        ) : null}
      </form>
    </div>
  );
}

function SourceChips({ sources }: { sources: Source[] }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Sources">
      {sources.slice(0, 6).map((s) => {
        const Icon = s.kind === "kb" ? BookOpen : s.kind === "web" ? Globe : ExternalLink;
        const external = s.kind === "web";
        return (
          <li key={s.url}>
            <a
              href={s.url}
              target={external ? "_blank" : undefined}
              rel={external ? "noopener noreferrer nofollow" : undefined}
              className="inline-flex min-h-8 items-center gap-1 rounded-full border bg-cream px-2.5 py-1 text-xs hover:border-ink"
            >
              <Icon className="size-3.5" aria-hidden />
              <span className="max-w-48 truncate">{s.title}</span>
              {s.kind === "kb" ? <span className="text-muted-foreground">· {s.lastReviewed ? `reviewed ${s.lastReviewed}` : "not yet reviewed"}</span> : null}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function Feedback({ rating, onRate }: { rating: 1 | -1 | null; onRate: (r: 1 | -1, comment?: string) => void }) {
  const [asking, setAsking] = useState(false);
  const [comment, setComment] = useState("");
  return (
    <div className="mt-2 text-xs text-muted-foreground">
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Helpful" aria-pressed={rating === 1} onClick={() => onRate(1)} className={cn("rounded p-1.5", rating === 1 && "text-kente-green")}>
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
          className={cn("rounded p-1.5", rating === -1 && "text-destructive")}
        >
          <ThumbsDown className="size-4" aria-hidden />
        </button>
        {rating ? <span>Thanks for the feedback.</span> : null}
      </div>
      {asking ? (
        <form
          className="mt-1 flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            onRate(-1, comment);
            setAsking(false);
          }}
        >
          <label className="sr-only" htmlFor="fb-comment">
            What was wrong?
          </label>
          <input id="fb-comment" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What was wrong? (optional)" className="min-h-9 flex-1 rounded border px-2 text-sm" maxLength={1000} />
          <button type="submit" className="rounded border px-2">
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
      className="space-y-2 rounded-lg border bg-white p-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await fetch("/api/chat/phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId, phone }) });
        if (res.ok) onDone();
        else setErr(((await res.json()) as { error?: string }).error ?? "Try again.");
      }}
    >
      <label htmlFor="unlock-phone" className="block font-medium">
        Your WhatsApp number
      </label>
      <div className="flex gap-2">
        <input id="unlock-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="024 123 4567" className="min-h-11 flex-1 rounded-md border px-3" />
        <Button type="submit">Continue</Button>
      </div>
      {err ? <p className="text-destructive">{err}</p> : null}
      <p className="text-xs text-muted-foreground">We use it only to reply about your questions. See our privacy policy.</p>
    </form>
  );
}
