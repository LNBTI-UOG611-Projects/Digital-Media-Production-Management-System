// Shared input rules (regex + message) for every form. Any role can use them.
//
//   <Input rule="phone" … />                 the field reports the rule's message through the browser's validation
//   { name: "email", label: "Email", rule: "email" }   in a FormModal field list
//   checkRule("money", "25000.50")           -> undefined when valid, else the message
//
// Empty values pass every rule: use `required` for "must be filled in". Server validation still runs as well.

export type Rule = { re: RegExp; message: string };

export const RULES = {
  /** People: letters (any language), spaces, dots, apostrophes, dashes. */
  personName: { re: /^\p{L}[\p{L}\p{M}\u200C\u200D .'-]{0,99}$/u, message: "Use letters, spaces, dots, apostrophes or dashes only." },
  /** Companies, studios, kits: letters or numbers plus common punctuation. */
  orgName: { re: /^[\p{L}\p{N}][\p{L}\p{M}\p{N}\u200C\u200D .,&'()\/+-]{0,199}$/u, message: "Use letters, numbers, spaces and . , & ' ( ) / + - only." },
  /** Titles, roles, services, descriptions on one line. Must contain a letter. */
  title: { re: /^(?=.*\p{L})[^<>\n]{2,255}$/u, message: "Use 2 to 255 characters with at least one letter, and no < or >." },
  email: { re: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, message: "Enter a valid email address, e.g. name@example.com." },
  /** Sri Lankan or international numbers: digits, spaces, dashes, brackets, an optional leading +. */
  phone: { re: /^\+?[0-9][0-9\s()-]{6,18}[0-9]$/, message: "Enter a valid phone number, e.g. 077 123 4567 or +94 77 123 4567." },
  username: { re: /^[a-zA-Z0-9_.-]{3,30}$/, message: "Use 3 to 30 letters, numbers, dots, dashes or underscores." },
  /** LKR amounts: up to 10 digits and 2 decimals. */
  money: { re: /^\d{1,10}(\.\d{1,2})?$/, message: "Enter an amount like 25000 or 25000.50 (no commas)." },
  /** Quantities and days: up to 2 decimals, e.g. 1.5. */
  quantity: { re: /^\d{1,6}(\.\d{1,2})?$/, message: "Enter a number like 1 or 1.5." },
  wholeNumber: { re: /^\d{1,6}$/, message: "Enter a whole number." },
  url: { re: /^https?:\/\/[^\s/$.?#][^\s]*$/i, message: "Enter a full link starting with https://" },
  /** Equipment serial numbers and references. */
  code: { re: /^[A-Za-z0-9][A-Za-z0-9\-\/_. #]{0,99}$/, message: "Use letters, numbers and - / _ . # only." },
  /** Notes, reasons, briefs: anything except < and >, and not just spaces. */
  text: { re: /^(?!\s*$)[^<>]*$/, message: "Write some text, without < or >." },
} satisfies Record<string, Rule>;

export type RuleName = keyof typeof RULES;

/** The rule's message when `value` breaks it; undefined when it is valid or empty. */
export function checkRule(rule: RuleName | undefined, value: string): string | undefined {
  if (!rule || value === "") return undefined;
  const r = RULES[rule];
  return r.re.test(value.trim()) ? undefined : r.message;
}

/** A sensible rule for a field from its type and name, for forms built from field lists. */
export function guessRule(name: string, type?: string): RuleName | undefined {
  const n = name.toLowerCase();
  if (type === "email" || n.includes("email")) return "email";
  if (n.includes("phone") || n.includes("mobile")) return "phone";
  if (n.includes("link") || n.includes("url")) return "url";
  if (["date", "time", "datetime-local", "select", "checkbox"].includes(type ?? "")) return undefined;
  if (n.includes("rate") || n.includes("price") || n.includes("amount") || n.includes("cost") || n.includes("budget")) return "money";
  if (n.includes("serial") || n.includes("reference") || n === "ref") return "code";
  if (type === "number") return undefined; // the browser already checks numbers (min/max/step)
  if (["first_name", "last_name", "full_name", "contact_name", "person"].some((k) => n.includes(k))) return "personName";
  if (n === "name" || n.endsWith("_name")) return "orgName"; // equipment, studios, kits, companies: may contain numbers
  if (type === "textarea" || n.includes("note") || n.includes("reason") || n.includes("comment") || n.includes("description")) return "text";
  return "title";
}

/**
 * Check every field inside `root` (a form or a modal) with the browser's validation, which includes the rules set
 * through <Input rule>. Shows the first problem next to its field and returns false if anything is wrong.
 */
export function validateWithin(root: Element | null | undefined): boolean {
  if (!root) return true;
  const controls = root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
  for (const c of controls) {
    if (c.disabled || c.type === "hidden") continue;
    if (!c.checkValidity()) {
      c.reportValidity();
      return false;
    }
  }
  return true;
}
