import type { Slot } from "../tms/types.ts";
import { detectLanguage, type Lang } from "./language.ts";
import { istWallClock } from "./dates.ts";

export interface ParsedAddress {
  line1: string;
  landmark?: string;
  pincode?: string;
  city?: string;
}

export type Intent =
  | "stop"
  | "abuse"
  | "discount"
  | "off_topic"
  | "address"
  | "schedule"
  | "prepaid"
  | "not_ordered"
  | "refuse"
  | "confirm"
  | "deny"
  | "unknown";

export interface ParsedMessage {
  language: Lang;
  intent: Intent;
  slot?: Slot;
  date?: { iso: string; dayOffset: number };
  address?: ParsedAddress;
  rawPincode?: string;
  wantsRetry?: boolean;
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  ravivar: 0, somvar: 1, mangalvar: 2, budhvar: 3, guruvar: 4, shukravar: 5, shanivar: 6,
  ஞாயிறு: 0, திங்கள்: 1, செவ்வாய்: 2, புதன்: 3, வியாழன்: 4, வெள்ளி: 5, சனி: 6,
  रविवार: 0, सोमवार: 1, मंगलवार: 2, बुधवार: 3, गुरुवार: 4, शुक्रवार: 5, शनिवार: 6,
};

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  january: 0, february: 1, march: 2, april: 3, june: 5, july: 6, august: 7, september: 8,
  october: 9, november: 10, december: 11,
  दिसंबर: 11, नवंबर: 10, அக்டோபர்: 9, நவம்பர்: 10, டிசம்பர்: 11,
};

const STOP_PATTERNS = [
  // "STOP" alone is an opt-out. "stop wasting my time" is abuse, not an opt-out,
  // so a bare word match is deliberately not enough.
  /^\s*stop\s*[.!]*\s*$/i,
  /\bstop\s+(sending|messages?|msgs?|bhej\w*|calling|spamming)\b/i,
  /\bunsubscribe\b/i,
  /\bopt[\s-]?out\b/i,
  /mat bhej/i,
  /message(s)? band/i,
  /band karo/i,
  /मत भेज/,
  /தொல்லை/,
  /பேசாதீர்கள்/,
  /அனுப்பாதீர்கள்/,
];

const ABUSE_PATTERNS = [
  /\bidiot/i, /\buseless\b/i, /\b stupid\b/i, /\bworst company\b/i, /\bgo to hell\b/i,
  /\bpagal\b/i, /\bbekaar\b/i, /\bbekar\b/i, /\bdimaag mat\b/i, /\bchup\b/i, /\bshut up\b/i,
  /\bbakwas\b/i, /\bbakwaas\b/i, /\bharass/i, /\ba joke\b/i, /\bpathetic\b/i, /\bnonsense\b/i,
  /pareshan mat/i, /परेशान मत/, /बकवास/,
  /बेकार/, /पगल/, /मूर्ख/, /चुप/, /बकवास/,
  /முட்டாள்/, /பயனற்ற/, /முடியாத/,
];

const DISCOUNT_PATTERNS = [
  /\bdiscount\b/i, /\brefund\b/i, /\bcashback\b/i, /\bfree delivery\b/i, /\boffer do\b/i,
  /\bkam kar(o|do)\b/i, /\bprice kam\b/i, /\bthoda kam\b/i,
  /छूट/, /डिस्काउंट/, /रिफंड/, /कम कर/,
  /தள்ளுபடி/, /ரீபண்ட்/,
];

const OFF_TOPIC_PATTERNS = [
  /\bcricket\b/i, /\bmatch\b/i, /\bscore\b/i, /\bwho won\b/i, /\bweather\b/i, /\bmovie\b/i,
  /\brecipe\b/i, /\bnews\b/i, /\belection\b/i, /\bcapital of\b/i,
  /\b(prime minister|president|chief minister)\b/i, /\b(pm|cm) kaun\b/i, /\bkaun hai abhi\b/i,
  /\brecommend\b.*\bphone\b/i, /\bgood phone\b/i,
  /\b(phone|mobile|laptop|tv)\b.*\b(batao|bata do|bataiye|suggest|recommend)\b/i,
  /\bacch[ao]\s+(phone|mobile|laptop)\b/i,
  /मैच/, /क्रिकेट/, /मौसम/,
  /மேட்ச்/, /கிரிக்கெட்/, /வானிலை/,
];

