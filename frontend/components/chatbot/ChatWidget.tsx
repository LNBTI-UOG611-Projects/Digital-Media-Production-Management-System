"use client";

// The Lova assistant: a floating chat button (bottom-right) and its panel. Role-neutral; mount it once per layout.
//   import ChatWidget from "@/components/chatbot/ChatWidget";   ...   <ChatWidget />
// Talks to /api/chat/ through lib/chatbot.ts. It is hidden on the sign-in and sign-up pages.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle, RotateCcw, Send, ThumbsDown, ThumbsUp, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  CHAT_MAX_LENGTH, chatError, forgetChat, loadChat, openChat, rateMessage, sendMessage, startChat,
  type Chat, type ChatMsg, type Feedback, type Who,
} from "@/lib/chatbot";
import { useSession } from "@/lib/session";

const HIDDEN_ON = ["/login", "/register", "/freelancer/register", "/verify-email"];
const TALK_TO_PERSON = "Talk to a person";
const POLL_MS = 15000; // while a person has the chat, check for their replies

const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true });
const timeOf = (iso: string) => timeFmt.format(new Date(iso)).replace(/\s/g, " ").toLowerCase();

export default function ChatWidget() {
  const pathname = usePathname();
  const session = useSession();
  const who: Who | undefined = session === undefined ? undefined : session ? `${session.role}:${session.name}` : "guest";

  const [open, setOpen] = useState(false);
  const [chat, setChat] = useState<Chat | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [chatWho, setChatWho] = useState<Who | undefined>(undefined);

  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const tempId = useRef(-1);
  const panelId = useId();
  const titleId = useId();

  // Someone signed in or out: the conversation on screen belongs to the previous person, so drop it and close.
  if (chat && who !== undefined && chatWho !== undefined && who !== chatWho) {
    setChat(null);
    setChatWho(undefined);
    setOpen(false);
  }

  const load = useCallback(async (fresh = false) => {
    if (who === undefined) return;
    setLoading(true);
    setError(null);
    try {
      if (fresh) forgetChat();
      setChat(fresh ? await startChat(who) : await openChat(who));
      setChatWho(who);
    } catch (e) {
      setError(chatError(e));
    } finally {
      setLoading(false);
    }
  }, [who]);

  // Opening the panel resumes the stored session or starts one: nothing is created for visitors who never open it.
  function toggle() {
    if (!open && !chat && !loading) void load();
    setOpen(!open);
  }

  // Focus: into the input when the panel opens (the panel itself while the chat loads), back to the button on close.
  const wasOpen = useRef(false);
  const ready = !!chat;
  useEffect(() => {
    if (open) (inputRef.current && !inputRef.current.disabled ? inputRef.current : panelRef.current)?.focus();
    else if (wasOpen.current) launcherRef.current?.focus();
    wasOpen.current = open;
  }, [open, ready]);

  // Keep the newest message in view.
  const count = chat?.messages.length ?? 0;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [count, sending, open]);

  // While the team has the chat, look for their replies now and then.
  const handedOver = chat?.status === "handed_over";
  useEffect(() => {
    if (!open || !handedOver || !chat) return;
    const timer = window.setInterval(async () => {
      try {
        const latest = await loadChat(chat.id, chat.token);
        setChat((c) => (c && c.id === latest.id && latest.messages.length > c.messages.filter((m) => m.id > 0).length ? latest : c));
      } catch {
        // try again on the next tick
      }
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [open, handedOver, chat]);

  async function send(raw: string) {
    const message = raw.trim().slice(0, CHAT_MAX_LENGTH);
    if (!message || !chat || sending || chat.status === "closed") return;
    const mine: ChatMsg = { id: tempId.current--, sender: "user", text: message, quickReplies: [], links: [],
                            handoverSuggested: false, feedback: "none", at: new Date().toISOString() };
    setChat({ ...chat, messages: [...chat.messages, mine] });
    setText("");
    setSending(true);
    setError(null);
    try {
      const res = await sendMessage(chat, message);
      setChat((c) => c && { ...c, status: res.status, messages: res.reply ? [...c.messages, res.reply] : c.messages });
    } catch (e) {
      setError(chatError(e));
      setText(message); // let them try again without retyping
      setChat((c) => c && { ...c, messages: c.messages.filter((m) => m.id !== mine.id) });
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }

  async function rate(m: ChatMsg, value: Feedback) {
    if (!chat) return;
    const next = m.feedback === value ? "none" : value;
    setChat((c) => c && { ...c, messages: c.messages.map((x) => (x.id === m.id ? { ...x, feedback: next } : x)) });
    try {
      await rateMessage(chat, m.id, next);
    } catch {
      setChat((c) => c && { ...c, messages: c.messages.map((x) => (x.id === m.id ? { ...x, feedback: m.feedback } : x)) });
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(text);
  }

  function onInputKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(text);
    }
  }

  function onPanelKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
    }
  }

  if (HIDDEN_ON.some((p) => pathname === p || pathname?.startsWith(`${p}/`))) return null;

  const messages = chat?.messages ?? [];
  const last = messages[messages.length - 1];
  const chips = !sending && last?.sender === "bot" ? last.quickReplies : [];
  const closed = chat?.status === "closed";
  const canType = !!chat && !closed && !loading;

  return (
    <div className="no-print">
      {open && (
        <div
          id={panelId}
          ref={panelRef}
          tabIndex={-1}
          role="dialog"
          aria-labelledby={titleId}
          onKeyDown={onPanelKey}
          className="fixed inset-0 z-50 flex flex-col outline-none overflow-hidden bg-ivory text-charcoal shadow-2xl sm:inset-auto sm:bottom-24 sm:right-5 sm:h-[min(640px,calc(100dvh-8rem))] sm:w-[380px] sm:rounded-2xl sm:border sm:border-line"
        >
          {/* Header */}
          <div className="flex items-center gap-3 bg-gradient-to-r from-burgundy to-wine px-4 py-3 text-white">
            <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-peach text-burgundy">
              <MessageCircle size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="font-display text-lg leading-tight">Lova assistant</h2>
              <p className="truncate text-xs text-peach">
                {handedOver ? "A team member will reply here" : closed ? "This chat has ended" : "Answers in seconds · the studio confirms bookings"}
              </p>
            </div>
            <button type="button" onClick={() => void load(true)} disabled={loading || sending}
              className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-peach disabled:opacity-50"
              aria-label="Start a new chat" title="Start a new chat">
              <RotateCcw size={18} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => setOpen(false)}
              className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-peach"
              aria-label="Close chat" title="Close (Esc)">
              <X size={20} aria-hidden="true" />
            </button>
          </div>

          {/* Messages */}
          <div ref={listRef} role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation"
            className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4">
            {loading && !chat && <p className="text-center text-sm text-muted">Starting the chat…</p>}
            {!loading && !chat && error && (
              <div className="rounded-xl border border-line bg-white p-4 text-center text-sm">
                <p className="text-charcoal">{error}</p>
                <button type="button" onClick={() => { setError(null); void load(); }}
                  className="mt-3 rounded-lg bg-burgundy px-4 py-2 font-semibold text-white hover:bg-wine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-burgundy">
                  Try again
                </button>
              </div>
            )}
            {messages.map((m) => (
              <MessageBubble key={m.id} m={m} onRate={rate} onLink={() => setOpen(false)} />
            ))}
            {sending && (
              <div className="flex items-center gap-1.5 self-start rounded-2xl rounded-bl-sm bg-white px-4 py-3 shadow-sm ring-1 ring-line" role="status">
                <span className="sr-only">The assistant is typing</span>
                {[0, 150, 300].map((delay) => (
                  <span key={delay} aria-hidden="true" style={{ animationDelay: `${delay}ms` }}
                    className="h-2 w-2 rounded-full bg-muted motion-safe:animate-bounce" />
                ))}
              </div>
            )}
          </div>

          {/* Quick replies */}
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-2 border-t border-line bg-ivory px-4 py-2.5" aria-label="Suggested replies" role="group">
              {chips.map((c) => (
                <button key={c} type="button" onClick={() => void send(c)}
                  className="rounded-full border border-burgundy/30 bg-white px-3 py-1.5 text-sm font-medium text-burgundy hover:border-burgundy hover:bg-peach/30 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-burgundy">
                  {c}
                </button>
              ))}
            </div>
          )}

          {/* Input */}
          <form onSubmit={onSubmit} className="border-t border-line bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
            {chat && error && <p role="alert" className="mb-2 rounded-md bg-burgundy/5 px-3 py-2 text-sm text-burgundy">{error}</p>}
            {closed ? (
              <button type="button" onClick={() => void load(true)}
                className="w-full rounded-lg bg-burgundy px-4 py-2.5 font-semibold text-white hover:bg-wine">Start a new chat</button>
            ) : (
              <>
                <div className="flex items-end gap-2">
                  <label htmlFor={`${panelId}-input`} className="sr-only">Type your message</label>
                  <textarea
                    id={`${panelId}-input`}
                    ref={inputRef}
                    rows={1}
                    value={text}
                    maxLength={CHAT_MAX_LENGTH}
                    disabled={!canType}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={onInputKey}
                    placeholder={handedOver ? "Message the team…" : "Ask about packages, dates, your project…"}
                    className="max-h-32 min-h-[2.75rem] flex-1 resize-none rounded-xl border border-line bg-ivory px-3 py-2.5 text-sm text-charcoal placeholder:text-muted focus:border-burgundy focus:outline-none focus:ring-2 focus:ring-burgundy/20 disabled:opacity-60"
                  />
                  <button type="submit" disabled={!canType || sending || !text.trim()} aria-label="Send message"
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-burgundy text-white hover:bg-wine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-burgundy disabled:opacity-50">
                    <Send size={18} aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-xs text-muted">
                  <button type="button" onClick={() => void send(TALK_TO_PERSON)} disabled={!canType || sending || handedOver}
                    className="inline-flex items-center gap-1 rounded font-semibold text-burgundy hover:underline focus-visible:outline-2 focus-visible:outline-burgundy disabled:text-muted disabled:no-underline">
                    <UserRound size={14} aria-hidden="true" /> {handedOver ? "The team has this chat" : TALK_TO_PERSON}
                  </button>
                  {text.length > CHAT_MAX_LENGTH - 100 && <span aria-live="polite">{CHAT_MAX_LENGTH - text.length} characters left</span>}
                </div>
              </>
            )}
          </form>
        </div>
      )}

      <button
        ref={launcherRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={open ? "Close chat" : "Chat with the Lova assistant"}
        className={`fixed bottom-5 right-5 z-40 grid h-14 w-14 place-items-center rounded-full border-2 border-peach bg-burgundy text-white shadow-lg hover:bg-wine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-burgundy ${open ? "max-sm:hidden" : ""}`}
      >
        {open ? <X size={24} aria-hidden="true" /> : <MessageCircle size={24} aria-hidden="true" />}
      </button>
    </div>
  );
}

