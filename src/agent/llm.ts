import { env } from "../lib/env.ts";
import { log } from "../lib/logger.ts";
import { scrubText } from "../lib/masking.ts";
import type { Lang } from "./language.ts";

const LANGUAGE_NAME: Record<Lang, string> = {
  en: "English",
  hi: "Hindi in Devanagari script",
  hinglish: "Hinglish: Hindi written in Roman script, the way people text in north India",
  ta: "Tamil in Tamil script",
};

export interface PhraseRequest {
  lang: Lang;
  /** The approved reply from the playbook. The model may reword it, never extend it. */
  text: string;
  /** Non-PII context only: reason code, brand, whether the customer just confirmed. */
  context: string;
}

/**
 * Optional model layer.
 *
 * The playbook decides what is said; the model only makes it sound like a
 * person wrote it in the customer's language. Everything here is best effort:
 * no key, a timeout, a refusal or a guard failure all fall back to the
 * approved text, so the live link never depends on the provider.
 */
export interface PhraseResult {
  text: string;
  tokens: number;
  modelCalls: number;
}

export async function phrase(request: PhraseRequest): Promise<PhraseResult> {
  if (!env.geminiApiKey) return { text: request.text, tokens: 0, modelCalls: 0 };

  const prompt = [
    "You are Dellivery's delivery support agent writing on WhatsApp in India.",
    `Rewrite the message below in ${LANGUAGE_NAME[request.lang]}.`,
    "Rules: keep every fact, date, amount and link exactly as given. Do not add offers, discounts, refunds or promises.",
    "Do not add new information. Keep it under 55 words. Return only the message.",
    `Context: ${request.context}`,
    `Message: ${request.text}`,
  ].join("\n");

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.geminiApiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: scrubText(prompt) }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 220 },
        }),
        signal: AbortSignal.timeout(6_000),
      },
    );
    if (!response.ok) {
      log.warn("llm.http_error", { status: response.status });
      return { text: request.text, tokens: 0, modelCalls: 0 };
    }
    const body = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      usageMetadata?: { totalTokenCount?: number };
    };
    const tokens = body.usageMetadata?.totalTokenCount ?? 0;
    const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
    if (!text || text.length > 600) return { text: request.text, tokens, modelCalls: 1 };
    return { text, tokens, modelCalls: 1 };
  } catch (error) {
    log.warn("llm.unavailable", { message: error instanceof Error ? error.message : String(error) });
    return { text: request.text, tokens: 0, modelCalls: 0 };
  }
}
