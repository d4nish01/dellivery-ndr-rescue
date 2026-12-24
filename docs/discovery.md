# Discovery note: how the NDR desk actually runs

Two pages, from the kick-off call with Ritu Malhotra (Head of Last-Mile Ops), Karan (TMS) and Fatima (NDR desk lead), plus the client brief and the sandbox.

## How it works today

Forty people in a Gurugram office work a spreadsheet of failed cash-on-delivery shipments and call customers one by one. They reach about 35% of them. By the time they do, the courier has usually marked the parcel for return. Each parcel that comes back costs the brand ₹150-200 in two-way freight, and brands are leaving Dellivery over the return rate. Around 18% of COD shipments fail on the first attempt.

Four things came out of the call that a tidy process diagram would have hidden.

**The webhook lies.** Karan was direct about this: the TMS emits NDR events over a webhook and drops some of them. Polling is the real feed. I treat the webhook as a hint and poll anyway.

**The write path is the dangerous part.** Last quarter a vendor retried a reschedule and the courier got the same shipment twice in his run. Karan's rule is simple: send an `Idempotency-Key` and the TMS dedupes, don't send one and it doesn't. Couriers are penalised for double bookings, so a wrong write is worse than a missed one. That single sentence decided how I built the client.

**The desk is judged on money, not messages.** Ritu wants cost per rescued shipment on one screen, and above ₹10 she needs a story for finance. The pilot targets are RTO rate from 31% to under 24%, re-attempt success above 70%, and median resolution under two hours.

**Nobody trusts a promise.** A desk agent once offered 10% off to save a return and the brand billed Dellivery for it. Refunds, discounts and free delivery are prohibitions, not preferences.

## What the customers are like

Half the customers in the north reply in Hinglish in Roman script. Tamil Nadu customers mostly reply in Tamil script. Older customers in UP and Bihar write in Devanagari. A reply in the wrong script reads as a bot, so I detect language per message rather than per customer.

People are angry, and some are abusive. Fatima's team ends those conversations politely, without arguing and without escalating.

"I never ordered this" is not always a lie. Sometimes a brother ordered it. If the customer insists, the desk marks the parcel for return instead of arguing, and so does the agent.

A wrong address almost always means a wrong pincode. Fatima wants the house number, a landmark and the pincode. Karan added that the TMS rejects pincodes the network does not serve, and there is an endpoint to check before writing.

COD failures are often a cash problem rather than a refusal. The fix is to move the shipment to prepaid and send the payment link the TMS generates.

Silence is common. One reminder, then back to the desk. Nobody gets spammed.

STOP is legal, not a preference. If a customer says STOP, the opt-out endpoint is called and that customer is never messaged again.

## Constraints that shaped the build

| Constraint | Where it came from | What I did |
| --- | --- | --- |
| No customer phone numbers or addresses in third-party AI logs | Legal, via Fatima | PII is masked before anything leaves the process: names, phones and addresses are scrubbed in prompts and logs. The address a customer types is parsed locally and never sent to a model. |
| Never double-book a re-attempt | Karan | The idempotency key comes from the shipment, the action and the decision, never from the attempt. A retry after a lost response reuses the key. A different decision gets a new one. Failed writes are reconciled against the live shipment before any retry. |
| No refund, discount or free-delivery promises | Ritu | Blocked in code on every outbound message. A blocked message is replaced with the approved refusal. |
| STOP means stop | Karan, legal | Checked before any playbook step, calls the opt-out endpoint, sends exactly one confirmation, closes. |
| One reminder, then the desk | Ritu | A reminder job sends at most one. The next tick hands the conversation to ops. |
| The TMS is slow and flaky | Karan | Reads retry with jitter, 429s honour `Retry-After`, the client stays under the rate limit, and the console degrades instead of erroring. |

## What I deliberately left out

No promises past the live window. The agent only offers dates the TMS will accept: today to three days ahead, never a Sunday. A customer who wants something later goes to the desk.

No arguing about whether an order is genuine. One confirmation, then return.

No unchecked model text reaching a customer. The playbook decides what is offered, and every reply passes the promise guard before it goes out.

## Open questions for the pilot

1. Does a corrected address count as a rescue if the customer then refuses the re-attempt? I count it, because the parcel is back in the courier's run.
2. Should the agent chase a customer who goes quiet after a successful booking? Not today. The booking is the outcome and the courier app carries the rest.
3. Which language should the first message use when the registered language is blank? I open in English and switch on the customer's first message, since the pack shows blank is common.
