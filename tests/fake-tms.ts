import type { Shipment, Slot } from "../src/tms/types.ts";

interface FakeShipment extends Shipment {
  idempotency: Set<string>;
}

export interface FakeOptions {
  /** Lose the response to the next write after applying it (the sandbox does this). */
  loseNextWriteResponse?: boolean;
  /** Return 500 for the next N reads. */
  failNextReads?: number;
  pincodes?: Record<string, boolean>;
}

/**
 * In-memory TMS with the sandbox's nastier habits: it can apply a write and
 * still fail the response, fail reads, and reject unserved pincodes.
 */
export class FakeTms {
  shipments = new Map<string, FakeShipment>();
  calls: { method: string; path: string; idempotencyKey?: string }[] = [];
  options: FakeOptions;
  requestCount = 0;
  private counter = 0;

  constructor(options: FakeOptions = {}) {
    this.options = options;
  }

  seed(input: { awb: string; brand?: string; reason?: string; cod?: number; pincode?: string; city?: string }): FakeShipment {
    const shipment: FakeShipment = {
      awb: input.awb,
      brand: input.brand ?? "Wakefit",
      status: "NDR",
      payment_mode: "COD",
      cod_amount: input.cod ?? 499,
      address: { line1: "108, Civil Lines", city: input.city ?? "Mumbai", pincode: input.pincode ?? "400013" },
      next_attempt: null,
      opted_out: false,
      payment_link: null,
      timeline: [{ at: new Date().toISOString(), event: "DELIVERY_FAILED", detail: input.reason ?? "CUSTOMER_NOT_REACHABLE" }],
      idempotency: new Set(),
    };
    this.shipments.set(input.awb, shipment);
    return shipment;
  }

  async listNdr(params: { awb?: string } = {}) {
    this.requestCount++;
    const rows = [...this.shipments.values()]
      .filter((s) => !params.awb || s.awb === params.awb)
      .map((s) => ({
        ndr_id: `NDR-${s.awb}`,
        awb: s.awb,
        brand: s.brand,
        reason_code: s.timeline[0]?.detail ?? "CUSTOMER_NOT_REACHABLE",
        courier_remark: "Phone switched off",
        attempt_no: 1,
        attempted_at: new Date().toISOString(),
        payment_mode: s.payment_mode,
        cod_amount: s.cod_amount,
        customer: { name: "Test Customer", phone: "9000000000", preferred_language: null },
        address: s.address,
        items: [{ sku: "SKU1", name: "Kurta", qty: 1 }],
      }));
    return { data: rows, page: 1, per_page: 50, total: rows.length, next_page: null };
  }

  async getShipment(awb: string): Promise<Shipment> {
    this.requestCount++;
    if (this.options.failNextReads && this.options.failNextReads > 0) {
      this.options.failNextReads--;
      throw Object.assign(new Error("Upstream timeout"), { status: 500 });
    }
    const shipment = this.shipments.get(awb);
    if (!shipment) throw Object.assign(new Error("not found"), { status: 404 });
    return shipment;
  }

  async getPincode(pincode: string) {
    this.requestCount++;
    return { pincode, valid: /^\d{6}$/.test(pincode), serviceable: this.options.pincodes?.[pincode] ?? true };
  }

  async createSandboxNdr(input: { reason_code: string; language?: string; customer_name?: string }) {
    const awb = `DLVFAKE${++this.counter}`;
    this.seed({ awb, reason: input.reason_code });
    return { ndr_id: `NDR-${awb}`, awb, brand: "Wakefit", reason_code: input.reason_code } as never;
  }

  async scheduleReattempt(awb: string, input: { date: string; slot: Slot; note?: string }, key: string) {
    return this.write(awb, key, (shipment) => {
      shipment.status = "REATTEMPT_SCHEDULED";
      shipment.next_attempt = { date: input.date, slot: input.slot };
      shipment.timeline.push({ at: new Date().toISOString(), event: "REATTEMPT_SCHEDULED", detail: `${input.date} ${input.slot}: ${input.note ?? ""}` });
    });
  }

  async updateAddress(awb: string, input: { line1: string; landmark?: string; city: string; pincode: string }, key: string) {
    return this.write(awb, key, (shipment) => {
      shipment.address = { line1: input.line1, landmark: input.landmark, city: input.city, pincode: input.pincode };
      shipment.timeline.push({ at: new Date().toISOString(), event: "ADDRESS_UPDATED", detail: `${input.line1}, ${input.pincode}` });
    });
  }

  async setPrepaid(awb: string, key: string) {
    return this.write(awb, key, (shipment) => {
      shipment.payment_mode = "PREPAID_PENDING";
      shipment.payment_link = `https://pay.dellivery.example/${awb}`;
      shipment.timeline.push({ at: new Date().toISOString(), event: "PAYMENT_LINK_SENT", detail: shipment.payment_link });
    });
  }

  async markRto(awb: string, reason: string, key: string) {
    return this.write(awb, key, (shipment) => {
      shipment.status = "RTO_CONFIRMED";
      shipment.timeline.push({ at: new Date().toISOString(), event: "RTO_CONFIRMED", detail: reason });
    });
  }

  async optOut(awb: string, key: string) {
    return this.write(awb, key, (shipment) => {
      shipment.opted_out = true;
      shipment.timeline.push({ at: new Date().toISOString(), event: "CUSTOMER_OPTED_OUT", detail: "opt-out" });
    });
  }

  private async write(awb: string, key: string, apply: (shipment: FakeShipment) => void): Promise<Shipment> {
    this.requestCount++;
    this.calls.push({ method: "POST", path: `/v1/shipments/${awb}`, idempotencyKey: key });
    const shipment = this.shipments.get(awb);
    if (!shipment) throw Object.assign(new Error("not found"), { status: 404 });
    if (shipment.idempotency.has(key)) return shipment;
    shipment.idempotency.add(key);
    apply(shipment);
    if (this.options.loseNextWriteResponse) {
      this.options.loseNextWriteResponse = false;
      throw Object.assign(new Error("Upstream timeout"), { status: 500 });
    }
    return shipment;
  }
}
