import { createHash } from "node:crypto";

/** Legal: no customer phone numbers or addresses in third-party logs. */
export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "******";
  return `${"*".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskName(name: string | null | undefined): string {
  if (!name) return "customer";
  const parts = name.trim().split(/\s+/);
  return parts.map((p) => (p.length ? `${p[0].toUpperCase()}.` : "")).join(" ").trim() || "customer";
}

export function maskAddress(line: string | null | undefined): string {
  if (!line) return "";
  return line.replace(/[A-Za-z]{3,}/g, "xxx").replace(/\s+/g, " ").trim();
}

const PHONE_LIKE = /(?<!\d)(?:\+?91[-\s]?)?(\d{10})(?!\d)/g;
const EMAIL_LIKE = /[\w.+-]+@[\w-]+\.[\w.]+/g;

export function scrubText(text: string): string {
  return text.replace(PHONE_LIKE, (m) => maskPhone(m)).replace(EMAIL_LIKE, "<email>");
}

export function shortHash(value: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${value}`).digest("hex").slice(0, 12);
}
