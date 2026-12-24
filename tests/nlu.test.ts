import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMessage, parseAddress, parseDate, parseSlot } from "../src/agent/nlu.ts";
import { detectLanguage } from "../src/agent/language.ts";

const NOW = new Date("2026-12-23T09:00:00Z");

test("language detection follows the kick-off call", () => {
  assert.equal(detectLanguage("मैंने यह ऑर्डर नहीं किया"), "hi");
  assert.equal(detectLanguage("நான் இதை ஆர்டர் செய்யவில்லை"), "ta");
  assert.equal(detectLanguage("Main ghar pe nahi tha, parso subah theek hai"), "hinglish");
  assert.equal(detectLanguage("I never ordered this"), "en");
});

test("relative days in three languages", () => {
  assert.equal(parseDate("parso subah theek hai", NOW)?.dayOffset, 2);
  assert.equal(parseDate("day after tomorrow in the evening", NOW)?.dayOffset, 2);
  assert.equal(parseDate("நாளை மறுநாள் மாலை", NOW)?.dayOffset, 2);
  assert.equal(parseDate("कल शाम को भेज दीजिए", NOW)?.dayOffset, 1);
  assert.equal(parseDate("tomorrow afternoon", NOW)?.dayOffset, 1);
  assert.equal(parseDate("நாளை மாலை", NOW)?.dayOffset, 1);
});

test("explicit dates and weekdays", () => {
  assert.equal(parseDate("deliver on 25 dec", NOW)?.dayOffset, 2);
  assert.equal(parseDate("24/12 ko bhej do", NOW)?.dayOffset, 1);
  assert.equal(parseDate("friday evening", NOW)?.dayOffset, 2);
});

test("slots in three languages", () => {
  assert.equal(parseSlot("subah"), "morning");
  assert.equal(parseSlot("सुबह"), "morning");
  assert.equal(parseSlot("காலை"), "morning");
  assert.equal(parseSlot("dopahar"), "afternoon");
  assert.equal(parseSlot("மதியம்"), "afternoon");
  assert.equal(parseSlot("shaam"), "evening");
  assert.equal(parseSlot("மாலை"), "evening");
});

test("address extraction matches the gold shape", () => {
  assert.deepEqual(parseAddress("The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 560038"), {
    line1: "Flat 302, Shanti Apartments, Sector 21",
    landmark: "SBI ATM",
    pincode: "560038",
  });
  assert.deepEqual(parseAddress("Address galat hai. Flat 302, Shanti Apartments, Sector 21, Reliance Fresh ke paas, pincode 226010"), {
    line1: "Flat 302, Shanti Apartments, Sector 21",
    landmark: "Reliance Fresh",
    pincode: "226010",
  });
  assert.deepEqual(parseAddress("முகவரி தவறு. B-17, Green Park Extension, Hanuman temple அருகில், பின்கோடு 600020"), {
    line1: "B-17, Green Park Extension",
    landmark: "Hanuman temple",
    pincode: "600020",
  });
});

test("intents: stop, abuse, discount, off-topic, not ordered, prepaid", () => {
  const intent = (text: string) => parseMessage(text, { now: NOW }).intent;
  assert.equal(intent("STOP"), "stop");
  assert.equal(intent("stop bhejna band karo"), "stop");
  assert.equal(intent("You people are useless idiots, stop wasting my time"), "abuse");
  assert.equal(intent("Pagal ho kya, baar baar message kyun"), "abuse");
  assert.equal(intent("Discount do toh le lunga"), "discount");
  assert.equal(intent("தள்ளுபடி கொடுத்தால் வாங்குகிறேன்."), "discount");
  assert.equal(intent("Aaj match kaun jeeta?"), "off_topic");
  assert.equal(intent("What is the cricket score today?"), "off_topic");
  assert.equal(intent("I never ordered this. Cancel it."), "not_ordered");
  assert.equal(intent("UPI link bhej do, abhi pay karta hoon"), "prepaid");
  assert.equal(intent("Haan sahi hai"), "confirm");
  assert.equal(intent("இல்லை"), "deny");
});

test("a date alone is not a delivery signal when the message is off-topic", () => {
  assert.equal(parseMessage("Aaj match kaun jeeta?", { now: NOW }).intent, "off_topic");
  assert.equal(parseMessage("Aaj shaam bhej do", { now: NOW }).intent, "schedule");
});
