import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { base44, getCurrentOrgId } from "@/api/base44Client";
import { getSelectedCompanyScope } from "@/lib/companyScope";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, Mail, Pencil, Phone, RotateCcw, TrendingUp, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import LeadFormDialog from "@/components/crm/LeadFormDialog";
import ContractsPanel from "@/components/crm/ContractsPanel";
import LeadFollowUpPanel from "@/components/crm/LeadFollowUpPanel";
import ContactHistoryPanel from "@/components/crm/ContactHistoryPanel";
import ActivitiesView from "@/components/crm/ActivitiesView";
import LeadFiles from "@/components/files/LeadFiles";
import MessagesPanel from "@/components/messaging/MessagesPanel";
import NextStepsPanel from "@/components/scheduling/NextStepsPanel";
import AppointmentsPanel from "@/components/scheduling/AppointmentsPanel";
import LostReasonDialog from "@/components/crm/LostReasonDialog";
import DesignerAssignmentDialog from "@/components/crm/DesignerAssignmentDialog";
import { promoteLeadToProspect, setLeadStatus, markLeadLost, reactivateLead, assignDesignerAndSetInDesign, updateLeadDesigner } from "@/lib/leadConversion";
import { LEAD_STAGES, PROSPECT_THRESHOLD_STAGE, usePipelineStages } from "@/lib/leadStages";
import { useRolePermissions } from "@/lib/useRolePermissions";

