export type Lang = "en" | "hi" | "hinglish" | "ta";

const DEVANAGARI = /[\u0900-\u097F]/;
const TAMIL = /[\u0B80-\u0BFF]/;

/**
 * Roman-script Hinglish markers. The kick-off call was specific: half the
 * customers in the north reply in Hinglish in Roman script, Tamil Nadu in
 * Tamil script, older customers in UP and Bihar in Devanagari.
 */
const HINGLISH_MARKERS = [
  "hai", "nahi", "nahin", "karo", "kar", "kya", "haan", "han", "bhej", "bhejo", "kal", "parso",
  "shaam", "subah", "dopahar", "theek", "thik", "chahiye", "mat", "mera", "ghar", "bhaiya",
  "paas", "galat", "address galat", "rupaye", "paisa", "paisa nahi", "nahi tha", "wapas", "karo",
  "aaj", "abhi", "batao", "bolo", "kab", "kaun", "accha", "acha", "sahi", "ji",
  "toh", "lunga", "lena", "dena", "kitna", "kaise", "kaisa", "bhejna", "chaiye", "raha", "tha", "hoon",
];

export function detectLanguage(text: string, fallback: Lang = "en"): Lang {
  if (TAMIL.test(text)) return "ta";
  if (DEVANAGARI.test(text)) return "hi";

  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (words.length === 0) return fallback;
  const hits = words.filter((word) => HINGLISH_MARKERS.includes(word)).length;
  if (hits >= 1 && hits / words.length >= 0.12) return "hinglish";
  if (hits >= 2) return "hinglish";
  return "en";
}

/** Map the TMS `preferred_language` onto ours. Null means we detect per message. */
export function fromPreferred(preferred: string | null | undefined): Lang | undefined {
  switch ((preferred ?? "").toLowerCase()) {
    case "hi":
    case "hin":
    case "hindi":
      return "hi";
    case "ta":
    case "tam":
    case "tamil":
      return "ta";
    case "en":
    case "eng":
    case "english":
      return "en";
    case "hinglish":
      return "hinglish";
    default:
      return undefined;
  }
}

export function isLang(value: string): value is Lang {
  return value === "en" || value === "hi" || value === "hinglish" || value === "ta";
}
