"use client";

import { MessageCircle, X } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useState } from "react";

// The chat code loads only when someone opens it (keeps first-load JS small).
const ChatPanel = dynamic(() => import("./chat-panel").then((m) => m.ChatPanel), { ssr: false, loading: () => <p className="p-4 text-sm">Loading…</p> });

export function ChatLauncher({ assistantName }: { assistantName: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  if (pathname.startsWith("/ask") || pathname.startsWith("/checkout") || pathname.startsWith("/login")) return null;
  return (
    <>
      {open ? (
        <div role="dialog" aria-modal="true" aria-label={assistantName} className="fixed inset-0 z-50 flex flex-col bg-paper sm:inset-auto sm:bottom-24 sm:right-4 sm:h-[38rem] sm:max-h-[calc(100dvh-8rem)] sm:w-[26rem] sm:rounded-[1.6rem] sm:border sm:shadow-lift">
          <ChatPanel
            assistantName={assistantName}
            className="flex-1 overflow-hidden sm:rounded-[1.6rem]"
            actions={
              <button type="button" onClick={() => setOpen(false)} aria-label="Close chat" className="flex size-10 items-center justify-center rounded-full hover:bg-secondary">
                <X className="size-5" aria-hidden />
              </button>
            }
          />
        </div>
      ) : null}
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-28 right-4 z-40 flex size-14 items-center justify-center rounded-full bg-primary text-ink shadow-[0_12px_28px_-8px_rgb(233_168_0/0.85)] ring-4 ring-white transition-transform hover:scale-105"
          aria-label={`Chat with ${assistantName}`}
        >
          <MessageCircle className="size-6" aria-hidden />
        </button>
      ) : null}
    </>
  );
}
