import { isTurfBrand } from "../turf/constants.js";

// The Operations tab is a company view. "All companies" and an empty
// scope never show it. Other companies need the per-company switch.
// A company named Turf'n Texas shows it before migration 067 is applied,
// and only while that company is the one selected. The id comes from the
// company record loaded for the sidebar.
export function showOperationsNav({ companyId, companyName, enabled, columnsReady, turfModulesOn }) {
  if (!companyId || companyId === "all" || companyId === "none") return false;
  if (enabled === true) return true;
  if (isTurfBrand({ name: companyName }) && columnsReady === false && turfModulesOn) return true;
  return false;
}

// That company keeps the turf tables. Every other company uses the
// generic distribution tables from migration 067.
export function operationsVariant(company) {
  return isTurfBrand(company) ? "turf" : "generic";
}

// Distribution is optional. For the turf company it stays available while the
// org distribution module is on, so its existing orders are not hidden by the
// generic switch. Other companies get the section only from their switch.
export function distributionSection({ company, companyName, operationsDistribution, distributionModule }) {
  if (isTurfBrand(company || { name: companyName })) return !!(distributionModule || operationsDistribution);
  return operationsDistribution === true;
}
