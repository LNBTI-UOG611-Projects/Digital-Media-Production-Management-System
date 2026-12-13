// Auth helpers: sign in, client and freelancer sign-up, and the saved session.

export type Role = "owner" | "manager" | "employee" | "freelancer" | "client";

export type Session = { access: string; refresh: string; role: Role; name: string };

// Where each role lands after signing in (these pages are built by each member).
export const ROLE_HOME: Record<Role, string> = {
  owner: "/owner",
  manager: "/manager",
  employee: "/employee",
  freelancer: "/freelancer",
  client: "/client",
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";

export async function login(username: string, password: string): Promise<Session> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/auth/token/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username.trim(), password }),
    });
  } catch {
    throw new Error("Cannot reach the server. Please try again later.");
  }
  if (res.status === 400 || res.status === 401) throw new Error("Incorrect username or password.");
  if (!res.ok) throw new Error("Something went wrong. Please try again.");
  const tokens: { access: string; refresh: string } = await res.json();

  // GET /api/auth/me/ returns the user's role and name.
  const meRes = await fetch(`${API_URL}/auth/me/`, { headers: { Authorization: `Bearer ${tokens.access}` } });
  if (!meRes.ok) throw new Error("Signed in, but could not load your profile.");
  const me: { role: Role; first_name: string; last_name: string } = await meRes.json();
  return { ...tokens, role: me.role, name: `${me.first_name} ${me.last_name}`.trim() };
}

// ---- Client registration ----------------------------------------------------

export type RegisterInput = {
  client_type: "individual" | "company";
  first_name: string;
  last_name: string;
  company_name: string; // required for companies, empty for individuals
  email: string;
  phone: string;
  username: string;
  password: string;
};

/** Thrown when the server rejects a field, e.g. { username: "That username is already taken." } */
export class RegisterError extends Error {
  fields: Record<string, string>;
  constructor(message: string, fields: Record<string, string> = {}) {
    super(message);
    this.fields = fields;
  }
}

// The first message in a DRF error value: "msg", ["msg"], or nested ones like [{ level: ["msg"] }].
function firstMessage(val: unknown): string {
  if (typeof val === "string") return val;
  if (Array.isArray(val)) { for (const v of val) { const m = firstMessage(v); if (m) return m; } return ""; }
  if (val && typeof val === "object") { for (const v of Object.values(val)) { const m = firstMessage(v); if (m) return m; } }
  return "";
}

// POSTs a sign-up. 201 on success, or 400 with { "<field>": ["message", ...] } for each bad field.
async function postSignUp(path: string, body: unknown): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Cannot reach the server. Please try again later.");
  }
  if (res.status === 400) {
    const data: Record<string, unknown> = await res.json().catch(() => ({}));
    const fields: Record<string, string> = {};
    for (const [k, val] of Object.entries(data)) fields[k] = firstMessage(val) || "This value is not valid.";
    throw new RegisterError("Please fix the highlighted fields.", fields);
  }
  if (!res.ok) throw new Error("Something went wrong. Please try again.");
}

// POST /api/auth/register/ creates a User (role "client"), a Client and a ClientContact.
export function registerClient(input: RegisterInput): Promise<void> {
  return postSignUp("/auth/register/", input);
}

// ---- Freelancer sign-up -----------------------------------------------------

export type FreelancerSignUpInput = {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  username: string;
  password: string;
  location: string;
  day_rate: string | null; // LKR per day, optional
  skills: { name: string; level: number }[]; // level 1-5, self-rated; managers verify later
  portfolio: string[]; // links to their work, at least one
};

// GET /api/auth/register/freelancer/ lists the skills a freelancer can choose from.
export async function freelancerSkills(): Promise<string[]> {
  const res = await fetch(`${API_URL}/auth/register/freelancer/`);
  if (!res.ok) throw new Error("Could not load the list of skills.");
  return ((await res.json()) as { skills: string[] }).skills;
}

// POST /api/auth/register/freelancer/ creates an applicant: they can sign in, but managers vet them before booking.
export function registerFreelancer(input: FreelancerSignUpInput): Promise<void> {
  return postSignUp("/auth/register/freelancer/", input);
}

// Temporary storage. Can be replaced with httpOnly cookies later.
export function saveSession(session: Session, remember: boolean) {
  const store = remember ? window.localStorage : window.sessionStorage;
  store.setItem("lova_session", JSON.stringify(session));
}