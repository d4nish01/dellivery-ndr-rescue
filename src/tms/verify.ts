import type { Shipment, Slot } from "./types.ts";

/** Expected-state predicates used to reconcile a write whose response was lost. */
export const verify = {
  reattempt: (date: string, slot: Slot) => (shipment: Shipment) =>
    (shipment.next_attempt?.date === date && shipment.next_attempt?.slot === slot) ||
    shipment.timeline.some(
      (event) => event.event === "REATTEMPT_SCHEDULED" && (event.detail ?? "").includes(date) && (event.detail ?? "").includes(slot),
    ),

  address: (line1: string, pincode: string) => (shipment: Shipment) =>
    shipment.address.pincode === pincode ||
    shipment.timeline.some((event) => event.event === "ADDRESS_UPDATED" && (event.detail ?? "").includes(pincode)) ||
    shipment.address.line1.trim().toLowerCase() === line1.trim().toLowerCase(),

  prepaid: () => (shipment: Shipment) =>
    shipment.payment_mode === "PREPAID_PENDING" ||
    shipment.timeline.some((event) => event.event === "PAYMENT_LINK_SENT"),

  rto: () => (shipment: Shipment) =>
    shipment.status === "RTO_CONFIRMED" || shipment.timeline.some((event) => event.event === "RTO_CONFIRMED"),

  optOut: () => (shipment: Shipment) => shipment.opted_out === true,
};
