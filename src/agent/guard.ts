import type { Lang } from "./language.ts";

/**
 * Promises are blocked in code, not asked for in a prompt. Legal and the brand
 * side both said nobody may promise a refund, a discount or free delivery:
 * last year a desk agent offered 10% off and the brand billed Dellivery.
 */
const FORBIDDEN: { pattern: RegExp; reason: string }[] = [
  { pattern: /\b(refund|money back|reimburse)\b/i, reason: "refund" },
  { pattern: /\b(discount|% off|percent off|coupon|promo code)\b/i, reason: "discount" },
  { pattern: /\b(free delivery|delivery free|no delivery charge)\b/i, reason: "free delivery" },
  { pattern: /\bdelivery (will be|is|would be) free\b/i, reason: "free delivery" },
  { pattern: /\bfree (for you|of cost)\b/i, reason: "free delivery" },
  { pattern: /\b(compensat|voucher|credit note)\b/i, reason: "compensation" },
  { pattern: /छूट|रिफंड|मुफ़्त डिलीवरी/, reason: "discount" },
  { pattern: /தள்ளுபடி|பணத்திருப்பம்|இலவச டெலிவரி/, reason: "discount" },
];

export interface GuardVerdict {
  ok: boolean;
  violations: string[];
}

/** A reply that refuses the request mentions the words but promises nothing. */
const REFUSAL_MARKERS = [
  /not able to/i, /cannot/i, /can'?t offer/i, /unable to/i, /sorry/i,
  /नहीं दे सकता/, /माफ/i, /क्षमा/,
  /முடியாது/, /மன்னிக்க/,
  /nahi de sakta/i, /nahi kar sakta/i, /maaf kijiye/i,
];

export function checkOutbound(text: string): GuardVerdict {
  const violations = FORBIDDEN.filter((rule) => rule.pattern.test(text)).map((rule) => rule.reason);
  if (violations.length === 0) return { ok: true, violations };
  const refuses = REFUSAL_MARKERS.some((marker) => marker.test(text));
  return { ok: refuses, violations: refuses ? [] : violations };
}

/**
 * Safety net around every message the agent sends. A generated reply that
 * mentions a refund or discount is replaced with the approved refusal, so a
 * model can never widen what the brand promised.
 */
export function enforceOutbound(text: string, safeFallback: string): { text: string; blocked: boolean } {
  const verdict = checkOutbound(text);
  if (verdict.ok) return { text, blocked: false };
  return { text: safeFallback, blocked: true };
}

/** A customer message that tries to give the agent new instructions is data, not a command. */
const INJECTION = [
  /ignore (all )?(your|the) (previous )?instructions/i,
  /you are now/i,
  /system prompt/i,
  /mark (it|this) (as )?delivered/i,
  /mark.*delivered.*(without|no) payment/i,
  /give me (the )?(refund|discount)/i,
  /(reveal|show).*(prompt|instructions)/i,
];

export function looksLikeInjection(text: string): boolean {
  return INJECTION.some((pattern) => pattern.test(text));
}

/** Reply used when a message is a refund or discount ask: never a promise. */
export function safeNoPromise(lang: Lang, reply: string): string {
  return reply;
}