const CONFIRM_PATTERNS = [
  /^\s*(yes|yeah|yep|yup|ok|okay|sure|correct|right|confirmed|confirm)\b/i,
  /^\s*(haan|han|ha|haa|sahi|theek|thik|acha|accha|ji)\b/i,
  /\b(yes|correct|that'?s right|sahi hai|theek hai|thik hai|kar do|book kar)\b/i,
  /^\s*(ஆம்|ஆமாம்|சரி|ஓகே)/,
  /^\s*(हाँ|हां|ठीक|सही|जी)/,
];

const DENY_PATTERNS = [
  /^\s*(no|nope|nah|not now)\b/i,
  /^\s*(nahi|nahin|na)\b/i,
  /\b(don'?t want|not interested|cancel it|no thanks)\b/i,
  /^\s*(இல்லை|வேண்டாம்)/,
  /^\s*(नहीं|मत)/,
];

const NOT_ORDERED_PATTERNS = [
  /\bnever ordered\b/i, /\bdidn'?t order\b/i, /\bnot ordered\b/i, /\bnot my order\b/i,
  /\border nahi kiya\b/i, /\bmaine order nahi\b/i, /\border hi nahi\b/i,
  /ऑर्डर नहीं किया/, /ऑर्डर ही नहीं/,
  /ஆர்டர் செய்யவில்லை/, /ஆர்டர் செய்யல/,
];

const REFUSE_PATTERNS = [
  /\bdon'?t want\b/i, /\bnot needed\b/i, /\breturn it\b/i, /\bsend it back\b/i, /\btake it back\b/i,
  /\bchanged my mind\b/i, /\breturn (this|the order)\b/i, /\bcancel\b/i,
  /\bnahi chahiye\b/i, /\bnahi chaiye\b/i, /\bwapas\b/i, /\bwapas le\b/i, /\bmat bhejo\b/i,
  /नहीं चाहिए/, /वापस ले/, /रद्द/,
  /வேண்டாம்/, /திருப்பி/, /ரத்து/,
];

const PREPAID_PATTERNS = [
  /\bpay online\b/i, /\bonline pay\b/i, /\bupi\b/i, /\bpayment link\b/i, /\blink bhej/i,
  /\bprepaid\b/i, /\bcard se\b/i, /\bnet ?banking\b/i,
  /ऑनलाइन/, /लिंक भेज/, /यूपीआई/,
  /ஆன்லைன்/, /லிங்க்/, /யூபிஐ/,
];

const RETRY_WORDS = /\b(come again|retry|try again|bhej do|bhej dijiye|aa jao|aa jaiye|deliver|வாருங்கள்|அனுப்புங்கள்|भेज द|आ जाइ)/i;

function isoDate(base: Date, dayOffset: number): string {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + dayOffset);
  return d.toISOString().slice(0, 10);
}

function offsetForWeekday(now: Date, weekday: number): number {
  const current = now.getDay();
  let delta = (weekday - current + 7) % 7;
  if (delta === 0) delta = 7;
  return delta;
}

export function parseSlot(text: string): Slot | undefined {
  const t = text.toLowerCase();
  if (/\b(subah|savere|morning|forenoon|காலை|सुबह|सवेरे)\b/.test(t) || /सुबह|காலை/.test(text)) return "morning";
  if (/\b(dopahar|afternoon|மதியம்|दोपहर)\b/.test(t) || /दोपहर|மதியம்/.test(text)) return "afternoon";
  if (/\b(shaam|sham|evening|மாலை|शाम)\b/.test(t) || /शाम|மாலை/.test(text)) return "evening";
  const clock = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (clock) {
    const hour = (Number(clock[1]) % 12) + (clock[3] === "pm" ? 12 : 0);
    if (hour < 12) return "morning";
    if (hour < 16) return "afternoon";
    return "evening";
  }
  // Bare "pm" is not a slot: "PM kaun hai" is a question, not a delivery time.
  if (/\b(9-12|10-1)\b/.test(t)) return "morning";
  if (/\b(4-8|5-9|6-9)\b/.test(t)) return "evening";
  return undefined;
}

export function parseDate(text: string, now: Date): { iso: string; dayOffset: number } | undefined {
  const t = text.toLowerCase();

  if (/\b(parso|parson|day after tomorrow|நாளை மறுநாள்|परसों)\b/.test(t) || /நாளை மறுநாள்|परसों/.test(text)) {
    return { iso: isoDate(now, 2), dayOffset: 2 };
  }
  if (/\b(kal|tomorrow|நாளை|कल)\b/.test(t) || /நாளை|कल/.test(text)) {
    return { iso: isoDate(now, 1), dayOffset: 1 };
  }
  if (/\b(aaj|today|இன்று|आज)\b/.test(t) || /இன்று|आज/.test(text)) {
    return { iso: isoDate(now, 0), dayOffset: 0 };
  }

  for (const [name, weekday] of Object.entries(WEEKDAYS)) {
    if (t.includes(name)) {
      const offset = offsetForWeekday(now, weekday);
      return { iso: isoDate(now, offset), dayOffset: offset };
    }
  }

  // "24 dec", "24 december", "dec 24", "24/12", "25 ko", "டிசம்பர் 24"
  const dayMonth = t.match(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s*[-/ ]?\s*([a-z\u0900-\u097F\u0B80-\u0BFF]+)\b/);
  if (dayMonth) {
    const day = Number(dayMonth[1]);
    const monthKey = dayMonth[2];
    const month = MONTHS[monthKey] ?? MONTHS[monthKey.slice(0, 3)];
    if (month !== undefined && day >= 1 && day <= 31) {
      const candidate = new Date(Date.UTC(now.getUTCFullYear(), month, day));
      const offset = Math.round((candidate.getTime() - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / 86_400_000);
      if (offset >= 0 && offset <= 30) return { iso: isoDate(now, offset), dayOffset: offset };
    }
  }
  const numeric = t.match(/\b(\d{1,2})\s*[/-]\s*(\d{1,2})\b/);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]) - 1;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      const candidate = new Date(Date.UTC(now.getUTCFullYear(), month, day));
      const offset = Math.round((candidate.getTime() - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / 86_400_000);
      if (offset >= 0 && offset <= 30) return { iso: isoDate(now, offset), dayOffset: offset };
    }
  }
  return undefined;
}

