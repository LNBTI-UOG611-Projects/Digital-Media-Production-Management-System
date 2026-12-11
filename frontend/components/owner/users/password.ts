/** A random temporary password the owner can give to someone, e.g. "Lova-k7Pq-9xMr-2026". Avoids look-alike characters. */
export function generatePassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(8));
  const pick = Array.from(bytes, (b) => chars[b % chars.length]).join("");
  return `Lova-${pick.slice(0, 4)}-${pick.slice(4)}`;
}
