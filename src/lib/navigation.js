import { PAGE_MODULE } from "./permissions.js";
import { PAGE_TENANT_MODULE } from "./tenantCatalog.js";

// The day-to-day menu. Anything else stays behind a setting, a brand switch,
// or a record (a lead, a customer, a job).
export const PRIMARY_NAV = [
  { name: "Home", page: "Dashboard", module: "dashboard" },
  { name: "Leads", page: "CRM", module: "crm", tenant: "crm" },
  { name: "Customers", page: "Clients", module: "crm", tenant: "crm" },
  { name: "Estimates", page: "Estimates", module: "estimates", tenant: "estimating" },
  { name: "Jobs", page: "Projects", module: "projects", tenant: "projects" },
  { name: "Money", page: "Payments", module: "payments", also: ["finance", "reports"], tenant: "invoicing" },
  { name: "Messages", page: "Automations", module: "automations", tenant: "messaging" },
  { name: "Settings", page: "Settings", module: "settings" },
];

// Shown only when that workspace's plan includes them and the person's role
// can open them. Operations is separate: it follows the selected brand.
export const EXTRA_NAV = [
  { name: "Builder Portal", page: "Builder", module: "builder_portal", tenant: "builder" },
  { name: "Subcontractor Portal", page: "BuilderPortal", module: "subcontractors", tenant: "subcontractors" },
];

// Old addresses keep working. Nothing here deletes a record.
export const LEGACY_REDIRECTS = {
  "/Pipeline": "/CRM",
  "/CRMContacts": "/Clients",
  "/CRMCompanies": "/Clients?tab=businesses",
  "/CRMActivities": "/CRM",
  "/CRMDashboard": "/CRM?tab=sales",
  "/SalesDashboard": "/CRM?tab=sales",
  "/FinanceDashboard": "/Payments?tab=jobcost",
  "/WIPReport": "/Payments?tab=jobcost",
  "/Reports": "/Payments?tab=reports",
  "/MaterialLibrary": "/Estimates?tab=pricebook",
  "/WorkplaceItems": "/Estimates?tab=pricebook",
  "/OperationsDashboard": "/",
  "/Municipalities": "/Settings?tab=municipalities",
  "/Company": "/Settings?tab=brands",
  "/ProjectManagerDashboard": "/Builder",
};

export function redirectFor(pathname) {
  const path = String(pathname || "").replace(/\/$/, "") || "/";
  const key = Object.keys(LEGACY_REDIRECTS).find((item) => item.toLowerCase() === path.toLowerCase());
  return key ? LEGACY_REDIRECTS[key] : null;
}

// One check for the plan and the role. A missing tenant module means the
// page is not plan-gated. modulesKnown false (the modules table is not
// loaded yet) does not hide the page, so an existing workspace is not
// locked out before that table exists.
export function pageAllowed({ page, can, moduleEnabled, modulesKnown = true }) {
  const tenant = PAGE_TENANT_MODULE[page];
  if (tenant && modulesKnown && moduleEnabled && !moduleEnabled(tenant)) return false;
  const roleModule = PAGE_MODULE[page];
  if (roleModule && can && !can(roleModule)) return false;
  return true;
}

export function navItemAllowed(item, access) {
  const { can, moduleEnabled, modulesKnown = true, permissionsLoading = false } = access;
  if (item.tenant && modulesKnown && moduleEnabled && !moduleEnabled(item.tenant)) return false;
  if (permissionsLoading) return true;
  const keys = [item.module, ...(item.also || [])].filter(Boolean);
  if (!keys.length) return true;
  if (!can) return false;
  return keys.some((key) => can(key));
}

export function jobUsesSelections(project, hasSavedSelections = false) {
  if (hasSavedSelections) return true;
  const type = String(project?.project_type || "").toLowerCase();
  return type.includes("pool") || type.includes("spa");
}
