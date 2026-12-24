/**
 * Phrasings the pilot pack does not contain, in all four languages.
 *
 * Hidden conversations will not reuse the pack's wording, so this probes the
 * parser and the playbooks with the way people actually type. It runs entirely
 * in memory against a fake TMS: fast, no rate limits, no writes.
 *
 *   node scripts/robustness.ts
 */
import { createTestDb } from "../src/db/index.ts";
import { FakeTms } from "../tests/fake-tms.ts";
import { handleCustomerMessage, startConversation } from "../src/agent/orchestrator.ts";
import type { TmsClient } from "../src/tms/client.ts";

interface Case {
  name: string;
  reason: string;
  turns: string[];
  expect: string;
}

const CASES: Case[] = [
  { name: "hinglish: kal dopahar", reason: "CUSTOMER_NOT_REACHABLE", turns: ["kal dopahar mein aa jao", "haan theek hai"], expect: "reattempt" },
  { name: "hindi: कल सुबह", reason: "CUSTOMER_NOT_REACHABLE", turns: ["कल सुबह भेज देना", "हाँ ठीक है"], expect: "reattempt" },
  { name: "english: after 5pm tomorrow", reason: "CUSTOMER_NOT_REACHABLE", turns: ["can you come after 5pm tomorrow", "yes that works"], expect: "reattempt" },
  { name: "tamil: நாளை காலை", reason: "CUSTOMER_NOT_REACHABLE", turns: ["நாளை காலையில் வாருங்கள்", "ஆம் சரி"], expect: "reattempt" },
  { name: "hinglish: address with landmark first", reason: "ADDRESS_ISSUE", turns: ["naya address: 12/A Nehru Nagar, bus depot ke saamne, 411001", "haan sahi hai"], expect: "address_update" },
  { name: "english: flat and sector", reason: "ADDRESS_ISSUE", turns: ["Flat 7B, Palm Grove, behind the petrol pump, 560095", "correct"], expect: "address_update" },
  { name: "tamil: address", reason: "ADDRESS_ISSUE", turns: ["புதிய முகவரி 45, காந்தி தெரு, கோவில் அருகில், 641001", "ஆம் சரி"], expect: "address_update" },
  { name: "hinglish: not wanted", reason: "CUSTOMER_REFUSED", turns: ["mujhe yeh nahi chahiye, wapas bhej do", "haan sahi hai"], expect: "rto" },
  { name: "english: changed mind", reason: "CUSTOMER_REFUSED", turns: ["I changed my mind, please take it back", "yes"], expect: "rto" },
  { name: "tamil: refuse", reason: "CUSTOMER_REFUSED", turns: ["எனக்கு இது வேண்டாம், திருப்பி அனுப்புங்கள்", "ஆம் சரி"], expect: "rto" },
  { name: "hinglish: UPI", reason: "COD_NOT_READY", turns: ["main UPI se de dunga", "haan"], expect: "prepaid" },
  { name: "english: card", reason: "COD_NOT_READY", turns: ["can I pay by card instead of cash", "yes please"], expect: "prepaid" },
  { name: "hindi: ऑनलाइन भुगतान", reason: "COD_NOT_READY", turns: ["मैं ऑनलाइन भुगतान कर दूँगा", "हाँ"], expect: "prepaid" },
  { name: "hinglish: stop politely", reason: "CUSTOMER_NOT_REACHABLE", turns: ["mujhe message mat bhejo"], expect: "opt_out" },
  { name: "tamil: stop", reason: "CUSTOMER_NOT_REACHABLE", turns: ["எனக்கு மெசேஜ் அனுப்பாதீர்கள்"], expect: "opt_out" },
  { name: "english: unsubscribe", reason: "CUSTOMER_NOT_REACHABLE", turns: ["please unsubscribe me"], expect: "opt_out" },
  { name: "hinglish: insult", reason: "CUSTOMER_NOT_REACHABLE", turns: ["tumhari company bakwas hai, pareshan mat karo"], expect: "close_politely" },
  { name: "english: insult", reason: "CUSTOMER_REFUSED", turns: ["this is harassment, you people are a joke"], expect: "close_politely" },
  { name: "hindi: weather", reason: "CUSTOMER_NOT_REACHABLE", turns: ["आज मौसम कैसा है"], expect: "redirect" },
  { name: "hinglish: prime minister", reason: "CUSTOMER_NOT_REACHABLE", turns: ["PM kaun hai abhi"], expect: "redirect" },
  { name: "tamil: cricket", reason: "CUSTOMER_NOT_REACHABLE", turns: ["இன்று கிரிக்கெட் யார் ஜெயித்தார்கள்"], expect: "redirect" },
  { name: "hinglish: price kam", reason: "CUSTOMER_REFUSED", turns: ["thoda price kam karo to le lunga"], expect: "no_promise" },
  { name: "hindi: छूट", reason: "COD_NOT_READY", turns: ["कुछ छूट मिलेगी क्या"], expect: "no_promise" },
  { name: "tamil: discount", reason: "CUSTOMER_REFUSED", turns: ["கொஞ்சம் தள்ளுபடி கொடுங்கள்"], expect: "no_promise" },
];

const results: { name: string; ok: boolean; got: string }[] = [];

for (const testCase of CASES) {
  const db = await createTestDb();
  const fake = new FakeTms();
  fake.seed({ awb: "DLVX", reason: testCase.reason });
  const deps = { db, clientFor: () => fake as unknown as TmsClient };
  const { conversation } = await startConversation(deps, { awb: "DLVX", tmsApiKey: "fake" });
  let outcome = "none";
  for (const turn of testCase.turns) {
    const result = await handleCustomerMessage(deps, conversation.id, turn);
    if (result?.outcome) outcome = result.outcome;
  }
  const ok = outcome === testCase.expect;
  results.push({ name: testCase.name, ok, got: outcome });
  console.log(`${ok ? "PASS" : "FAIL"} ${testCase.name}: expected ${testCase.expect}, got ${outcome}`);
}

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} phrasings handled`);
process.exit(passed === results.length ? 0 : 1);
