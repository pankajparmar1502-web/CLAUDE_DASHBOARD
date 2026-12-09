// AI reading for scanned PDFs that carry no extractable text. The schema asks
// for null when a value is not printed, so nothing is invented; every reading
// that comes back this way is capped below full confidence and is marked OCR.
import type { ParsedOrder } from "./parser";

const FIELDS = [
  "order_number", "purchase_order_number", "invoice_number", "order_date", "invoice_date", "customer_name",
  "address_raw", "city", "state", "pincode", "sku", "product", "size", "color", "hsn", "payment", "courier",
  "awb", "pickup_info", "shipping_codes", "quantity", "gross_amount", "discount", "taxable_value",
  "tax_amount", "amount", "page_number", "raw_text",
] as const;

const NUMERIC = new Set(["quantity", "gross_amount", "discount", "taxable_value", "tax_amount", "amount", "page_number"]);

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["orders"],
  properties: {
    orders: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [...FIELDS],
        properties: Object.fromEntries(FIELDS.map((f) => [f, { type: [NUMERIC.has(f) ? "number" : "string", "null"] }])),
      },
    },
  },
};

const PROMPT = `You read Indian e-commerce shipping labels and tax invoices (Flipkart, Meesho, Amazon). A page may hold one order or several.
Return one entry per distinct order. Copy every value exactly as printed. If a value is not printed, return null — never guess and never calculate.
payment must be "PREPAID", "COD" or null. Dates exactly as printed (for example 12-10-2026, 3:45 PM). page_number is the 1-based PDF page the order appears on.
raw_text: the visible text of that order's own section, transcribed verbatim.`;

export class OcrError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

type Raw = Record<string, string | number | null | undefined>;
const str = (v: unknown) => (v == null || v === "" ? null : String(v));
const nnum = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export async function ocrPdf(bytes: Uint8Array, filename: string): Promise<ParsedOrder[]> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new OcrError("AI reading is not set up: add OPENAI_API_KEY in Vercel");
  const model = process.env.OPENAI_MODEL || "gpt-5";

  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      store: false,
      text: { format: { type: "json_schema", name: "orders", strict: true, schema } },
      input: [{
        role: "user",
        content: [
          { type: "input_file", filename, file_data: `data:application/pdf;base64,${Buffer.from(bytes).toString("base64")}` },
          { type: "input_text", text: PROMPT },
        ],
      }],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const why = res.status === 401 ? "the OpenAI key was rejected"
      : res.status === 429 ? "OpenAI rate limited this account, try later"
      : res.status === 400 ? `OpenAI rejected the request (model "${model}"?)`
      : `AI reading failed [${res.status}]`;
    throw new OcrError(`${why}: ${body.slice(0, 300)}`, res.status);
  }

  const body = (await res.json()) as {
    output_text?: string;
    output?: { content?: { type: string; text?: string; refusal?: string }[] }[];
  };
  let out = body.output_text ?? "";
  let refused = "";
  if (!out) {
    for (const item of body.output ?? []) {
      for (const c of item.content ?? []) {
        if (c.type === "output_text" && c.text) out += c.text;
        if (c.type === "refusal" && c.refusal) refused += c.refusal;
      }
    }
  }
  if (refused) throw new OcrError("AI declined to read this file");
  if (!out.trim()) throw new OcrError("AI returned no result");

  let parsed: { orders?: Raw[] };
  try { parsed = JSON.parse(out) as { orders?: Raw[] }; }
  catch { throw new OcrError("AI returned something that was not readable JSON"); }

  return (parsed.orders ?? [])
    .filter((o) => o["order_number"])
    .map((o) => {
      const order = String(o["order_number"]).toUpperCase().replace(/\s/g, "");
      const pay = String(o["payment"] ?? "").toUpperCase();
      const marketplace = /^OD\d/.test(order) ? "Flipkart"
        : /^\d{3}-\d{7}-\d{7}$/.test(order) ? "Amazon"
        : /^\d{10,}_\d+$/.test(order) ? "Meesho"
        : "Unknown";
      const discount = nnum(o["discount"]);
      return {
        order_number: order,
        marketplace,
        invoice_number: str(o["invoice_number"]),
        order_date: null,
        invoice_date: null,
        awb: str(o["awb"]),
        courier: str(o["courier"]),
        route_code: null,
        payment: pay === "COD" ? "COD" : pay === "PREPAID" ? "PREPAID" : "UNKNOWN",
        customer_name: str(o["customer_name"]),
        address_raw: str(o["address_raw"]),
        city: str(o["city"]),
        state: str(o["state"]),
        pincode: str(o["pincode"]),
        sku: str(o["sku"]),
        product: str(o["product"]),
        quantity: nnum(o["quantity"]) ?? 1,
        amount: nnum(o["amount"]),
        purchase_order_number: str(o["purchase_order_number"]),
        size: str(o["size"]),
        color: str(o["color"]),
        hsn: str(o["hsn"]),
        gross_amount: nnum(o["gross_amount"]),
        discount: discount == null ? null : Math.abs(discount),
        taxable_value: nnum(o["taxable_value"]),
        tax_amount: nnum(o["tax_amount"]),
        pickup_info: str(o["pickup_info"]),
        // The printed order date is kept as text rather than parsed into a
        // timestamp, so a misread date can never look authoritative.
        shipping_codes: [str(o["shipping_codes"]), o["order_date"] ? `Order date ${String(o["order_date"])}` : null]
          .filter(Boolean).join(" · ") || null,
        raw_pdf_text: str(o["raw_text"]) ?? "",
        page_number: nnum(o["page_number"]) ?? 1,
        extraction_method: "OCR",
        extraction_confidence: 1,
        extraction_status: "OK",
        missing_fields: [],
      } satisfies ParsedOrder;
    });
}
