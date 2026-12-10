"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, Card, DemoBanner, PageHeader, inputClass } from "@/components/portal/ui";
import { chatbotFaq } from "@/lib/mock/client";

type Msg = { id: number; from: "bot" | "me" | "staff"; text: string };

const SUGGESTIONS = ["How much does a TV advert cost?", "How many revisions do I get?", "How do I pay my invoice?", "Can I choose the voice artist?"];

function answer(question: string): string | null {
  const q = question.toLowerCase();
  return chatbotFaq.find((f) => f.keywords.some((k) => q.includes(k)))?.answer ?? null;
}

export default function SupportPage() {
  const [messages, setMessages] = useState<Msg[]>([
    { id: 0, from: "bot", text: "Hi! I'm the Lova assistant. Ask me about packages, revisions, payments or your project." },
  ]);
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [handedOver, setHandedOver] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), [messages, typing]);

  const push = (from: Msg["from"], body: string) => setMessages((m) => [...m, { id: m.length, from, text: body }]);

  function send(body: string) {
    if (!body.trim() || typing) return;
    push("me", body.trim());
    setText("");
    setTyping(true);
    setTimeout(() => {
      setTyping(false);
      if (handedOver) {
        push("staff", "Thanks, I have noted that. I will get back to you shortly.");
        return;
      }
      push("bot", answer(body) ?? "Sorry, I don't know the answer to that yet. You can ask a member of our team: press “Talk to a person”.");
    }, 700);
  }

  function handOver() {
    setHandedOver(true);
    push("bot", "I've passed this conversation to our team. A coordinator will reply here during office hours (Mon–Fri, 9am–6pm).");
    setTimeout(() => push("staff", "Hello, this is Dilani from Lova Studio. How can I help you today?"), 1500);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(text);
  }

  return (
    <>
      <PageHeader title="Help & chat" subtitle="Get quick answers from our assistant, or talk to a member of the team." />
      <DemoBanner />
      <Card className="flex h-[34rem] flex-col p-0">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <p className="font-semibold text-charcoal">
            {handedOver ? "Chatting with Lova team" : "Lova assistant"}
            <span className="ml-2 inline-block h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
          </p>
          {!handedOver && (
            <Button variant="secondary" onClick={handOver}>
              Talk to a person
            </Button>
          )}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4" aria-live="polite">
          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.from === "me" ? "justify-end" : "justify-start"}`}>
              <p
                className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${
                  m.from === "me" ? "rounded-br-sm bg-burgundy text-white" : m.from === "staff" ? "rounded-bl-sm bg-peach/50 text-charcoal" : "rounded-bl-sm bg-ivory text-charcoal"
                }`}
              >
                {m.from === "staff" && <span className="mb-0.5 block text-xs font-semibold text-wine">Lova team</span>}
                {m.text}
              </p>
            </div>
          ))}
          {typing && <p className="text-xs text-muted">{handedOver ? "Dilani is typing…" : "Assistant is typing…"}</p>}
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

        <form onSubmit={onSubmit} className="flex gap-2 border-t border-line p-3">
          <label htmlFor="chat" className="sr-only">Message</label>
          <input id="chat" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question…" className={inputClass} autoComplete="off" />
          <Button type="submit" disabled={!text.trim() || typing}>Send</Button>
        </form>
      </Card>
    </>
  );
}
