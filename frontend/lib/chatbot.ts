// Chatbot API client (backend: apps/chatbot, /api/chat/...). Role-neutral: guests and signed-in users.
//
//   const chat = await openChat(who);              // resumes the stored session, or starts a new one
//   const res = await sendMessage(chat, "hi");     // { status, reply } (reply is null while a person has the chat)
//   await rateMessage(chat, reply.id, "up");
//
// Signed-in users are recognised by their JWT (lib/apiClient sends it). Guests prove the session is theirs with the
// guest token the server gave when it was created; it is kept in localStorage with the session id.
import { ApiError, apiGet, apiPost, type ExtraHeaders } from "@/lib/apiClient";

export type ChatLink = { label: string; href: string };
export type ChatStatus = "open" | "handed_over" | "closed";
export type Feedback = "up" | "down" | "none";
export type ChatMsg = {
  id: number; // negative while a sent message has no server id yet
  sender: "user" | "bot" | "manager";
  text: string;
  quickReplies: string[];
  links: ChatLink[];
  handoverSuggested: boolean;
  feedback: Feedback;
  at: string; // ISO time
};
export type Chat = { id: number; token: string | null; status: ChatStatus; messages: ChatMsg[] };

type ReplyBody = { text: string; quick_replies: string[]; links: ChatLink[]; intent: string; handover_suggested: boolean; message_id: number };
type MessageBody = { id: number; sender: ChatMsg["sender"]; text: string; feedback: Feedback; quick_replies: string[]; links: ChatLink[]; handover_suggested: boolean; created_at: string };
type SessionBody = { id: number; status: ChatStatus; messages: MessageBody[] };
type CreatedBody = { id: number; status: ChatStatus; guest_token?: string; welcome: ReplyBody };

const KEY = "lova_chat";
const MAX_LENGTH = 1000;
export const CHAT_MAX_LENGTH = MAX_LENGTH;

/** Who is chatting, so a stored session is not reused by somebody else on the same browser. */
export type Who = string; // "guest" or "role:name"

type Stored = { id: number; token: string | null; who: Who };

function readStored(): Stored | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null; // storage blocked (private mode) or bad JSON: start afresh
  }
}

function writeStored(value: Stored | null) {
  try {
    if (value) window.localStorage.setItem(KEY, JSON.stringify(value));
    else window.localStorage.removeItem(KEY);
  } catch {
    // storage unavailable: the chat still works, it just will not survive a reload
  }
}

const tokenHeader = (token: string | null): ExtraHeaders | undefined => (token ? { "X-Chat-Token": token } : undefined);

function fromReply(r: ReplyBody): ChatMsg {
  return { id: r.message_id, sender: "bot", text: r.text, quickReplies: r.quick_replies, links: r.links,
           handoverSuggested: r.handover_suggested, feedback: "none", at: new Date().toISOString() };
}

function fromMessage(m: MessageBody): ChatMsg {
  return { id: m.id, sender: m.sender, text: m.text, quickReplies: m.quick_replies ?? [], links: m.links ?? [],
           handoverSuggested: m.handover_suggested, feedback: m.feedback, at: m.created_at };
}

/** A message the user can read, for any failure. */
export function chatError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return "You're sending messages quickly. Please wait a moment and try again.";
    if (e.status === 0) return "Can't reach the assistant right now. Check your connection and try again.";
    if (e.status === 400) return e.message;
  }
  return "Something went wrong. Please try again.";
}

export async function startChat(who: Who): Promise<Chat> {
  const body = await apiPost<CreatedBody>("/chat/sessions/", {});
  const token = body.guest_token ?? null;
  writeStored({ id: body.id, token, who });
  return { id: body.id, token, status: body.status, messages: [fromReply(body.welcome)] };
}

export async function loadChat(id: number, token: string | null): Promise<Chat> {
  const body = await apiGet<SessionBody>(`/chat/sessions/${id}/`, tokenHeader(token));
  return { id: body.id, token, status: body.status, messages: body.messages.map(fromMessage) };
}

/** Resume the stored session if it is still this person's and still open; otherwise start a new one.
 *  A guest who has since logged in keeps their chat: the server moves it to their account. */
export async function openChat(who: Who): Promise<Chat> {
  const stored = readStored();
  const usable = stored && (stored.who === who || (stored.who === "guest" && stored.token));
  if (stored && usable) {
    try {
      const chat = await loadChat(stored.id, stored.token);
      if (chat.status !== "closed") {
        if (stored.who !== who) writeStored({ id: chat.id, token: null, who });
        return chat;
      }
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 404) throw e;
    }
  }
  return startChat(who);
}

export function forgetChat() {
  writeStored(null);
}

export async function sendMessage(chat: Chat, text: string): Promise<{ status: ChatStatus; reply: ChatMsg | null }> {
  const body = await apiPost<{ session: { id: number; status: ChatStatus }; reply: ReplyBody | null }>(
    `/chat/sessions/${chat.id}/messages/`, { text: text.slice(0, MAX_LENGTH) }, tokenHeader(chat.token));
  return { status: body.session.status, reply: body.reply ? fromReply(body.reply) : null };
}

export async function rateMessage(chat: Chat, messageId: number, feedback: Feedback): Promise<Feedback> {
  const body = await apiPost<{ feedback: Feedback }>(`/chat/messages/${messageId}/feedback/`, { feedback }, tokenHeader(chat.token));
  return body.feedback;
}
