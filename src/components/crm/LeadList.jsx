import { useEffect, useMemo, useState, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { Link } from "react-router-dom";
import { formatDistanceToNowStrict, differenceInCalendarDays } from "date-fns";
import {
  Plus, Search, Phone, Mail, CalendarDays, UserRound,
  LayoutList, Columns3, Tag, Printer, MapPin, Clock, RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import LeadFormDialog from "@/components/crm/LeadFormDialog";
import LostReasonDialog from "@/components/crm/LostReasonDialog";
import DesignerAssignmentDialog from "@/components/crm/DesignerAssignmentDialog";
import ContractPriceDialog from "@/components/crm/ContractPriceDialog";
import { cn } from "@/lib/utils";
import { useCompanyScope, scopeFilter } from "@/lib/companyScope";
import { setLeadStatus, markLeadLost, reactivateLead, ensureContactForLead, assignDesignerAndSetInDesign, updateLeadDesigner } from "@/lib/leadConversion";
import { DEAD_LEAD_STATUSES, WON_STATUS, LEAD_STAGES, PROSPECT_THRESHOLD_STAGE, columnsForStages, usePipelineStages } from "@/lib/leadStages";

// ─── Column definitions ───────────────────────────────────────────────────────

const COLUMNS = [
  {
    key: "new",
    label: "New Lead",
    match: ["New Lead"],
    defaultStatus: "New Lead",
    color: "bg-slate-400",
    headerBg: "bg-slate-50",
    dropBg: "bg-slate-100",
  },
  {
    key: "contact_attempted",
    label: "Contact Attempted",
    match: ["Contact Attempted"],
    defaultStatus: "Contact Attempted",
    color: "bg-amber-400",
    headerBg: "bg-amber-50",
    dropBg: "bg-amber-100",
  },
  {
    key: "contacted",
    label: "Contacted",
    match: ["Contacted"],
    defaultStatus: "Contacted",
    color: "bg-blue-400",
    headerBg: "bg-blue-50",
    dropBg: "bg-blue-100",
  },
  {
    key: "appointment_scheduled",
    label: "Appointment Scheduled",
    match: ["Appointment Scheduled"],
    defaultStatus: "Appointment Scheduled",
    color: "bg-purple-400",
    headerBg: "bg-purple-50",
    dropBg: "bg-purple-100",
  },
  {
    key: "site_visit",
    label: "Site Visit Complete",
    match: ["Site Visit Complete"],
    defaultStatus: "Site Visit Complete",
    color: "bg-violet-400",
    headerBg: "bg-violet-50",
    dropBg: "bg-violet-100",
  },
  {
    key: "design_appointment",
    label: "Design Appointment Scheduled",
    match: ["Design Appointment Scheduled"],
    defaultStatus: "Design Appointment Scheduled",
    color: "bg-fuchsia-300",
    headerBg: "bg-fuchsia-50",
    dropBg: "bg-fuchsia-100",
  },
  {
    key: "design",
    label: "In Design",
    match: ["In Design"],
    defaultStatus: "In Design",
    color: "bg-fuchsia-400",
    headerBg: "bg-fuchsia-50",
    dropBg: "bg-fuchsia-100",
  },
  {
    key: "estimate",
    label: "Estimate In Progress",
    match: ["Estimate In Progress"],
    defaultStatus: "Estimate In Progress",
    color: "bg-indigo-400",
    headerBg: "bg-indigo-50",
    dropBg: "bg-indigo-100",
  },
  {
    key: "quote",
    label: "Quote and Design Delivered/Price Locked",
    match: ["Quote Delivered/Price Locked"],
    defaultStatus: "Quote Delivered/Price Locked",
    color: "bg-cyan-400",
    headerBg: "bg-cyan-50",
    dropBg: "bg-cyan-100",
  },
  {
    key: "in_financing",
    label: "In Financing",
    match: ["In Financing"],
    defaultStatus: "In Financing",
    color: "bg-teal-400",
    headerBg: "bg-teal-50",
    dropBg: "bg-teal-100",
  },
  {
    key: "negotiating",
    label: "Negotiating/Revising Scope",
    match: ["Negotiating/Revising Scope"],
    defaultStatus: "Negotiating/Revising Scope",
    color: "bg-yellow-400",
    headerBg: "bg-yellow-50",
    dropBg: "bg-yellow-100",
  },
  {
    key: "won",
    label: "Contract Signed/Deposit Collected (Won)",
    match: [WON_STATUS],
    defaultStatus: WON_STATUS,
    color: "bg-emerald-400",
    headerBg: "bg-emerald-50",
    dropBg: "bg-emerald-100",
  },
  {
    key: "lost",
    label: "Lost/No Decision",
    match: ["Lost/No Decision"],
    defaultStatus: "Lost/No Decision",
    color: "bg-rose-400",
    headerBg: "bg-rose-50",
    dropBg: "bg-rose-100",
  },
];

const statusStyles = {
  "New Lead":                                 "bg-slate-100 text-slate-700",
  "Contact Attempted":                        "bg-amber-100 text-amber-700",
  Contacted:                                  "bg-blue-100 text-blue-700",
  "Appointment Scheduled":                    "bg-purple-100 text-purple-700",
  "Site Visit Complete":                      "bg-violet-100 text-violet-700",
  "Design Appointment Scheduled":             "bg-fuchsia-50 text-fuchsia-600",
  "In Design":                                "bg-fuchsia-100 text-fuchsia-700",
  "Estimate In Progress":                     "bg-indigo-100 text-indigo-700",
  "Quote Delivered/Price Locked":              "bg-cyan-100 text-cyan-700",
  "In Financing":                              "bg-teal-100 text-teal-700",
  "Negotiating/Revising Scope":                "bg-yellow-100 text-yellow-700",
  "Contract Signed/Deposit Collected (Won)":   "bg-emerald-100 text-emerald-700",
  "Lost/No Decision":                          "bg-rose-100 text-rose-700",
};

const DEAD_STATUSES = DEAD_LEAD_STATUSES;

// ─── Print helpers ────────────────────────────────────────────────────────────

function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatMoney(value) {
  if (value === null || value === undefined || value === "") return "";
  return `$${Number(value).toLocaleString()}`;
}

// How long a lead has sat in its current pipeline stage. Falls back to
// created/updated date if status_changed_at isn't available yet (e.g. the
// 015_lead_status_changed_at migration hasn't been run against this DB).
function timeInStage(lead) {
  const since = lead.status_changed_at || lead.updated_date || lead.created_date;
  if (!since) return null;
  return formatDistanceToNowStrict(new Date(since));
}

// Number of full days in the current stage, used to color the badge by urgency.
function daysInStageCount(lead) {
  const since = lead.status_changed_at || lead.updated_date || lead.created_date;
  if (!since) return null;
  return differenceInCalendarDays(new Date(), new Date(since));
}

// Fresh leads start green, get yellow at 2 days, red at 5 days.
function stageAgeStyles(days) {
  if (days === null) return "";
  if (days >= 5) return "bg-red-100 text-red-700 ring-1 ring-red-200";
  if (days >= 2) return "bg-yellow-100 text-yellow-700 ring-1 ring-yellow-200";
  return "bg-green-100 text-green-700 ring-1 ring-green-200";
}

// Sum of estimated_budget across a set of leads — used for the per-section
// and grand totals in the print view.
function sumBudget(leads) {
  return leads.reduce((sum, lead) => sum + (Number(lead.estimated_budget) || 0), 0);
}

// Builds a print-ready HTML document for one or more stage groupings. Used
// both for printing a single stage (from the stage detail dialog) and the
// whole pipeline at once (from the toolbar "Print" button). Styled to echo
// the app's own look (slate/amber palette, rounded badges) rather than a
// bare browser table, and totals each section's estimated_budget plus a
// grand total across every section shown.
function buildPipelinePrintHtml(groups, subtitle) {
  const grandTotal = sumBudget(groups.flatMap((g) => g.leads));
  const totalLeadCount = groups.reduce((sum, g) => sum + g.leads.length, 0);

  const sections = groups.map(({ label, leads }) => {
    const sectionTotal = sumBudget(leads);
    const rows = leads.map((lead) => {
      // Lost/No Decision leads capture their reason + notes in separate
      // lost_reason / lost_reason_notes fields (set via LostReasonDialog),
      // not the general lead.notes field — fold them into the Notes column
      // here so they actually show up in the printed pipeline.
      const lostDetail = lead.status === "Lost/No Decision"
        ? [lead.lost_reason, lead.lost_reason_notes].filter(Boolean).join(" — ")
        : "";
      const notesText = [lead.notes, lostDetail].filter(Boolean).join(lead.notes && lostDetail ? " | " : "");
      return `
      <tr>
        <td>${escapeHtml(lead.full_name)}</td>
        <td><span class="status-pill">${escapeHtml(lead.status)}</span></td>
        <td>${escapeHtml(lead.phone)}</td>
        <td>${escapeHtml(lead.email)}</td>
        <td>${escapeHtml(lead.address)}</td>
        <td>${escapeHtml(lead.assigned_sales_rep)}</td>
        <td>${escapeHtml(lead.project_type)}</td>
        <td class="money">${formatMoney(lead.estimated_budget)}</td>
        <td>${escapeHtml(lead.follow_up_date)}</td>
        <td>${escapeHtml(lead.lead_source)}</td>
        <td>${escapeHtml(lead.next_action)}</td>
        <td>${escapeHtml(lead.project_description)}</td>
        <td>${escapeHtml(notesText)}</td>
      </tr>`;
    }).join("");

    return `
      <div class="section">
        <h2>
          <span>${escapeHtml(label)} <span class="count">(${leads.length})</span></span>
          <span class="section-total">${formatMoney(sectionTotal)}</span>
        </h2>
        ${leads.length
          ? `<table><thead><tr>
              <th>Name</th><th>Status</th><th>Phone</th><th>Email</th><th>Address</th>
              <th>Rep</th><th>Project Type</th><th>Budget</th><th>Follow-up</th>
              <th>Source</th><th>Next Action</th><th>Description</th><th>Notes</th>
            </tr></thead><tbody>${rows}</tbody>
            <tfoot><tr>
              <td colspan="7">Section Total</td>
              <td class="money">${formatMoney(sectionTotal)}</td>
              <td colspan="5"></td>
            </tr></tfoot></table>`
          : `<p class="empty">No leads in this stage.</p>`}
      </div>
    `;
  }).join("");

  return `<html><head><title>Pipeline${subtitle ? ` - ${escapeHtml(subtitle)}` : ""}</title>
    <style>
      * { box-sizing: border-box; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; font-size: 11px; color: #1e293b; margin: 24px; }
      .masthead { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; border: 1px solid #e2e8f0; border-radius: 16px; padding: 16px 20px; margin-bottom: 16px; }
      .eyebrow { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.18em; color: #b45309; margin: 0 0 2px; }
      h1 { font-size: 20px; margin: 0; color: #0f172a; font-weight: 700; }
      .meta { font-size: 11px; color: #64748b; margin-top: 4px; }
      .grand-total-box { text-align: right; border-radius: 12px; background: #ecfdf5; border: 1px solid #a7f3d0; padding: 10px 16px; min-width: 180px; }
      .grand-total-label { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; color: #047857; margin: 0 0 4px; }
      .grand-total-value { font-size: 22px; font-weight: 700; color: #065f46; margin: 0; }
      .grand-total-sub { font-size: 10px; color: #059669; margin: 2px 0 0; }
      .section { margin-bottom: 18px; }
      h2 { font-size: 13px; margin: 0 0 8px; color: #0f172a; border-bottom: 2px solid #0f172a; padding-bottom: 5px; display: flex; align-items: baseline; justify-content: space-between; }
      .count { font-weight: normal; color: #64748b; font-size: 11px; }
      .section-total { font-weight: 700; color: #047857; font-size: 12px; }
      table { border-collapse: collapse; width: 100%; margin-bottom: 4px; }
      th { background: #0f172a; color: #fff; padding: 5px 8px; text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: 0.05em; }
      td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
      td.money { font-weight: 600; color: #047857; white-space: nowrap; }
      .status-pill { display: inline-block; padding: 1px 7px; border-radius: 999px; background: #f1f5f9; color: #334155; font-size: 9px; font-weight: 600; white-space: nowrap; }
      tfoot td { border-top: 2px solid #0f172a; border-bottom: none; font-weight: 700; color: #0f172a; background: #f8fafc; }
      .empty { color: #94a3b8; font-style: italic; margin-bottom: 8px; }
      @media print { @page { size: landscape; margin: 1cm; } .section { page-break-inside: avoid; } h2 { page-break-after: avoid; } tr { page-break-inside: avoid; } }
    </style></head>
    <body>
      <div class="masthead">
        <div>
          <p class="eyebrow">CRM</p>
          <h1>Sales Pipeline</h1>
          <div class="meta">Printed ${escapeHtml(new Date().toLocaleString())}${subtitle ? ` · ${escapeHtml(subtitle)}` : ""}</div>
        </div>
        <div class="grand-total-box">
          <p class="grand-total-label">Total Value</p>
          <p class="grand-total-value">${formatMoney(grandTotal)}</p>
          <p class="grand-total-sub">across ${totalLeadCount} lead${totalLeadCount === 1 ? "" : "s"}</p>
        </div>
      </div>
      ${sections}
    </body></html>`;
}

function openPrintWindow(html) {
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 400);
}

// ─── Lead card (shared by both views) ────────────────────────────────────────

function LeadCard({ lead, draggable, onDragStart, onAssignDesigner, onReactivate }) {
  const canAssignDesigner = LEAD_STAGES.indexOf(lead.status) >= LEAD_STAGES.indexOf(PROSPECT_THRESHOLD_STAGE);
  return (
    <Link
      to={`/LeadDetail?id=${lead.id}`}
      draggable={draggable}
      onDragStart={draggable ? (e) => onDragStart(e, lead) : undefined}
      className={cn(
        "block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-all",
        "hover:shadow-md hover:border-slate-300",
        draggable && "cursor-grab active:cursor-grabbing active:opacity-60 active:scale-95"
      )}
      onClick={(e) => {
        // Prevent navigation if the user just finished a drag
        if (e.defaultPrevented) e.preventDefault();
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 text-sm font-semibold text-slate-900 leading-snug">{lead.full_name}</h3>
        <div className="flex w-[45%] shrink-0 flex-col items-end gap-1">
          <Badge
            className={cn(
              "w-full max-w-full whitespace-normal break-words text-center text-[10px] leading-tight",
              statusStyles[lead.status] || "bg-slate-100 text-slate-700"
            )}
          >
            {lead.status || "New Lead"}
          </Badge>
          {lead.is_prospect && (
            <Badge className="w-full max-w-full whitespace-normal break-words bg-amber-100 text-center text-[10px] leading-tight text-amber-700">
              Prospect
            </Badge>
          )}
        </div>
      </div>

      <div className="mt-1 flex items-center gap-2">
        {lead.project_type && <p className="text-xs text-slate-500">{lead.project_type}</p>}
        {lead.estimated_budget != null && lead.estimated_budget !== "" && (
          <p className="text-xs font-semibold text-emerald-700">${Number(lead.estimated_budget).toLocaleString()}</p>
        )}
      </div>

      {timeInStage(lead) && (
        <div
          className={cn(
            "mt-1.5 inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold",
            stageAgeStyles(daysInStageCount(lead))
          )}
        >
          <Clock className="h-3 w-3" />
          {timeInStage(lead)} in stage
        </div>
      )}

      {["Appointment Scheduled", "Site Visit Complete", "Design Appointment Scheduled"].includes(lead.status) && lead._appointmentDate && (
        <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-purple-700">
          <CalendarDays className="h-3 w-3" />
          {new Date(lead._appointmentDate).toLocaleString(undefined, {
            month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
          })}
        </div>
      )}

      {lead.status === "Lost/No Decision" && (
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700">
            <Tag className="h-3 w-3" />
            {lead.lost_reason || "No reason set"}
          </div>
          {onReactivate && (
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onReactivate(lead); }}
              title="Move this lead back into the active pipeline"
              className="flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
            >
              <RotateCcw className="h-3 w-3" /> Reactivate
            </button>
          )}
        </div>
      )}

      <div className="mt-2.5 space-y-1 text-xs text-slate-400">
        {lead.phone && <div className="flex items-center gap-1.5"><Phone className="h-3 w-3" />{lead.phone}</div>}
        {lead.email && <div className="flex items-center gap-1.5 truncate"><Mail className="h-3 w-3 shrink-0" /><span className="truncate">{lead.email}</span></div>}
        {lead.assigned_sales_rep && <div className="flex items-center gap-1.5"><UserRound className="h-3 w-3" />{lead.assigned_sales_rep}</div>}
        {canAssignDesigner ? (
          <button
            type="button"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onAssignDesigner(lead); }}
            className="flex items-center gap-1.5 rounded hover:text-slate-600"
          >
            <UserRound className="h-3 w-3" />
            {lead.assigned_designer ? `Designer: ${lead.assigned_designer}` : "Assign a designer"}
          </button>
        ) : (
          lead.assigned_designer && <div className="flex items-center gap-1.5"><UserRound className="h-3 w-3" />Designer: {lead.assigned_designer}</div>
        )}
        {lead.follow_up_date && <div className="flex items-center gap-1.5"><CalendarDays className="h-3 w-3" />{lead.follow_up_date}</div>}
      </div>

      {lead.project_description && (
        <p className="mt-2.5 line-clamp-2 text-xs text-slate-500">{lead.project_description}</p>
      )}
    </Link>
  );
}

