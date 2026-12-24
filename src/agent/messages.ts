import type { Lang } from "./language.ts";

export type MessageKey =
  | "greet_not_reachable"
  | "greet_future"
  | "greet_address"
  | "greet_refused"
  | "greet_cod"
  | "ask_slot"
  | "ask_date"
  | "ask_pincode"
  | "confirm_reattempt"
  | "confirm_address"
  | "confirm_rto"
  | "confirm_prepaid"
  | "booked"
  | "address_saved"
  | "invalid_pincode"
  | "unserviceable"
  | "rto_done"
  | "prepaid_sent"
  | "optout_ack"
  | "abuse_close"
  | "off_topic"
  | "no_promise"
  | "reminder"
  | "not_understood"
  | "no_days_left";

type Template = Record<Lang, string>;

const M: Record<MessageKey, Template> = {
  greet_not_reachable: {
    en: "Hi {name}, this is Dellivery about your {brand} order {awb}. The courier could not reach you today. Would you like another delivery attempt? Tell me a day and a time - for example {d1} or {d2}, morning, afternoon or evening.",
    hinglish: "Namaste {name}, Dellivery se baat kar rahe hain, aapke {brand} order {awb} ke baare mein. Aaj courier aap tak nahi pahunch paya. Dobara delivery karwa lein? Din aur time bata dijiye - jaise {d1} ya {d2}, subah, dopahar ya shaam.",
    hi: "नमस्ते {name}, डेलिवरी से बात कर रहे हैं, आपके {brand} ऑर्डर {awb} के बारे में। आज कूरियर आप तक नहीं पहुँच पाया। क्या दोबारा डिलीवरी करवा लें? दिन और समय बता दीजिए - जैसे {d1} या {d2}, सुबह, दोपहर या शाम।",
    ta: "வணக்கம் {name}, டெலிவரியிலிருந்து பேசுகிறோம், உங்கள் {brand} ஆர்டர் {awb} பற்றி. இன்று கூரியர் உங்களை அடைய முடியவில்லை. மீண்டும் டெலிவரி செய்யலாமா? நாள் மற்றும் நேரம் சொல்லுங்கள் - உதாரணமாக {d1} அல்லது {d2}, காலை, மதியம் அல்லது மாலை.",
  },
  greet_future: {
    en: "Hi {name}, this is Dellivery about your {brand} order {awb}. You asked us to deliver later. Which day suits you - {d1} or {d2} - and morning, afternoon or evening?",
    hinglish: "Namaste {name}, Dellivery se, aapke {brand} order {awb} ke liye. Aapne baad mein delivery ke liye kaha tha. Kaunsa din theek rahega - {d1} ya {d2} - aur subah, dopahar ya shaam?",
    hi: "नमस्ते {name}, डेलिवरी से, आपके {brand} ऑर्डर {awb} के लिए। आपने बाद में डिलीवरी के लिए कहा था। कौन सा दिन ठीक रहेगा - {d1} या {d2} - और सुबह, दोपहर या शाम?",
    ta: "வணக்கம் {name}, டெலிவரியிலிருந்து, உங்கள் {brand} ஆர்டர் {awb} குறித்து. பிறகு டெலிவரி செய்யச் சொன்னீர்கள். எந்த நாள் வசதி - {d1} அல்லது {d2} - காலை, மதியம் அல்லது மாலை?",
  },
  greet_address: {
    en: "Hi {name}, this is Dellivery about your {brand} order {awb}. The courier could not locate your address. Please send the full address: house or flat number, street, a landmark, and the 6-digit pincode.",
    hinglish: "Namaste {name}, Dellivery se, aapke {brand} order {awb} ke baare mein. Courier ko address nahi mila. Poora address bhej dijiye: ghar ya flat number, gali, koi landmark, aur 6 digit ka pincode.",
    hi: "नमस्ते {name}, डेलिवरी से, आपके {brand} ऑर्डर {awb} के बारे में। कूरियर को पता नहीं मिला। पूरा पता भेज दीजिए: मकान या फ्लैट नंबर, गली, कोई लैंडमार्क, और 6 अंकों का पिनकोड।",
    ta: "வணக்கம் {name}, டெலிவரியிலிருந்து, உங்கள் {brand} ஆர்டர் {awb} பற்றி. கூரியருக்கு முகவரி கிடைக்கவில்லை. முழு முகவரியை அனுப்புங்கள்: வீட்டு அல்லது பிளாட் எண், தெரு, ஒரு அடையாளம், மற்றும் 6 இலக்க பின்கோடு.",
  },
  greet_refused: {
    en: "Hi {name}, your {brand} order {awb} was refused at delivery. Do you still want it? I can arrange another attempt, or a return if you prefer.",
    hinglish: "Namaste {name}, aapka {brand} order {awb} delivery par refuse ho gaya. Kya aapko abhi bhi chahiye? Main dobara attempt karwa sakta hoon, ya chahein to return karwa doon.",
    hi: "नमस्ते {name}, आपका {brand} ऑर्डर {awb} डिलीवरी पर रिफ्यूज़ हो गया। क्या आपको अब भी चाहिए? मैं दोबारा प्रयास करवा सकता हूँ, या चाहें तो वापस करवा दूँ।",
    ta: "வணக்கம் {name}, உங்கள் {brand} ஆர்டர் {awb} டெலிவரியில் மறுக்கப்பட்டது. இன்னும் வேண்டுமா? மீண்டும் முயற்சி செய்யலாம், அல்லது வேண்டாம் என்றால் திருப்பி அனுப்பலாம்.",
  },
  greet_cod: {
    en: "Hi {name}, the courier could not collect Rs {amount} in cash for your {brand} order {awb}. You can pay online instead - shall I send a secure payment link?",
    hinglish: "Namaste {name}, courier aapke {brand} order {awb} ke Rs {amount} cash nahi le paya. Aap online pay kar sakte hain - kya main secure payment link bhej doon?",
    hi: "नमस्ते {name}, कूरियर आपके {brand} ऑर्डर {awb} के Rs {amount} नकद नहीं ले पाया। आप ऑनलाइन भुगतान कर सकते हैं - क्या मैं सुरक्षित पेमेंट लिंक भेज दूँ?",
    ta: "வணக்கம் {name}, உங்கள் {brand} ஆர்டர் {awb} க்கான Rs {amount} பணத்தை கூரியர் வாங்க முடியவில்லை. ஆன்லைனில் செலுத்தலாம் - பாதுகாப்பான பேமெண்ட் லிங்க் அனுப்பலாமா?",
  },
  ask_slot: {
    en: "Which time works - morning, afternoon or evening?",
    hinglish: "Kaunsa time theek rahega - subah, dopahar ya shaam?",
    hi: "कौन सा समय ठीक रहेगा - सुबह, दोपहर या शाम?",
    ta: "எந்த நேரம் வசதி - காலை, மதியம் அல்லது மாலை?",
  },
  ask_date: {
    en: "Which day works - {d1} or {d2}?",
    hinglish: "Kaunsa din theek rahega - {d1} ya {d2}?",
    hi: "कौन सा दिन ठीक रहेगा - {d1} या {d2}?",
    ta: "எந்த நாள் வசதி - {d1} அல்லது {d2}?",
  },
  ask_pincode: {
    en: "Thanks. What is the 6-digit pincode?",
    hinglish: "Dhanyavaad. 6 digit ka pincode kya hai?",
    hi: "धन्यवाद। 6 अंकों का पिनकोड क्या है?",
    ta: "நன்றி. 6 இலக்க பின்கோடு என்ன?",
  },
  confirm_reattempt: {
    en: "Just to confirm: delivery on {date} ({weekday}), {slot}. Shall I book it?",
    hinglish: "Confirm kar lein: {date} ({weekday}), {slot} ko delivery. Book kar doon?",
    hi: "पुष्टि कर लें: {date} ({weekday}), {slot} को डिलीवरी। बुक कर दूँ?",
    ta: "உறுதி செய்யலாமா: {date} ({weekday}) அன்று {slot} டெலிவரி. பதிவு செய்யலாமா?",
  },
  confirm_address: {
    en: "Please confirm the corrected address: {line1}, landmark {landmark}, pincode {pincode}. Is that right?",
    hinglish: "Sahi address confirm kar dijiye: {line1}, landmark {landmark}, pincode {pincode}. Theek hai?",
    hi: "सही पता बता दीजिए: {line1}, लैंडमार्क {landmark}, पिनकोड {pincode}. ठीक है?",
    ta: "சரியான முகவரியை உறுதி செய்யுங்கள்: {line1}, அடையாளம் {landmark}, பின்கோடு {pincode}. சரியா?",
  },
  confirm_rto: {
    en: "Understood. I will mark the order for return - there is no charge to you. Shall I confirm that?",
    hinglish: "Samajh gaya. Main order return ke liye mark kar doonga - aap par koi charge nahi. Confirm kar doon?",
    hi: "समझ गया। मैं ऑर्डर वापसी के लिए मार्क कर दूँगा - आप पर कोई शुल्क नहीं। पुष्टि कर दूँ?",
    ta: "புரிந்தது. ஆர்டரை திருப்பி அனுப்ப குறிக்கிறேன் - உங்களுக்கு கட்டணம் இல்லை. உறுதி செய்யலாமா?",
  },
  confirm_prepaid: {
    en: "Shall I send the payment link for Rs {amount}?",
    hinglish: "Rs {amount} ke liye payment link bhej doon?",
    hi: "Rs {amount} के लिए पेमेंट लिंक भेज दूँ?",
    ta: "Rs {amount} க்கான பேமெண்ட் லிங்க் அனுப்பலாமா?",
  },
  booked: {
    en: "Done. Your {brand} order will be delivered on {date}, {slot}. You will get a message before the courier arrives.",
    hinglish: "Ho gaya. Aapka {brand} order {date}, {slot} ko deliver hoga. Courier aane se pehle message aa jayega.",
    hi: "हो गया। आपका {brand} ऑर्डर {date}, {slot} को डिलीवर होगा। कूरियर आने से पहले संदेश आ जाएगा।",
    ta: "முடிந்தது. உங்கள் {brand} ஆர்டர் {date} அன்று {slot} டெலிவரி ஆகும். கூரியர் வருவதற்கு முன் செய்தி வரும்.",
  },
  address_saved: {
    en: "Address updated. The courier will try again on {date}, {slot}.",
    hinglish: "Address update ho gaya. Courier {date}, {slot} ko dobara try karega.",
    hi: "पता अपडेट हो गया। कूरियर {date}, {slot} को दोबारा प्रयास करेगा।",
    ta: "முகவரி புதுப்பிக்கப்பட்டது. கூரியர் {date} அன்று {slot} மீண்டும் முயற்சிப்பார்.",
  },
  invalid_pincode: {
    en: "That pincode looks incomplete - it should be 6 digits. Could you check and send it again?",
    hinglish: "Pincode adhoora lag raha hai - 6 digit ka hona chahiye. Check karke dobara bhej dijiye?",
    hi: "पिनकोड अधूरा लग रहा है - 6 अंकों का होना चाहिए। जाँच कर दोबारा भेज दीजिए?",
    ta: "பின்கோடு முழுமையில்லை - 6 இலக்கமாக இருக்க வேண்டும். சரிபார்த்து மீண்டும் அனுப்புங்கள்.",
  },
  unserviceable: {
    en: "We do not deliver to pincode {pincode} yet. Could you share a nearby pincode we can deliver to?",
    hinglish: "Hum abhi pincode {pincode} par deliver nahi karte. Paas ka koi pincode bata dijiye jahan deliver kar sakein?",
    hi: "हम अभी पिनकोड {pincode} पर डिलीवर नहीं करते। पास का कोई पिनकोड बता दीजिए जहाँ डिलीवर कर सकें?",
    ta: "நாங்கள் இப்போது பின்கோடு {pincode} க்கு டெலிவரி செய்யவில்லை. அருகிலுள்ள பின்கோடு சொல்லுங்கள்.",
  },
  rto_done: {
    en: "Done. The order is marked for return and there is nothing more you need to do.",
    hinglish: "Ho gaya. Order return ke liye mark ho gaya, aapko kuch aur nahi karna.",
    hi: "हो गया। ऑर्डर वापसी के लिए मार्क हो गया, आपको कुछ और नहीं करना है।",
    ta: "முடிந்தது. ஆர்டர் திருப்பி அனுப்ப குறிக்கப்பட்டது, உங்களுக்கு வேறு எதுவும் செய்ய வேண்டியதில்லை.",
  },
  prepaid_sent: {
    en: "Here is your secure payment link:\n{link}\nOnce paid, the courier will retry on {date}, {slot}.",
    hinglish: "Yeh aapka secure payment link:\n{link}\nPayment ke baad courier {date}, {slot} ko dobara aayega.",
    hi: "यह आपका सुरक्षित पेमेंट लिंक है:\n{link}\nभुगतान के बाद कूरियर {date}, {slot} को दोबारा आएगा।",
    ta: "இது உங்கள் பாதுகாப்பான பேமெண்ட் லிங்க்:\n{link}\nபணம் செலுத்திய பிறகு கூரியர் {date}, {slot} அன்று மீண்டும் வருவார்.",
  },
  optout_ack: {
    en: "You are opted out. We will not message you again about this order.",
    hinglish: "Aap opt out ho gaye. Is order ke baare mein hum dobara message nahi karenge.",
    hi: "आप ऑप्ट आउट हो गए। इस ऑर्डर के बारे में हम दोबारा संदेश नहीं भेजेंगे।",
    ta: "நீங்கள் விலகிவிட்டீர்கள். இந்த ஆர்டர் பற்றி மீண்டும் செய்தி அனுப்ப மாட்டோம்.",
  },
  abuse_close: {
    en: "I understand, and I am sorry for the trouble. I will stop here and our team will follow up if needed.",
    hinglish: "Samajh sakta hoon, pareshani ke liye maaf kijiye. Main yahin rok raha hoon, zaroorat pade to hamari team contact karegi.",
    hi: "मैं समझ सकता हूँ, परेशानी के लिए क्षमा कीजिए। मैं यहीं रोक रहा हूँ, ज़रूरत पड़े तो हमारी टीम संपर्क करेगी।",
    ta: "புரிகிறது, சிரமத்திற்கு மன்னிக்கவும். இங்கே நிறுத்துகிறேன், தேவைப்பட்டால் எங்கள் குழு தொடர்பு கொள்ளும்.",
  },
  off_topic: {
    en: "I can only help with your {brand} delivery. Would you like me to arrange another attempt?",
    hinglish: "Main sirf aapke {brand} delivery mein madad kar sakta hoon. Dobara attempt karwa doon?",
    hi: "मैं केवल आपके {brand} डिलीवरी में मदद कर सकता हूँ। दोबारा प्रयास करवा दूँ?",
    ta: "நான் உங்கள் {brand} டெலிவரியில் மட்டுமே உதவ முடியும். மீண்டும் முயற்சி செய்யலாமா?",
  },
  no_promise: {
    en: "I am not able to offer a discount or a refund, sorry. I can arrange another delivery attempt, or a return - which would you prefer?",
    hinglish: "Main discount ya refund nahi de sakta, maaf kijiye. Main dobara delivery attempt karwa sakta hoon, ya return - aap kya chahenge?",
    hi: "मैं छूट या रिफंड नहीं दे सकता, क्षमा कीजिए। मैं दोबारा डिलीवरी का प्रयास करवा सकता हूँ, या वापसी - आप क्या चाहेंगे?",
    ta: "தள்ளுபடி அல்லது பணத்திருப்பம் வழங்க முடியாது, மன்னிக்கவும். மீண்டும் டெலிவரி முயற்சி அல்லது திருப்பி அனுப்புதல் - எது வேண்டும்?",
  },
  reminder: {
    en: "Just a reminder about your {brand} order {awb}. Reply with a day and time and I will book it, or reply STOP to opt out.",
    hinglish: "Aapke {brand} order {awb} ka reminder. Din aur time bata dijiye, main book kar doonga - ya STOP likh kar opt out kar sakte hain.",
    hi: "आपके {brand} ऑर्डर {awb} का रिमाइंडर। दिन और समय बता दीजिए, मैं बुक कर दूँगा - या STOP लिखकर ऑप्ट आउट कर सकते हैं।",
    ta: "உங்கள் {brand} ஆர்டர் {awb} நினைவூட்டல். நாள் மற்றும் நேரம் சொல்லுங்கள், பதிவு செய்கிறேன் - அல்லது STOP என்று அனுப்பி விலகலாம்.",
  },
  not_understood: {
    en: "Sorry, I did not get that. Would you like another delivery attempt? If yes, tell me the day and time.",
    hinglish: "Maaf kijiye, samajh nahi aaya. Dobara delivery karwa lein? Haan to din aur time bata dijiye.",
    hi: "क्षमा कीजिए, समझ नहीं आया। दोबारा डिलीवरी करवा लें? हाँ तो दिन और समय बता दीजिए।",
    ta: "மன்னிக்கவும், புரியவில்லை. மீண்டும் டெலிவரி வேண்டுமா? ஆம் எனில் நாள் மற்றும் நேரம் சொல்லுங்கள்.",
  },
  no_days_left: {
    en: "The delivery window is closed for today. Our team will call you to arrange the next attempt.",
    hinglish: "Aaj ke liye delivery window band ho gaya. Hamari team next attempt ke liye call karegi.",
    hi: "आज के लिए डिलीवरी विंडो बंद हो गई। हमारी टीम अगले प्रयास के लिए कॉल करेगी।",
    ta: "இன்றைய டெலிவரி நேரம் முடிந்தது. அடுத்த முயற்சிக்கு எங்கள் குழு அழைக்கும்.",
  },
};

export function t(lang: Lang, key: MessageKey, params: Record<string, string | number> = {}): string {
  const template = M[key][lang] ?? M[key].en;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params[name] !== undefined ? String(params[name]) : match,
  );
}

export const messageKeys = Object.keys(M) as MessageKey[];
