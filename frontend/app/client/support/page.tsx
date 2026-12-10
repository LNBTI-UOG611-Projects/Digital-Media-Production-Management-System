"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Card, PageHeader, inputClass } from "@/components/portal/ui";
import { ErrorText } from "@/components/portal/useApi";
import { getChat, handOverChat, sendChat, type ChatMessage } from "@/lib/client";

const SUGGESTIONS = ["How much does a TV advert cost?", "How many revisions do I get?", "How do I pay my invoice?", "Can I choose the voice artist?"];
const WELCOME: ChatMessage = { id: 0, sender: "bot", text: "Hi! I'm the Lova assistant. Ask me about packages, revisions, payments or your project.", created_at: "" };
const POLL_MS = 10_000;
const STORE_KEY = "lova_chat_session";

export default function SupportPage() {
  const [session, setSession] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [handedOver, setHandedOver] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  // Pick up the conversation from earlier in this browser tab.
  useEffect(() => {
    const saved = Number(window.sessionStorage.getItem(STORE_KEY));
    if (!saved) return;
    getChat(saved)
      .then((s) => {
        setSession(s.session);
        setHandedOver(s.handed_off);
        setMessages([WELCOME, ...s.messages]);
      })
      .catch(() => window.sessionStorage.removeItem(STORE_KEY));
  }, []);

  // After handover, check for replies from the team.
  useEffect(() => {
    if (!handedOver || !session) return;
    const timer = window.setInterval(() => {
      getChat(session)
        .then((s) => setMessages([WELCOME, ...s.messages]))
        .catch(() => {});
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [handedOver, session]);

  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), [messages, sending]);

  async function send(body: string) {
    const message = body.trim();
    if (!message || sending) return;
    setSending(true);
    setError("");
    setText("");
    try {
      const res = await sendChat(message, session ?? undefined);
      setSession(res.session);
      setHandedOver(res.handed_off);
      window.sessionStorage.setItem(STORE_KEY, String(res.session));
      setMessages((m) => [...m, ...res.messages]);
    } catch (err) {
      setText(message);
      setError(err instanceof Error ? err.message : "Your message was not sent.");
    } finally {
      setSending(false);
    }
  }

  async function handOver() {
    if (!session) return;
    setError("");
    try {
      const s = await handOverChat(session);
      setHandedOver(true);
      setMessages([WELCOME, ...s.messages]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach the team.");
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(text);
  }

  return (
    <>
      <PageHeader title="Help & chat" subtitle="Get quick answers from our assistant, or talk to a member of the team." />
      <Card className="flex h-[34rem] flex-col p-0">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <p className="font-semibold text-charcoal">
            {handedOver ? "Chatting with the Lova team" : "Lova assistant"}
            <span className="ml-2 inline-block h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
          </p>
          {!handedOver && (
            <Button variant="secondary" onClick={handOver} disabled={!session} title={session ? undefined : "Ask a question first"}>
              Talk to a person
            </Button>
          )}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4" aria-live="polite">
          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.sender === "client" ? "justify-end" : "justify-start"}`}>
              <p
                className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${
                  m.sender === "client" ? "rounded-br-sm bg-burgundy text-white" : m.sender === "bot" ? "rounded-bl-sm bg-ivory text-charcoal" : "rounded-bl-sm bg-peach/50 text-charcoal"
                }`}
              >
                {m.sender !== "client" && m.sender !== "bot" && <span className="mb-0.5 block text-xs font-semibold text-wine">Lova team</span>}
                {m.text}
              </p>
            </div>
          ))}
          {sending && <p className="text-xs text-muted">{handedOver ? "Sending…" : "Assistant is typing…"}</p>}
          <div ref={endRef} />
        </div>

        {!handedOver && messages.length < 3 && (
          <div className="flex flex-wrap gap-2 px-5 pb-3">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => send(s)} className="rounded-full border border-line px-3 py-1 text-xs text-burgundy hover:border-burgundy">
                {s}
              </button>
            ))}
          </div>
        )}
        {error && <div className="px-5 pb-2"><ErrorText>{error}</ErrorText></div>}

        <form onSubmit={onSubmit} className="flex gap-2 border-t border-line p-3">
          <label htmlFor="chat" className="sr-only">Message</label>
          <input id="chat" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question…" maxLength={1000} className={inputClass} autoComplete="off" />
          <Button type="submit" disabled={!text.trim() || sending}>Send</Button>
        </form>
      </Card>
    </>
  );
}