// ─── Kanban column ────────────────────────────────────────────────────────────

function KanbanColumn({ column, leads, onDrop, onDragStart, onDragOver, draggingOver, onHeaderClick, onAssignDesigner, onReactivate }) {
  const isOver = draggingOver === column.key;

  return (
    <div className="flex flex-col min-w-[220px] w-[220px] shrink-0 max-h-[calc(100vh-320px)]">
      {/* Header — click to see the full stage detail/print view */}
      <button
        type="button"
        onClick={() => onHeaderClick(column)}
        title={`View all ${column.label} leads`}
        className={cn(
          "rounded-xl px-3 py-2 mb-2 flex items-center justify-between shrink-0 transition-colors",
          "hover:brightness-95 cursor-pointer",
          column.headerBg
        )}
      >
        <div className="flex items-center gap-2">
          <div className={cn("w-2 h-2 rounded-full", column.color)} />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-600">{column.label}</span>
        </div>
        <span className="text-xs font-bold text-slate-500 bg-white rounded-full px-1.5 py-0.5 border border-slate-200">
          {leads.length}
        </span>
      </button>

      {/* Drop zone — scrolls internally so a long column doesn't stretch the
          whole page and push the board's horizontal scrollbar out of view */}
      <div
        onDragOver={onDragOver}
        onDrop={(e) => onDrop(e, column)}
        className={cn(
          "flex-1 min-h-[120px] overflow-y-auto rounded-xl border-2 border-dashed p-2 space-y-2 transition-all duration-150",
          isOver
            ? cn("border-slate-400", column.dropBg)
            : "border-transparent"
        )}
      >
        {leads.map((lead) => (
          <LeadCard
            key={lead.id}
            lead={lead}
            draggable
            onDragStart={onDragStart}
            onAssignDesigner={onAssignDesigner}
            onReactivate={onReactivate}
          />
        ))}
        {leads.length === 0 && !isOver && (
          <div className="flex items-center justify-center h-16 text-[10px] text-slate-300 font-medium uppercase tracking-wider">
            Drop here
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Stage detail dialog ────────────────────────────────────────────────────

function StageDetailDialog({ column, leads, onClose }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 pr-6">
            <div className="flex items-center gap-2">
              <div className={cn("w-2.5 h-2.5 rounded-full shrink-0", column.color)} />
              <DialogTitle>{column.label}</DialogTitle>
              <Badge className="bg-slate-100 text-slate-600">{leads.length}</Badge>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openPrintWindow(buildPipelinePrintHtml([{ label: column.label, leads }]))}
            >
              <Printer className="mr-1.5 h-3.5 w-3.5" /> Print Stage
            </Button>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto -mx-1 px-1 space-y-2">
          {leads.map((lead) => (
            <Link
              key={lead.id}
              to={`/LeadDetail?id=${lead.id}`}
              className="block rounded-xl border border-slate-200 p-3 hover:border-slate-300 hover:bg-slate-50 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900">{lead.full_name}</p>
                {lead.estimated_budget != null && lead.estimated_budget !== "" && (
                  <p className="shrink-0 text-xs font-semibold text-emerald-700">${Number(lead.estimated_budget).toLocaleString()}</p>
                )}
              </div>

              {lead.project_type && <p className="mt-0.5 text-xs text-slate-500">{lead.project_type}</p>}

              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-500">
                {lead.phone && <div className="flex items-center gap-1.5"><Phone className="h-3 w-3 shrink-0" />{lead.phone}</div>}
                {lead.email && <div className="flex items-center gap-1.5 truncate"><Mail className="h-3 w-3 shrink-0" /><span className="truncate">{lead.email}</span></div>}
                {lead.address && <div className="col-span-2 flex items-center gap-1.5 truncate"><MapPin className="h-3 w-3 shrink-0" /><span className="truncate">{lead.address}</span></div>}
                {lead.assigned_sales_rep && <div className="flex items-center gap-1.5"><UserRound className="h-3 w-3 shrink-0" />{lead.assigned_sales_rep}</div>}
                {lead.follow_up_date && <div className="flex items-center gap-1.5"><CalendarDays className="h-3 w-3 shrink-0" />{lead.follow_up_date}</div>}
                {lead.lead_source && <div className="flex items-center gap-1.5"><Tag className="h-3 w-3 shrink-0" />{lead.lead_source}</div>}
              </div>

              {lead.next_action && (
                <p className="mt-2 text-xs text-slate-600"><span className="font-semibold">Next:</span> {lead.next_action}</p>
              )}
              {lead.project_description && (
                <p className="mt-1 text-xs text-slate-500">{lead.project_description}</p>
              )}
              {lead.notes && (
                <p className="mt-1 text-xs text-slate-400 italic">{lead.notes}</p>
              )}
            </Link>
          ))}

          {leads.length === 0 && (
            <div className="py-10 text-center text-sm text-slate-400">No leads in this stage.</div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Design appointment prompt ─────────────────────────────────────────────────

function addMinutes(timeStr, mins) {
  const [h, m] = timeStr.split(":").map(Number);
  const total = h * 60 + m + mins;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
}

function DesignAppointmentDialog({ lead, saving, onSkip, onSave }) {
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onSkip(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Schedule design appointment</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-slate-500">
          When is the design appointment for {lead.full_name}?
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Date</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label>Time</Label>
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="mt-1.5" />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={onSkip} disabled={saving}>Skip</Button>
          <Button onClick={() => onSave({ date, time })} disabled={saving || !date || !time}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function LeadList({ archived = false }) {
  const companyScope = useCompanyScope();
  const pipelineStages = usePipelineStages();
  const COLUMNS = useMemo(() => columnsForStages(pipelineStages), [pipelineStages]);
  const [leads, setLeads] = useState([]);
  const [calendarEvents, setCalendarEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [view, setView] = useState("kanban"); // "kanban" | "list"
  const [draggingOver, setDraggingOver] = useState(null);
  const [appointmentPrompt, setAppointmentPrompt] = useState(null); // { lead, column } | null
  const [schedulingAppointment, setSchedulingAppointment] = useState(false);
  const [lostReasonPrompt, setLostReasonPrompt] = useState(null); // lead | null
  const [savingLostReason, setSavingLostReason] = useState(false);
  const [designerPrompt, setDesignerPrompt] = useState(null); // { lead, column } | null
  const [savingDesigner, setSavingDesigner] = useState(false);
  const [contractPricePrompt, setContractPricePrompt] = useState(null); // { lead, column } | null
  const [savingContractPrice, setSavingContractPrice] = useState(false);
  const [designerEditPrompt, setDesignerEditPrompt] = useState(null); // lead | null
  const [savingDesignerEdit, setSavingDesignerEdit] = useState(false);
  const [reasonFilter, setReasonFilter] = useState("all");
  const [stageDetailKey, setStageDetailKey] = useState(null); // column key | null
  const dragLeadRef = useRef(null);
  const boardScrollRef = useRef(null);
  const edgeScrollSpeedRef = useRef(0);
  const edgeScrollFrameRef = useRef(null);

  // Deep-link support: the Dashboard's "Pipeline by Stage" rows link to
  // /CRM?tab=...&stage=<status>, so open that stage's detail dialog on load.
  useEffect(() => {
    const stageParam = new URLSearchParams(window.location.search).get("stage");
    if (!stageParam) return;
    const column = COLUMNS.find((c) => c.defaultStatus === stageParam);
    if (column) setStageDetailKey(column.key);
  }, []);

  const loadLeads = async () => {
    try {
      const data = await base44.entities.Lead.list("-created_date", 500);
      setLeads(data || []);
    } catch (err) {
      console.error("Failed to load leads:", err?.message);
    } finally {
      setLoading(false);
    }
  };

  const loadCalendarEvents = async () => {
    try {
      const data = await base44.entities.CalendarEvent.list("start_datetime", 2000);
      setCalendarEvents(data || []);
    } catch (err) {
      console.error("Failed to load calendar events:", err?.message);
    }
  };

  useEffect(() => {
    loadLeads();
    loadCalendarEvents();
    const unsubLeads = base44.entities.Lead.subscribe(() => loadLeads());
    const unsubEvents = base44.entities.CalendarEvent.subscribe(() => loadCalendarEvents());
    return () => {
      unsubLeads();
      unsubEvents();
    };
  }, []);

  // Calendar event to surface on each lead's card (via lead_id, set when an
  // appointment is scheduled — see LeadFormDialog.jsx's "Schedule an
  // appointment" flow and the design-appointment prompt below), keyed by lead
  // id. A lead can have more than one linked event (e.g. the original site
  // visit plus a later design appointment), so this prefers the soonest
  // upcoming one and only falls back to a past event if nothing is upcoming.
  const appointmentByLeadId = useMemo(() => {
    const map = {};
    const now = Date.now();
    for (const event of calendarEvents) {
      if (!event.lead_id) continue;
      const existing = map[event.lead_id];
      if (!existing) {
        map[event.lead_id] = event;
        continue;
      }

      const eventTime = new Date(event.start_datetime).getTime();
      const existingTime = new Date(existing.start_datetime).getTime();
      const eventUpcoming = eventTime >= now;
      const existingUpcoming = existingTime >= now;

      if (eventUpcoming !== existingUpcoming) {
        if (eventUpcoming) map[event.lead_id] = event;
      } else if (eventUpcoming) {
        if (eventTime < existingTime) map[event.lead_id] = event;
      } else {
        if (eventTime > existingTime) map[event.lead_id] = event;
      }
    }
    return map;
  }, [calendarEvents]);

  const scopedLeads = useMemo(
    () => scopeFilter(leads, companyScope).map((lead) => ({
      ...lead,
      _appointmentDate: appointmentByLeadId[lead.id]?.start_datetime || null,
    })),
    [leads, companyScope, appointmentByLeadId]
  );

  const visibleLeads = useMemo(() =>
    scopedLeads.filter((lead) =>
      archived
        ? DEAD_STATUSES.includes(lead.status)
        : !DEAD_STATUSES.includes(lead.status)
    ), [scopedLeads, archived]);

  const filteredLeads = useMemo(() => visibleLeads.filter((lead) => {
    if (archived && reasonFilter !== "all") {
      const leadReason = lead.lost_reason || "Unset";
      if (leadReason !== reasonFilter) return false;
    }
    const value = search.toLowerCase();
    return !value ||
      (lead.full_name || "").toLowerCase().includes(value) ||
      (lead.email || "").toLowerCase().includes(value) ||
      (lead.phone || "").toLowerCase().includes(value) ||
      (lead.project_description || "").toLowerCase().includes(value);
  }), [visibleLeads, search, archived, reasonFilter]);

  // Lost-reason breakdown, shown on the archived tab so lost leads can be
  // reviewed and filtered by why the deal was lost.
  const reasonCounts = useMemo(() => {
    if (!archived) return [];
    const counts = {};
    for (const lead of visibleLeads) {
      const key = lead.lost_reason || "Unset";
      counts[key] = (counts[key] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [visibleLeads, archived]);

  // Funnel summary counts for the header stats
  const funnelCounts = useMemo(() => [
    { label: "New",         count: visibleLeads.filter(l => ["New Lead"].includes(l.status || "New Lead")).length },
    { label: "Contacted",   count: visibleLeads.filter(l => ["Contact Attempted", "Contacted"].includes(l.status)).length },
    { label: "Appointment", count: visibleLeads.filter(l => ["Appointment Scheduled", "Site Visit Complete", "Design Appointment Scheduled"].includes(l.status)).length },
    { label: "In Design",   count: visibleLeads.filter(l => l.status === "In Design").length },
    { label: "Estimate",    count: visibleLeads.filter(l => ["Estimate In Progress", "Quote Delivered/Price Locked", "In Financing", "Negotiating/Revising Scope"].includes(l.status)).length },
    { label: "Won",         count: visibleLeads.filter(l => l.status === "Contract Signed/Deposit Collected (Won)").length },
  ], [visibleLeads]);

  // Total projected value across all active (non-lost) leads. Leads move out
  // of visibleLeads (and out of this total) as soon as they're marked Lost.
  const activePipelineValue = useMemo(
    () => visibleLeads.reduce((sum, l) => sum + (Number(l.estimated_budget) || 0), 0),
    [visibleLeads]
  );

  // Search-filtered leads for the kanban board specifically — unlike
  // filteredLeads/visibleLeads (which drop Lost/No Decision leads off the
  // active board entirely, since they otherwise only belong on the Archived
  // tab), this keeps Lost leads in so the board's Lost/No Decision column
  // isn't always empty and cards can be dragged back out of it.
  const kanbanLeads = useMemo(() => scopedLeads.filter((lead) => {
    const value = search.toLowerCase();
    return !value ||
      (lead.full_name || "").toLowerCase().includes(value) ||
      (lead.email || "").toLowerCase().includes(value) ||
      (lead.phone || "").toLowerCase().includes(value) ||
      (lead.project_description || "").toLowerCase().includes(value);
  }), [scopedLeads, search]);

  // Group leads into kanban columns
  const columnLeads = useMemo(() =>
    Object.fromEntries(
      COLUMNS.map((col) => [
        col.key,
        kanbanLeads.filter((l) => col.match.includes(l.status || "New Lead")),
      ])
    ), [COLUMNS, kanbanLeads]);

  // ── Drag handlers ────────────────────────────────────────────────────────

  const handleDragStart = (e, lead) => {
    dragLeadRef.current = lead;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", lead.id);
  };

  const handleDragOver = (e, colKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDraggingOver(colKey);
  };

  // Auto-scrolls the board horizontally while dragging a card near its left
  // or right edge, so you can drop straight into an off-screen column
  // instead of dropping short and moving the card again.
  const EDGE_SCROLL_ZONE = 80; // px from the viewport edge that triggers scrolling
  const EDGE_SCROLL_MAX_SPEED = 22; // px per frame at the very edge

  const runEdgeScroll = () => {
    const el = boardScrollRef.current;
    if (!el || edgeScrollSpeedRef.current === 0) {
      edgeScrollFrameRef.current = null;
      return;
    }
    el.scrollLeft += edgeScrollSpeedRef.current;
    edgeScrollFrameRef.current = requestAnimationFrame(runEdgeScroll);
  };

  const handleBoardDragOver = (e) => {
    const el = boardScrollRef.current;
    if (!el) return;
    const { left, right } = el.getBoundingClientRect();
    let speed = 0;
    if (e.clientX < left + EDGE_SCROLL_ZONE) {
      speed = -EDGE_SCROLL_MAX_SPEED * (1 - Math.max(0, e.clientX - left) / EDGE_SCROLL_ZONE);
    } else if (e.clientX > right - EDGE_SCROLL_ZONE) {
      speed = EDGE_SCROLL_MAX_SPEED * (1 - Math.max(0, right - e.clientX) / EDGE_SCROLL_ZONE);
    }
    edgeScrollSpeedRef.current = speed;
    if (speed !== 0 && edgeScrollFrameRef.current == null) {
      edgeScrollFrameRef.current = requestAnimationFrame(runEdgeScroll);
    }
  };

  const stopEdgeScroll = () => {
    edgeScrollSpeedRef.current = 0;
    if (edgeScrollFrameRef.current != null) {
      cancelAnimationFrame(edgeScrollFrameRef.current);
      edgeScrollFrameRef.current = null;
    }
  };

  useEffect(() => stopEdgeScroll, []);

  const moveLeadToColumn = async (lead, column, { contractValue } = {}) => {
    // Dragging a lead out of Lost/No Decision into any other column is a
    // reactivation — clear the stale lost reason along with the status move,
    // same as the explicit Reactivate button.
    const leavingLost = lead.status === "Lost/No Decision" && column.key !== "lost";

    // Optimistic update
    setLeads((prev) =>
      prev.map((l) => l.id === lead.id
        ? { ...l, status: column.defaultStatus, ...(leavingLost ? { lost_reason: null, lost_reason_notes: null } : {}) }
        : l)
    );

    try {
      const updated = leavingLost
        ? await reactivateLead(lead, column.defaultStatus)
        : await setLeadStatus(lead, column.defaultStatus, { contractValue });
      // Pick up status_changed_at (and anything else the DB trigger touched)
      // so "days in stage" reflects the move immediately instead of only
      // after the next full reload.
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id ? { ...l, ...updated } : l)
      );
    } catch (err) {
      // Revert on failure
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id
          ? { ...l, status: lead.status, lost_reason: lead.lost_reason, lost_reason_notes: lead.lost_reason_notes }
          : l)
      );
      console.error('[moveLeadToColumn] failed:', err?.message || err, err);
    }
  };

  const handleDrop = async (e, column) => {
    e.preventDefault();
    setDraggingOver(null);
    stopEdgeScroll();
    const lead = dragLeadRef.current;
    dragLeadRef.current = null;
    if (!lead) return;

    const alreadyInColumn = column.match.includes(lead.status || "New Lead");
    if (alreadyInColumn) return;

    // Moving into "Design Appointment Scheduled" is when the design
    // appointment gets booked, so pause here and ask for the date/time
    // before committing the status change.
    if (column.key === "design_appointment") {
      setAppointmentPrompt({ lead, column });
      return;
    }

    // Moving into "Lost/No Decision" requires a reason code, so pause here
    // instead of committing the status change immediately.
    if (column.key === "lost") {
      setLostReasonPrompt(lead);
      return;
    }

    // Moving into "In Design" is when design work actually starts, so pause
    // here and ask who's designing it before committing the status change.
    if (column.key === "design") {
      setDesignerPrompt({ lead, column });
      return;
    }

    // Moving into Won — ask for the signed contract price before creating the project.
    if (column.key === "won") {
      setContractPricePrompt({ lead, column });
      return;
    }

    await moveLeadToColumn(lead, column);
  };

  const handleDragEnd = () => {
    setDraggingOver(null);
    dragLeadRef.current = null;
    stopEdgeScroll();
  };

  const handleSkipAppointment = () => {
    if (!appointmentPrompt) return;
    const { lead, column } = appointmentPrompt;
    setAppointmentPrompt(null);
    moveLeadToColumn(lead, column);
  };

  const handleSaveAppointment = async ({ date, time }) => {
    if (!appointmentPrompt) return;
    const { lead, column } = appointmentPrompt;
    setSchedulingAppointment(true);
    try {
      const endTime = addMinutes(time, 60);
      // Ensure the lead has a linked contact before booking so the
      // appointment's "Linked Person / Customer" always resolves to who it
      // was actually created for, instead of being left blank.
      const client = await ensureContactForLead(lead);
      await base44.entities.CalendarEvent.create({
        title: `${lead.full_name} - Design Appointment`,
        start_datetime: `${date}T${time}:00`,
        end_datetime: `${date}T${endTime}:00`,
        event_type: "meeting",
        status: "scheduled",
        assigned_users: lead.assigned_sales_rep ? [lead.assigned_sales_rep] : [],
        visibility: "team",
        linked_client_id: client?.id || null,
        lead_id: lead.id,
      });
    } catch (err) {
      console.error("Failed to schedule design appointment:", err?.message);
    } finally {
      setSchedulingAppointment(false);
    }
    setAppointmentPrompt(null);
    await moveLeadToColumn(lead, column);
  };

  // Prints the whole board grouped by stage in kanban view, or the flat
  // filtered list (list view / archived tab) as a single group.
  const handlePrintPipeline = () => {
    if (view === "kanban" && !archived) {
      openPrintWindow(
        buildPipelinePrintHtml(COLUMNS.map((col) => ({ label: col.label, leads: columnLeads[col.key] || [] })))
      );
    } else {
      openPrintWindow(
        buildPipelinePrintHtml([{ label: archived ? "Archived Leads" : "Leads", leads: filteredLeads }])
      );
    }
  };

  const handleReactivate = async (lead) => {
    // Optimistic update — drops the lead off the archived tab immediately
    setLeads((prev) =>
      prev.map((l) => l.id === lead.id ? { ...l, status: "Contacted", lost_reason: null, lost_reason_notes: null } : l)
    );
    try {
      const updated = await reactivateLead(lead);
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id ? { ...l, ...updated } : l)
      );
    } catch (err) {
      console.error("Failed to reactivate lead:", err?.message);
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id ? { ...l, status: lead.status, lost_reason: lead.lost_reason, lost_reason_notes: lead.lost_reason_notes } : l)
      );
    }
  };

  const handleCancelLostReason = () => setLostReasonPrompt(null);

  const handleSaveLostReason = async ({ reason, notes }) => {
    const lead = lostReasonPrompt;
    if (!lead) return;
    setSavingLostReason(true);
    setLeads((prev) =>
      prev.map((l) => l.id === lead.id ? { ...l, status: "Lost/No Decision", lost_reason: reason, lost_reason_notes: notes } : l)
    );
    try {
      const updated = await markLeadLost(lead, { reason, notes });
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id ? { ...l, ...updated } : l)
      );
    } catch (err) {
      console.error("Failed to mark lead lost:", err?.message);
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id ? { ...l, status: lead.status, lost_reason: lead.lost_reason, lost_reason_notes: lead.lost_reason_notes } : l)
      );
    } finally {
      setSavingLostReason(false);
    }
    setLostReasonPrompt(null);
  };

  const handleSkipDesigner = () => {
    if (!designerPrompt) return;
    const { lead, column } = designerPrompt;
    setDesignerPrompt(null);
    moveLeadToColumn(lead, column);
  };

  const handleCancelContractPrice = () => setContractPricePrompt(null);

  const handleConfirmContractPrice = async (contractValue) => {
    if (!contractPricePrompt) return;
    const { lead, column } = contractPricePrompt;
    setSavingContractPrice(true);
    setContractPricePrompt(null);
    await moveLeadToColumn(lead, column, { contractValue });
    setSavingContractPrice(false);
  };

  const handleSaveDesigner = async (designer) => {
    if (!designerPrompt) return;
    const { lead, column } = designerPrompt;
    setSavingDesigner(true);
    setLeads((prev) =>
      prev.map((l) => l.id === lead.id ? { ...l, status: column.defaultStatus, assigned_designer: designer } : l)
    );
    try {
      const updated = await assignDesignerAndSetInDesign(lead, designer);
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id ? { ...l, ...updated } : l)
      );
    } catch (err) {
      console.error("Failed to assign designer:", err?.message);
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id ? { ...l, status: lead.status, assigned_designer: lead.assigned_designer } : l)
      );
    } finally {
      setSavingDesigner(false);
    }
    setDesignerPrompt(null);
  };

  // Reassigning the designer on a lead already In Design (or further along)
  // doesn't touch its pipeline stage — see updateLeadDesigner.
  const handleSaveDesignerEdit = async (designer) => {
    const lead = designerEditPrompt;
    if (!lead) return;
    setSavingDesignerEdit(true);
    setLeads((prev) =>
      prev.map((l) => l.id === lead.id ? { ...l, assigned_designer: designer } : l)
    );
    try {
      const updated = await updateLeadDesigner(lead, designer);
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id ? { ...l, ...updated } : l)
      );
    } catch (err) {
      console.error("Failed to update designer:", err?.message);
      setLeads((prev) =>
        prev.map((l) => l.id === lead.id ? { ...l, assigned_designer: lead.assigned_designer } : l)
      );
    } finally {
      setSavingDesignerEdit(false);
    }
    setDesignerEditPrompt(null);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-5 px-6 pb-6 lg:px-8 lg:pb-8">

      {/* Funnel summary */}
      {!archived && (
        <>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">Active Pipeline Value</p>
            <p className="mt-2 text-3xl font-bold text-emerald-900">${activePipelineValue.toLocaleString()}</p>
            <p className="mt-1 text-xs text-emerald-700/80">Projected total across {visibleLeads.length} active leads — drops off once a lead is marked Lost.</p>
          </div>
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
            {funnelCounts.map((b) => (
              <div key={b.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">{b.label}</p>
                <p className="mt-2 text-3xl font-bold text-slate-900">{b.count}</p>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Lost-reason breakdown */}
      {archived && reasonCounts.length > 0 && (
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {reasonCounts.map(([reason, count]) => (
            <button
              key={reason}
              type="button"
              onClick={() => setReasonFilter((current) => current === reason ? "all" : reason)}
              className={cn(
                "rounded-2xl border p-4 text-left shadow-sm transition-colors",
                reasonFilter === reason
                  ? "border-rose-400 bg-rose-50"
                  : "border-slate-200 bg-white hover:border-slate-300"
              )}
            >
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">{reason}</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{count}</p>
            </button>
          ))}
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={archived ? "Search archived leads..." : "Search leads..."}
            className="pl-9"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {archived && reasonCounts.length > 0 && (
            <Select value={reasonFilter} onValueChange={setReasonFilter}>
              <SelectTrigger className="w-[200px]"><SelectValue placeholder="All reasons" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All reasons</SelectItem>
                {reasonCounts.map(([reason]) => <SelectItem key={reason} value={reason}>{reason}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {/* View toggle */}
          {!archived && (
            <div className="flex rounded-lg border border-slate-200 overflow-hidden">
              <button
                onClick={() => setView("kanban")}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors",
                  view === "kanban"
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                <Columns3 className="h-3.5 w-3.5" /> Board
              </button>
              <button
                onClick={() => setView("list")}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors",
                  view === "list"
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                <LayoutList className="h-3.5 w-3.5" /> List
              </button>
            </div>
          )}

          <Button variant="outline" onClick={handlePrintPipeline}>
            <Printer className="mr-2 h-4 w-4" />
            Print
          </Button>

          {!archived && (
            <Button onClick={() => setDialogOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Add Lead
            </Button>
          )}
        </div>
      </div>

      {/* ── Kanban board ── */}
      {view === "kanban" && !archived && (
        <div ref={boardScrollRef} className="overflow-x-auto pb-4" onDragOver={handleBoardDragOver}>
          <div
            className="flex gap-3 min-w-max"
            onDragLeave={() => setDraggingOver(null)}
            onDragEnd={handleDragEnd}
          >
            {COLUMNS.map((col) => (
              <KanbanColumn
                key={col.key}
                column={col}
                leads={columnLeads[col.key] || []}
                draggingOver={draggingOver}
                onDragStart={handleDragStart}
                onDragOver={(e) => handleDragOver(e, col.key)}
                onDrop={handleDrop}
                onHeaderClick={(c) => setStageDetailKey(c.key)}
                onAssignDesigner={(lead) => setDesignerEditPrompt(lead)}
                onReactivate={handleReactivate}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── List view ── */}
      {(view === "list" || archived) && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {filteredLeads.map((lead) => (
              <LeadCard
                key={lead.id}
                lead={lead}
                draggable={false}
                onAssignDesigner={(l) => setDesignerEditPrompt(l)}
                onReactivate={archived ? handleReactivate : undefined}
              />
            ))}
          </div>

          {!filteredLeads.length && (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
              {archived ? "No archived leads." : "No leads found."}
            </div>
          )}
        </>
      )}

      <LeadFormDialog open={dialogOpen} onOpenChange={setDialogOpen} onCreated={loadLeads} />

      {appointmentPrompt && (
        <DesignAppointmentDialog
          lead={appointmentPrompt.lead}
          saving={schedulingAppointment}
          onSkip={handleSkipAppointment}
          onSave={handleSaveAppointment}
        />
      )}

      {lostReasonPrompt && (
        <LostReasonDialog
          lead={lostReasonPrompt}
          saving={savingLostReason}
          onCancel={handleCancelLostReason}
          onSave={handleSaveLostReason}
        />
      )}

      {designerPrompt && (
        <DesignerAssignmentDialog
          lead={designerPrompt.lead}
          saving={savingDesigner}
          onSkip={handleSkipDesigner}
          onSave={handleSaveDesigner}
        />
      )}

      {contractPricePrompt && (
        <ContractPriceDialog
          lead={contractPricePrompt.lead}
          saving={savingContractPrice}
          onConfirm={handleConfirmContractPrice}
          onCancel={handleCancelContractPrice}
        />
      )}

      {designerEditPrompt && (
        <DesignerAssignmentDialog
          lead={designerEditPrompt}
          saving={savingDesignerEdit}
          onSkip={() => setDesignerEditPrompt(null)}
          onSave={handleSaveDesignerEdit}
        />
      )}

      {stageDetailKey && (
        <StageDetailDialog
          column={COLUMNS.find((c) => c.key === stageDetailKey)}
          leads={columnLeads[stageDetailKey] || []}
          onClose={() => setStageDetailKey(null)}
        />
      )}
    </div>
  );
}
