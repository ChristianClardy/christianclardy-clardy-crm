import { useState, useEffect } from "react";

const STORAGE_KEY = "constructiq_selected_company_scope";
const EVENT_NAME = "company-scope-changed";

export function getSelectedCompanyScope() {
  if (typeof window === "undefined") return "all";
  return window.localStorage.getItem(STORAGE_KEY) || "all";
}

export function setSelectedCompanyScope(value) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, value || "all");
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: value || "all" }));
}

export function subscribeToCompanyScope(callback) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback(getSelectedCompanyScope());
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener("storage", handler);
  };
}

// Reusable read-side hook — call once per page, then filter whatever list(s)
// it loaded. Instant on scope switch (no refetch) since it just re-renders.
export function useCompanyScope() {
  const [scope, setScope] = useState(getSelectedCompanyScope());
  useEffect(() => subscribeToCompanyScope(setScope), []);
  return scope;
}

export function scopeFilter(list, scope, key = "company_id") {
  if (scope === "all" || !Array.isArray(list)) return list;
  return list.filter(item => item?.[key] === scope);
}

// "All companies" is the whole workspace. A chosen company shows only that
// company's rows. undefined means the item was never tied to a company:
// untagged "show" keeps that personal item, "hide" drops it. null means we
// looked and the company is blank or the link did not resolve, so it stays
// off a single company's Home.
export function visibleInCompanyScope(companyId, scope, untagged = "hide") {
  if (!scope || scope === "all") return true;
  if (companyId === undefined) return untagged === "show";
  if (companyId == null || companyId === "") return false;
  return companyId === scope;
}

// Todos point at a job or a customer. No link means the item is personal.
// A link we cannot resolve is not treated as personal.
export function linkedRecordCompanyId(record, { projects = {}, clients = {} } = {}) {
  if (record?.linked_project_id) {
    return Object.prototype.hasOwnProperty.call(projects, record.linked_project_id)
      ? projects[record.linked_project_id]
      : null;
  }
  if (record?.linked_client_id) {
    return Object.prototype.hasOwnProperty.call(clients, record.linked_client_id)
      ? clients[record.linked_client_id]
      : null;
  }
  return undefined;
}

const NOTIFICATION_TYPES = new Set(["lead", "project", "client", "estimate"]);

export function notificationCompanyId(item, maps = {}) {
  if (!item?.entity_id || !NOTIFICATION_TYPES.has(item.entity_type)) return null;
  const map = maps[item.entity_type] || {};
  return Object.prototype.hasOwnProperty.call(map, item.entity_id) ? map[item.entity_id] : null;
}