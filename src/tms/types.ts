export type ReasonCode =
  | "CUSTOMER_NOT_REACHABLE"
  | "ADDRESS_ISSUE"
  | "FUTURE_DELIVERY_REQUESTED"
  | "CUSTOMER_REFUSED"
  | "COD_NOT_READY";

export type Slot = "morning" | "afternoon" | "evening";

export interface NdrCustomer {
  name: string;
  phone: string;
  preferred_language: string | null;
}

export interface NdrAddress {
  line1: string;
  city: string;
  pincode: string;
  landmark?: string;
}

export interface NdrItem {
  sku: string;
  name: string;
  qty: number;
}

export interface NdrEvent {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: ReasonCode;
  courier_remark: string;
  attempt_no: number;
  attempted_at: string;
  payment_mode: string;
  cod_amount: number;
  customer: NdrCustomer;
  address: NdrAddress;
  items: NdrItem[];
  status?: string;
}

export interface TimelineEvent {
  at: string;
  event: string;
  detail?: string;
}

export interface Shipment {
  awb: string;
  brand: string;
  status: string;
  payment_mode: string;
  cod_amount: number;
  address: NdrAddress;
  next_attempt: { date: string; slot: Slot } | null;
  opted_out: boolean;
  payment_link?: string | null;
  timeline: TimelineEvent[];
}

export interface PincodeInfo {
  pincode: string;
  valid: boolean;
  serviceable: boolean;
}

/** An error the TMS itself returned (4xx). Not retried. */
export class TmsApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "TmsApiError";
    this.status = status;
    this.code = code;
  }
}

/** The TMS could not be reached or kept failing (5xx / network). Retried, then reconciled. */
export class TmsUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TmsUnavailableError";
  }
}
