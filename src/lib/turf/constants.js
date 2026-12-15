// Tenant module keys reserved by migration 065. Install is the job board.
// Distribution is wholesale orders, the catalog, and deliveries.
export const INSTALL_MODULE = "install";
export const DISTRIBUTION_MODULE = "distribution";
export const TURF_COMPANY_NAME = "Turf'n Texas";

// The turf book is the company whose name is Turf'n Texas. The id comes from
// that company record, not from a constant, so another workspace cannot be
// routed into it by sharing an id.
export function isTurfBrand(company) {
  const name = String(company?.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return name === "turftexas" || name === "turfntexas";
}

// Blank invoice heading when the company has not saved turf settings yet.
// Names and addresses come from the company record.
export function settingsFromCompany(company) {
  return {
    company_id: company?.id || null,
    company_name: company?.invoice_company_name || company?.name || "",
    remit_name: company?.name || "",
    remit_address: company?.address || "",
    thank_you: "We appreciate your business. Please find your invoice details here. Feel free to contact us if you have any questions.",
    signature_name: "",
    tax_rate: DEFAULT_TAX_RATE,
    default_delivery: DEFAULT_DELIVERY,
  };
}

// The draft Midland order uses this id in the migration and in the preview.
export const EE_ORDER_ID = "a5f30000-0000-4000-8000-000000000001";

export const INSTALL_STAGES = [
  { key: "lead", label: "Lead" },
  { key: "bid_sent", label: "Bid sent" },
  { key: "approved", label: "Approved" },
  { key: "scheduled", label: "Scheduled" },
  { key: "installed", label: "Installed" },
  { key: "paid", label: "Paid" },
];

export const ORDER_STATUSES = [
  { key: "quote", label: "Quote" },
  { key: "ordered", label: "Ordered from supplier" },
  { key: "delivered", label: "Picked up / delivered" },
  { key: "invoiced", label: "Invoiced" },
  { key: "paid", label: "Paid" },
];

export const PURCHASE_STATUSES = [
  { key: "needed", label: "Needed" },
  { key: "ordered", label: "Ordered" },
  { key: "picked_up", label: "Picked up" },
  { key: "paid", label: "Paid" },
];

export const DEFAULT_TAX_RATE = 0.0825;
export const DEFAULT_DELIVERY = 400;

// Stage filter shared by the schedule and the unscheduled report.
// "paid" matches both tracks. The others belong to one track.
export const STAGE_FILTERS = [
  { key: "lead", label: "Lead", track: "install" },
  { key: "bid_sent", label: "Bid sent", track: "install" },
  { key: "approved", label: "Approved", track: "install" },
  { key: "scheduled", label: "Scheduled", track: "install" },
  { key: "installed", label: "Installed", track: "install" },
  { key: "quote", label: "Quote", track: "distribution" },
  { key: "ordered", label: "Ordered from supplier", track: "distribution" },
  { key: "delivered", label: "Picked up / delivered", track: "distribution" },
  { key: "invoiced", label: "Invoiced", track: "distribution" },
  { key: "paid", label: "Paid", track: "both" },
];

export function stageLabel(track, status) {
  const list = track === "distribution" ? ORDER_STATUSES : INSTALL_STAGES;
  return list.find((item) => item.key === status)?.label || status || "—";
}