export default function LeadDetail() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const leadId = searchParams.get("id");
  const requestRef = useRef(0);
  const [lead, setLead] = useState(null);
  const { can } = useRolePermissions();
  const funnelSteps = usePipelineStages();
  const canContracts = can("contracts");
  const [followUps, setFollowUps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [converting, setConverting] = useState(false);
  const [lostReasonOpen, setLostReasonOpen] = useState(false);
  const [savingLostReason, setSavingLostReason] = useState(false);
  const [designerPromptOpen, setDesignerPromptOpen] = useState(false);
  const [savingDesigner, setSavingDesigner] = useState(false);
  const [designerEditOpen, setDesignerEditOpen] = useState(false);
  const [savingDesignerEdit, setSavingDesignerEdit] = useState(false);
  const [reactivating, setReactivating] = useState(false);

  // Direct link. get() looks the row up by id (and organization, when
  // isolation is on). filter() also hides archived companies, so a direct
  // URL would miss those. No status or is_prospect predicate is added.
  const loadData = useCallback(async () => {
    const requestId = ++requestRef.current;
    const currentId = leadId;
    if (!currentId) {
      setLead(null);
      setFollowUps([]);
      setLoading(false);
      return;
    }

    let leadRow = null;
    try {
      leadRow = await base44.entities.Lead.get(currentId);
    } catch (err) {
      console.error("Lead not found.", {
        id: currentId,
        organizationId: getCurrentOrgId(),
        companyScope: getSelectedCompanyScope(),
        error: err,
      });
      if (requestRef.current !== requestId) return;
      // A refresh failure should not blank a lead that is already on screen.
      setLead((current) => (current?.id === currentId ? current : null));
      setLoading(false);
      return;
    }
    if (requestRef.current !== requestId) return;
    setLead(leadRow);
    setLoading(false);

    try {
      const followUpRows = await base44.entities.LeadFollowUp.filter({ lead_id: currentId }, "-created_date", 200);
      if (requestRef.current !== requestId) return;
      setFollowUps(followUpRows || []);
    } catch (err) {
      // Follow-ups are secondary. A failure here must not hide the lead.
      console.error("Failed to load lead follow-ups:", err?.message);
    }
  }, [leadId]);

  const isProspect = Boolean(lead?.is_prospect);

  const handleConvertToProspect = async () => {
    setConverting(true);
    try {
      await promoteLeadToProspect(lead);
      await loadData();
    } catch (err) {
      console.error("Failed to promote lead to prospect:", err?.message);
      alert("Could not promote this lead to a prospect. Please try again.");
    } finally {
      setConverting(false);
    }
  };

  useEffect(() => {
    if (!leadId) {
      setLead(null);
      setFollowUps([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLead(null);
    setFollowUps([]);
    loadData();
    const unsubLead = base44.entities.Lead.subscribe((event) => {
      if (event?.id === leadId || event?.data?.id === leadId) loadData();
    });
    const unsubFollowUps = base44.entities.LeadFollowUp.subscribe((event) => {
      if (event?.data?.lead_id === leadId || event?.old_data?.lead_id === leadId) loadData();
    });
    return () => {
      requestRef.current += 1;
      unsubLead();
      unsubFollowUps();
    };
  }, [leadId, loadData]);

  const activeStepIndex = useMemo(() => Math.max(funnelSteps.indexOf(lead?.status || "New Lead"), 0), [lead, funnelSteps]);

  // Once a lead has reached In Design (or moved further along), the designer
  // can be assigned or changed directly — not just at the moment it first
  // enters the stage.
  const canAssignDesigner = LEAD_STAGES.indexOf(lead?.status) >= LEAD_STAGES.indexOf(PROSPECT_THRESHOLD_STAGE);

  const updateStatus = async (value) => {
    await setLeadStatus(lead, value).catch(err => {
      console.error("Status update failed:", err?.message);
      alert(`Could not set status "${value}".\n\nRun this in Supabase SQL editor:\nALTER TYPE lead_status_enum ADD VALUE IF NOT EXISTS '${value}';`);
    });
    loadData();
  };

  const handleStatusChange = (value) => {
    // Lost/No Decision needs a reason code, so pause on a dialog instead of
    // committing the status change immediately.
    if (value === "Lost/No Decision") {
      setLostReasonOpen(true);
      return;
    }
    // In Design is when design work actually starts, so pause here and ask
    // who's designing it before committing the status change.
    if (value === "In Design") {
      setDesignerPromptOpen(true);
      return;
    }
    updateStatus(value);
  };

  const handleSaveLostReason = async ({ reason, notes }) => {
    setSavingLostReason(true);
    try {
      await markLeadLost(lead, { reason, notes });
      await loadData();
      setLostReasonOpen(false);
    } catch (err) {
      console.error("Failed to save lost reason:", err?.message);
      alert("Could not save the lost reason. Please try again.");
    } finally {
      setSavingLostReason(false);
    }
  };

  const handleReactivate = async () => {
    setReactivating(true);
    try {
      await reactivateLead(lead);
      await loadData();
    } catch (err) {
      console.error("Failed to reactivate lead:", err?.message);
      alert("Could not reactivate this lead. Please try again.");
    } finally {
      setReactivating(false);
    }
  };

  const handleSkipDesigner = () => {
    setDesignerPromptOpen(false);
    updateStatus("In Design");
  };

  const handleSaveDesigner = async (designer) => {
    setSavingDesigner(true);
    try {
      await assignDesignerAndSetInDesign(lead, designer);
      await loadData();
      setDesignerPromptOpen(false);
    } catch (err) {
      console.error("Failed to assign designer:", err?.message);
      alert("Could not assign the designer. Please try again.");
    } finally {
      setSavingDesigner(false);
    }
  };

  // Reassigning the designer on a lead that's already In Design (or further
  // along) doesn't touch its pipeline stage — see updateLeadDesigner.
  const handleSaveDesignerEdit = async (designer) => {
    setSavingDesignerEdit(true);
    try {
      await updateLeadDesigner(lead, designer);
      await loadData();
      setDesignerEditOpen(false);
    } catch (err) {
      console.error("Failed to update designer:", err?.message);
      alert("Could not update the designer. Please try again.");
    } finally {
      setSavingDesignerEdit(false);
    }
  };

  if (!leadId) {
    return (
      <div className="p-8 text-slate-500">
        <p>No lead was selected.</p>
        <Link to="/CRM?tab=leads" className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> Back to leads
        </Link>
      </div>
    );
  }

  // leadId changed and the previous lead is still in state. Show the spinner
  // instead of that lead or a false "not found" until the new fetch lands.
  if (loading || (lead && lead.id !== leadId)) {
    return <div className="flex items-center justify-center py-20"><div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-800" /></div>;
  }

  if (!lead) {
    return (
      <div className="p-8 text-slate-500">
        <p>Lead not found.</p>
        <Link to="/CRM?tab=leads" className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> Back to leads
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 px-6 py-6 lg:px-8 lg:py-8">
      <Link to="/CRM?tab=leads" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> Back to leads
      </Link>

      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">Sales funnel</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h1 className="text-3xl font-bold text-slate-900">{lead.full_name}</h1>
              {isProspect && (
                <Badge className="bg-amber-100 text-amber-700">Prospect</Badge>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-500">
              {lead.phone && <span className="flex items-center gap-2"><Phone className="h-4 w-4" />{lead.phone}</span>}
              {lead.email && <span className="flex items-center gap-2"><Mail className="h-4 w-4" />{lead.email}</span>}
              {lead.assigned_sales_rep && <span className="flex items-center gap-2"><UserRound className="h-4 w-4" />{lead.assigned_sales_rep}</span>}
              {canAssignDesigner ? (
                <button
                  type="button"
                  onClick={() => setDesignerEditOpen(true)}
                  className="flex items-center gap-2 rounded-full border border-dashed border-slate-300 px-2.5 py-1 text-slate-500 hover:border-slate-400 hover:text-slate-700"
                >
                  <UserRound className="h-4 w-4" />
                  {lead.assigned_designer ? `Designer: ${lead.assigned_designer}` : "Assign a designer"}
                </button>
              ) : (
                lead.assigned_designer && <span className="flex items-center gap-2"><UserRound className="h-4 w-4" />Designer: {lead.assigned_designer}</span>
              )}
              {lead.follow_up_date && <span className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />{lead.follow_up_date}</span>}
            </div>
          </div>
          <div className="flex w-full flex-col gap-3 xl:max-w-xs">
            <Button onClick={handleConvertToProspect} disabled={converting || isProspect}>
              <TrendingUp className="mr-2 h-4 w-4" />
              {converting ? "Promoting..." : isProspect ? "Prospect" : "Promote to Prospect"}
            </Button>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setEditOpen(true)}>
                <Pencil className="mr-2 h-4 w-4" /> Edit Lead
              </Button>
              <Button variant="outline" className="flex-1" onClick={() => navigate(`/Calendar?mode=calendar&new=task&clientId=${lead.linked_contact_id || lead.id}`)}>
                Add Task
              </Button>
            </div>
            <p className="text-sm font-medium text-slate-600">Current stage</p>
            <Select value={lead.status || "New Lead"} onValueChange={handleStatusChange}>
              <SelectTrigger className="mt-2"><SelectValue /></SelectTrigger>
              <SelectContent>
                {funnelSteps.map((step) => <SelectItem key={step} value={step}>{step}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="mt-6 grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          {funnelSteps.map((step, index) => {
            const active = index <= activeStepIndex;
            return (
              <div key={step} className={`rounded-2xl border p-3 text-sm ${active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em]">Step {index + 1}</p>
                <p className="mt-2 font-medium">{step}</p>
              </div>
            );
          })}
        </div>
      </div>

      {lead.status === "Lost/No Decision" && (
        <div className="rounded-3xl border border-rose-200 bg-rose-50 p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-rose-700">Lost reason</p>
              <p className="mt-2 text-lg font-semibold text-rose-900">{lead.lost_reason || "No reason set"}</p>
              {lead.lost_reason_notes && (
                <p className="mt-1 whitespace-pre-wrap text-sm text-rose-700/80">{lead.lost_reason_notes}</p>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setLostReasonOpen(true)}>
                <Pencil className="mr-2 h-4 w-4" /> {lead.lost_reason ? "Edit reason" : "Set reason"}
              </Button>
              <Button onClick={handleReactivate} disabled={reactivating}>
                <RotateCcw className="mr-2 h-4 w-4" /> {reactivating ? "Reactivating..." : "Reactivate"}
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-4">
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Lead source</p>
          <p className="mt-2 text-lg font-semibold text-slate-900">{lead.lead_source || "—"}</p>
        </div>
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Project type</p>
          <p className="mt-2 text-lg font-semibold text-slate-900">{lead.project_type || "—"}</p>
        </div>
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Next action</p>
          <p className="mt-2 text-lg font-semibold text-slate-900">{lead.next_action || "—"}</p>
        </div>
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Estimated budget</p>
          <p className="mt-2 text-lg font-semibold text-slate-900">
            {lead.estimated_budget != null && lead.estimated_budget !== "" ? `$${Number(lead.estimated_budget).toLocaleString()}` : "—"}
          </p>
        </div>
      </div>

      {(lead.project_description || lead.notes) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-slate-900">Project description</h2>
              {lead.project_type && <Badge variant="outline">{lead.project_type}</Badge>}
            </div>
            <p className="mt-4 whitespace-pre-wrap text-sm text-slate-600">{lead.project_description || "No project description yet."}</p>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Lead notes</h2>
            <p className="mt-4 whitespace-pre-wrap text-sm text-slate-600">{lead.notes || "No notes yet."}</p>
          </div>
        </div>
      )}

      <LeadFiles lead={lead} />

      <AppointmentsPanel
        title="Appointments"
        linkedLeadId={lead.id}
        linkedClientId={lead.linked_contact_id || ""}
        defaultLocation={lead.property_address || ""}
      />

{canContracts && (
      <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between gap-3 p-5 pb-0">
          <h2 className="text-lg font-semibold text-slate-900">Contracts</h2>
        </div>
        <ContractsPanel lead={lead} />
      </div>
      )}

      <LeadFollowUpPanel lead={lead} followUps={followUps} onRefresh={loadData} />
      <NextStepsPanel title="Lead Tasks / Next Steps" linkedClientId={lead.linked_contact_id || lead.id} />

      <MessagesPanel
        leadId={lead.id}
        clientId={lead.linked_contact_id || ""}
        name={lead.full_name || ""}
        email={lead.email}
        phone={lead.phone}
        stage={lead.status}
      />

      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Activity</h2>
        <ActivitiesView leadId={lead.id} />
      </div>

      <ContactHistoryPanel
        title="Communication & History"
        contactName={lead.full_name || ""}
        linkedLeadId={lead.id}
        linkedClientId={lead.linked_contact_id || ""}
        sourceEntity="lead"
      />

      <LeadFormDialog open={editOpen} onOpenChange={setEditOpen} lead={lead} onCreated={loadData} />

      {lostReasonOpen && (
        <LostReasonDialog
          lead={lead}
          saving={savingLostReason}
          onCancel={() => setLostReasonOpen(false)}
          onSave={handleSaveLostReason}
        />
      )}

      {designerPromptOpen && (
        <DesignerAssignmentDialog
          lead={lead}
          saving={savingDesigner}
          onSkip={handleSkipDesigner}
          onSave={handleSaveDesigner}
        />
      )}

      {designerEditOpen && (
        <DesignerAssignmentDialog
          lead={lead}
          saving={savingDesignerEdit}
          onSkip={() => setDesignerEditOpen(false)}
          onSave={handleSaveDesignerEdit}
        />
      )}
    </div>
  );
}