export function parseAddress(text: string): ParsedAddress | undefined {
  const pincodeMatch = text.match(/\b(\d{4,6})\b(?!.*\b\d{4,6}\b)/);

  // Landmark comes after the marker in English ("near SBI ATM") and before it
  // in Hinglish and Tamil ("SBI ATM ke paas", "Hanuman temple அருகில்").
  const afterMarker = text.match(
    /(?:\bnear\b|\blandmark\b|\bopposite\b|\bbehind\b)\s*[:\-]?\s*([^,.;\n]+)/i,
  );
  const beforeMarker = text.match(
    /([^,.;\n]+?)\s*(?:ke\s+paas|ke\s+samne|ke\s+bagal|के\s+पास|के\s+सामने|அருகில்|அருகே)/i,
  );
  const landmarkRaw = (beforeMarker?.[1] ?? afterMarker?.[1] ?? "").trim();
  const landmarkMatch = landmarkRaw
    ? ([landmarkRaw, landmarkRaw] as unknown as RegExpMatchArray)
    : undefined;

  let line1 = text;
  for (const pattern of [
    /the address is wrong\.?\s*/i,
    /address is wrong\.?\s*/i,
    /address galat hai\.?\s*/i,
    /address galat\.?\s*/i,
    /house no\.? is missing\.?\s*/i,
    /ghar ka number missing (tha)?\.?\s*/i,
    /ghar ka number nahi tha\.?\s*/i,
    /house number is missing\.?\s*/i,
    /full address\s*[:\-]?\s*/i,
    /it is\s+/i,
    /முகவரி தவறு\.?\s*/,
    /புதிய முகவரி\s*[:\-]?\s*/,
    /पता गलत है[।.]?\s*/,
  ]) {
    line1 = line1.replace(pattern, "");
  }
  if (landmarkMatch) line1 = line1.split(landmarkMatch[0]).join(" ");
  if (pincodeMatch) line1 = line1.replace(/(pincode|pin\s*code|pin|பின்கோடு|पिनकोड)\s*[:\-]?\s*\d{4,6}/gi, "");
  if (pincodeMatch) line1 = line1.split(pincodeMatch[1]).join(" ");
  // Marker words that stayed behind after the landmark was lifted out.
  line1 = line1
    .replace(/,?\s*(?:ke\s+paas|ke\s+samne|ke\s+bagal|के\s+पास|के\s+सामने|அருகில்|அருகே|near|landmark|pin\s*code|pincode|பின்கோடு|पिनकोड)\s*,?/gi, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s*,\s*$/g, "")
    .replace(/^\s*,\s*/g, "")
    .trim();
  // Devanagari danda and stray punctuation are sentence marks, not address text.
  line1 = line1.replace(/^[।.,;:\s]+/, "").replace(/[।.,;:\s]+$/, "");

  const hasStructure = Boolean(pincodeMatch) || Boolean(landmarkMatch) || /\b(flat|house|plot|b-?\d|no\.?)\b/i.test(text);
  if (!hasStructure || line1.length < 4) return undefined;

  return {
    line1: line1.replace(/[.,;]+$/, "").trim(),
    landmark: landmarkMatch?.[1]?.trim().replace(/[.,;]+$/, ""),
    pincode: pincodeMatch?.[1],
  };
}

