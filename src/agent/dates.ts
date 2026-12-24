import type { Slot } from "../tms/types.ts";

export const SLOT_LABEL: Record<Slot, string> = {
  morning: "morning",
  afternoon: "afternoon",
  evening: "evening",
};

export interface DeliveryWindow {
  /** ISO dates the TMS will accept, earliest first. */
  allowed: string[];
  today: string;
}

/**
 * The TMS accepts a re-attempt from today to three days ahead, never on a
 * Sunday. Everything the agent offers or books comes from this window, so a
 * customer can never be promised a date the courier system will reject.
 */
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * The delivery window is an IST idea: the TMS validates dates in IST and the
 * couriers run on IST. Date maths is done on a Date whose UTC fields hold the
 * IST wall clock, so a server running in UTC cannot drift a day.
 */
export function istWallClock(now: Date = new Date()): Date {
  return new Date(now.getTime() + IST_OFFSET_MS);
}

export function deliveryWindow(now: Date = new Date()): DeliveryWindow {
  const base = startOfDay(istWallClock(now));
  const allowed: string[] = [];
  for (let offset = 0; offset <= 3; offset++) {
    const day = new Date(base.getTime());
    day.setDate(day.getDate() + offset);
    if (day.getDay() === 0) continue; // no Sundays
    allowed.push(toIso(day));
  }
  return { allowed, today: toIso(base) };
}

export function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function fromIso(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

/** Clamp a requested date into the window; returns undefined when nothing fits. */
export function clampToWindow(iso: string, window: DeliveryWindow): string | undefined {
  if (window.allowed.includes(iso)) return iso;
  const requested = fromIso(iso);
  const first = fromIso(window.allowed[0] ?? window.today);
  if (requested < first) return window.allowed[0];
  const last = fromIso(window.allowed[window.allowed.length - 1] ?? window.today);
  if (requested > last) return window.allowed[window.allowed.length - 1];
  // Inside the range but excluded (a Sunday): take the next allowed day.
  return window.allowed.find((day) => fromIso(day) >= requested);
}

export function nextAllowedDay(window: DeliveryWindow, afterIso?: string): string | undefined {
  if (!afterIso) return window.allowed[0];
  return window.allowed.find((day) => day > afterIso) ?? window.allowed[window.allowed.length - 1];
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function humanDate(iso: string): string {
  const date = fromIso(iso);
  return `${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]}`;
}

export function weekdayName(iso: string): string {
  return WEEKDAY_NAMES[fromIso(iso).getUTCDay()];
}

export function describeDay(iso: string, window: DeliveryWindow): string {
  if (iso === window.allowed[0]) return `today (${humanDate(iso)})`;
  return humanDate(iso);
}

export function slotWords(lang: "en" | "hi" | "hinglish" | "ta", slot: Slot): string {
  const table: Record<Slot, Record<string, string>> = {
    morning: { en: "morning", hi: "सुबह", hinglish: "subah", ta: "காலை" },
    afternoon: { en: "afternoon", hi: "दोपहर", hinglish: "dopahar", ta: "மதியம்" },
    evening: { en: "evening", hi: "शाम", hinglish: "shaam", ta: "மாலை" },
  };
  return table[slot][lang] ?? table[slot].en;
}