function MessageBubble({ m, onRate, onLink }: { m: ChatMsg; onRate: (m: ChatMsg, v: Feedback) => void; onLink: () => void }) {
  const mine = m.sender === "user";
  const who = mine ? "You" : m.sender === "manager" ? "Lova team" : "Assistant";
  return (
    <div className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
      <div
        className={`max-w-[85%] whitespace-pre-line break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
          mine ? "rounded-br-sm bg-burgundy text-white" : "rounded-bl-sm bg-white text-charcoal shadow-sm ring-1 ring-line"
        } ${m.sender === "manager" ? "ring-peach" : ""}`}
      >
        <span className="sr-only">{who}: </span>
        {m.text}
        {m.links.length > 0 && (
          <span className="mt-2.5 flex flex-wrap gap-2">
            {m.links.map((l) => (
              <Link key={l.href + l.label} href={l.href} onClick={onLink}
                className="inline-block rounded-lg bg-peach px-3 py-1.5 text-xs font-semibold text-burgundy hover:bg-peach/80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-burgundy">
                {l.label}
              </Link>
            ))}
          </span>
        )}
      </div>
      <div className="mt-1 flex items-center gap-2 px-1 text-[11px] text-muted">
        <span aria-hidden="true">{m.sender === "manager" ? "Lova team · " : ""}</span>
        <time dateTime={m.at}>{timeOf(m.at)}</time>
        {m.sender === "bot" && m.id > 0 && (
          <span className="flex items-center gap-0.5" role="group" aria-label="Was this helpful?">
            {(["up", "down"] as const).map((v) => {
              const Icon = v === "up" ? ThumbsUp : ThumbsDown;
              const on = m.feedback === v;
              return (
                <button key={v} type="button" onClick={() => onRate(m, v)} aria-pressed={on}
                  aria-label={v === "up" ? "Helpful" : "Not helpful"} title={v === "up" ? "Helpful" : "Not helpful"}
                  className={`rounded p-1 hover:text-burgundy focus-visible:outline-2 focus-visible:outline-burgundy ${on ? "text-burgundy" : ""}`}>
                  <Icon size={13} aria-hidden="true" fill={on ? "currentColor" : "none"} />
                </button>
              );
            })}
          </span>
        )}
      </div>
    </div>
  );
}