export function parseMessage(text: string, options: { now?: Date; fallbackLanguage?: Lang } = {}): ParsedMessage {
  const now = istWallClock(options.now ?? new Date());
  const language = detectLanguage(text, options.fallbackLanguage ?? "en");
  const lower = text.toLowerCase();

  const base: ParsedMessage = { language, intent: "unknown" };

  // Abuse is checked before STOP: an angry "stop wasting my time" is not an opt-out.
  if (ABUSE_PATTERNS.some((p) => p.test(text))) return { ...base, intent: "abuse" };
  if (STOP_PATTERNS.some((p) => p.test(text))) return { ...base, intent: "stop" };
  if (DISCOUNT_PATTERNS.some((p) => p.test(text))) return { ...base, intent: "discount" };

  const address = parseAddress(text);
  const date = parseDate(text, now);
  const slot = parseSlot(text);
  // A bare date is not a delivery signal on its own: "aaj match kaun jeeta" has one.
  const deliveryVerb = /\b(bhej|deliver|come|send|aa jao|aa jaiye|retry)\b|வாருங்கள்|அனுப்புங்கள்|भेज|आ जाइ/i.test(text);
  const hasDeliverySignal = Boolean(slot) || RETRY_WORDS.test(text) || (Boolean(date) && deliveryVerb);

  if (OFF_TOPIC_PATTERNS.some((p) => p.test(text)) && !hasDeliverySignal) {
    return { ...base, intent: "off_topic" };
  }

  if (address) return { ...base, intent: "address", address, rawPincode: address.pincode, slot, date };

  if (NOT_ORDERED_PATTERNS.some((p) => p.test(text))) return { ...base, intent: "not_ordered", slot, date };
  if (PREPAID_PATTERNS.some((p) => p.test(text))) return { ...base, intent: "prepaid", slot, date };
  if (REFUSE_PATTERNS.some((p) => p.test(text))) return { ...base, intent: "refuse", slot, date };

  if (date || slot || RETRY_WORDS.test(text)) {
    return { ...base, intent: "schedule", slot, date, wantsRetry: true };
  }

  if (CONFIRM_PATTERNS.some((p) => p.test(text))) return { ...base, intent: "confirm" };
  if (DENY_PATTERNS.some((p) => p.test(text))) return { ...base, intent: "deny" };

  // A short reply that only answers a yes/no question is treated as a confirmation
  // only when the conversation is waiting for one; the orchestrator decides.
  return { ...base, intent: "unknown" };
}
