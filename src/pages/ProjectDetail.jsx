import { useCallback, useEffect, useRef, useState } from "react";
import { base44, getCurrentOrgId } from "@/api/base44Client";
import { getSelectedCompanyScope } from "@/lib/companyScope";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import moment from "moment";
import { createPageUrl } from "@/utils";

import {
  ArrowLeft,
  Calendar,
  MapPin,
  User,
  Edit2,
  Trash2,
  LayoutGrid,
  FileText,
  Droplets,
  FilePen,
  FileSignature,
  Images,
  Paperclip,
  MessageSquare,
  TrendingUp,
  BarChart3,
  DollarSign,
  Lock,
  ShieldOff,
  Printer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import ScheduleEditor from "@/components/pm/ScheduleEditor";
import PhotoGallery from "@/components/projects/PhotoGallery";
import ClientWorkflowControl from "@/components/clients/ClientWorkflowControl";

import CommentSection from "@/components/collaboration/CommentSection";
import ProjectFiles from "@/components/projects/ProjectFiles";
import CashFlowTracker from "@/components/cashflow/CashFlowTracker";
import ProjectFinancials from "@/components/financials/ProjectFinancials";
import ProjectAccounting from "@/components/accounting/ProjectAccounting";
import PermitTracker from "@/components/projects/PermitTracker";
import PoolSelectionsPanel from "@/components/projects/PoolSelectionsPanel";
import ChangeOrdersPanel from "@/components/projects/ChangeOrdersPanel";
import ContractsPanel from "@/components/crm/ContractsPanel";
import AppointmentsPanel from "@/components/scheduling/AppointmentsPanel";
import NextStepsPanel from "@/components/scheduling/NextStepsPanel";
import { reconcileDraws } from "@/lib/draws";
import { rescaleDraws } from "@/lib/drawSchedule";
import { useRolePermissions } from "@/lib/useRolePermissions";
import { PROJECT_TAB_MODULE } from "@/lib/permissions";
import ProjectStatusPicker from "@/components/projects/ProjectStatusPicker";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { jobUsesSelections } from "@/lib/navigation";
import { tenantDemo } from "@/lib/tenantPreview";

const statusStyles = {
  planning: { label: "Planning", class: "bg-slate-100 text-slate-700" },
  in_progress: { label: "In Progress", class: "bg-amber-100 text-amber-700" },
  on_hold: { label: "On Hold", class: "bg-rose-100 text-rose-700" },
  completed: { label: "Completed", class: "bg-emerald-100 text-emerald-700" },
  cancelled: { label: "Cancelled", class: "bg-slate-100 text-slate-500" },
};



// Every tab on a project, in order. Each key must have a matching
// `currentTab === key` section below.
const PROJECT_TABS = [
  { key: "overview",      label: "Overview",        icon: LayoutGrid },
  { key: "schedule",      label: "Schedule",        icon: Calendar },
  { key: "files",         label: "Files",           icon: Paperclip },
  { key: "selections",    label: "Selections",      icon: Droplets, when: "selections" },
  { key: "changeorders",  label: "Change orders",   icon: FilePen },
  { key: "cashflow",      label: "Billing",         icon: TrendingUp },
  { key: "costs",         label: "Costs",           icon: BarChart3 },
];

export default function ProjectDetail() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const projectId = searchParams.get("id");
  const requestedTab = searchParams.get("tab");
  const taskId = searchParams.get("taskId");
  const requestRef = useRef(0);


  const [project, setProject] = useState(null);
  const [client, setClient] = useState(null);
  const [clients, setClients] = useState([]);
  const [companies, setCompanies] = useState([]);
  // "sheet" and "timeline" were the old schedule tabs; old links land on Schedule.
  const tabAlias = {
    sheet: "schedule", timeline: "schedule", appointments: "schedule",
    photos: "files", permits: "overview", collaboration: "overview", contracts: "overview",
    financials: "costs", accounting: "costs", cashflow: "cashflow",
  };
  const [hasSelections, setHasSelections] = useState(false);
  const initialTab = tabAlias[requestedTab] || requestedTab;
  const [activeTab, setActiveTab] = useState(PROJECT_TABS.some((t) => t.key === initialTab) ? initialTab : "overview");
  // Tabs and dollar amounts follow the role's permissions (src/lib/permissions.js).
  const { can, loading: permsLoading } = useRolePermissions();
  // Every tab shows; one the role can't open has a lock and shows "no access".
  const tabAllowed = (key) => {
    if (key === "costs") return can("job_costs") || can("project_billing");
    return !PROJECT_TAB_MODULE[key] || can(PROJECT_TAB_MODULE[key]);
  };
  const currentTab = tabAllowed(activeTab) ? activeTab : "locked";
  const canSeeMoney = can("job_costs") || can("project_billing");
  const [subcontractors, setSubcontractors] = useState([]);
  // Set by a change order's "Send for signature": the Contracts tab opens
  // with that change order and a change order template picked.
  const [sendChangeOrderId, setSendChangeOrderId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [formData, setFormData] = useState({});

  const loadCompanies = async () => {
    const data = await base44.entities.CompanyProfile.list("name", 200);
    setCompanies(data.filter((company) => company.is_active !== false));
  };

  const loadClients = async () => {
    const data = await base44.entities.Client.list("name", 500);
    setClients(data || []);
  };

  // Lookup is by id only. Planning (and every other status) stays visible:
  // Project.get does not add a status filter. Organization scope still comes
  // from get() itself. The client is loaded afterwards so a contact failure
  // cannot hide a project that already loaded.
  const loadData = useCallback(async () => {
    const requestId = ++requestRef.current;
    if (!projectId) {
      setProject(null);
      setClient(null);
      setFormData({});
      setLoading(false);
      return;
    }

    let proj = null;
    try {
      proj = await base44.entities.Project.get(projectId);
    } catch (error) {
      console.error("Project not found.", {
        id: projectId,
        organizationId: getCurrentOrgId(),
        companyScope: getSelectedCompanyScope(),
        error,
      });
      if (requestRef.current !== requestId) return;
      setProject((current) => (current?.id === projectId ? current : null));
      setLoading(false);
      return;
    }
    if (requestRef.current !== requestId) return;
    setProject(proj || null);
    setFormData(proj || {});
    setLoading(false);

    if (!proj?.client_id) {
      setClient(null);
      return;
    }
    try {
      const clientData = await base44.entities.Client.get(proj.client_id);
      if (requestRef.current !== requestId) return;
      setClient(clientData);
    } catch (error) {
      console.error("Error loading project client:", error);
      if (requestRef.current !== requestId) return;
      setClient(null);
    }
  }, [projectId]);

  useEffect(() => {
    const tab = tabAlias[requestedTab] || requestedTab;
    if (tab && PROJECT_TABS.some((t) => t.key === tab)) setActiveTab(tab);
  }, [requestedTab]);

  useEffect(() => {
    if (!projectId) { setHasSelections(false); return; }
    base44.entities.PoolSelection.filter({ project_id: projectId })
      .then((rows) => setHasSelections((rows || []).length > 0))
      .catch(() => setHasSelections(false));
  }, [projectId]);

  useEffect(() => {
    if (tenantDemo() && projectId === "demo") {
      setProject({
        id: "demo",
        name: "Sample pool",
        project_type: "Pool",
        status: "in_progress",
        address: "123 Example St",
        client_id: null,
      });
      setHasSelections(true);
      setClient(null);
      setLoading(false);
      return;
    }
    if (!projectId) {
      setProject(null);
      setClient(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    loadData();
    loadCompanies().catch((error) => console.error("Error loading companies:", error));
    loadClients().catch((error) => console.error("Error loading clients:", error));
    base44.entities.Subcontractor.list("name", 1000).then((s) => setSubcontractors(s.filter((x) => x.status !== "inactive"))).catch(() => {});
    return () => {
      requestRef.current += 1;
    };
  }, [projectId, loadData]);

  const handleUpdateProject = async (e) => {
    e.preventDefault();
    const newContractValue = parseFloat(formData.contract_value) || 0;
    await base44.entities.Project.update(projectId, {
      ...formData,
      contract_value: newContractValue,
      builder_fee: formData.builder_fee === "" || formData.builder_fee == null ? null : parseFloat(formData.builder_fee) || 0,
      costs_to_date: parseFloat(formData.costs_to_date) || 0,
      original_costs: parseFloat(formData.original_costs) || 0,
      amendment_costs: parseFloat(formData.amendment_costs) || 0,
      billed_to_date: parseFloat(formData.billed_to_date) || 0,
      percent_complete: formData.percent_complete || 0,
      sync_locked: true,
    });

    // Contract value or builder fee changed: recalculate the draw schedule.
    // Builder fee shares stay fixed (re-split if the fee itself changed);
    // only the cost share scales (src/lib/drawSchedule.js rescaleDraws).
    const oldFee = project?.builder_fee != null ? Number(project.builder_fee) : null;
    const newFee = formData.builder_fee === "" || formData.builder_fee == null ? null : parseFloat(formData.builder_fee) || 0;
    const contractChanged = newContractValue !== (Number(project?.contract_value) || 0);
    const feeChanged = (newFee ?? 0) !== (oldFee ?? 0);
    if ((contractChanged || feeChanged) && newContractValue > 0) {
      const draws = await base44.entities.Draw.filter({ project_id: projectId }, "draw_number");
      const updates = rescaleDraws(draws, { oldContract: Number(project?.contract_value) || 0, newContract: newContractValue, oldFee, newFee });
      for (const u of updates) {
        const { id, ...patch } = u;
        await base44.entities.Draw.update(id, patch);
      }
      // New draw amounts: re-check which are paid by the payments on file.
      await reconcileDraws(projectId);
    }

    setIsEditDialogOpen(false);
    loadData();
  };

  const handleDeleteProject = async () => {
    if (await confirmAction("Are you sure you want to delete this project?")) {
      await base44.entities.Project.delete(projectId);
      navigate(createPageUrl("Projects"));
    }
  };



  if (!projectId) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-xl font-semibold text-slate-900">No project was selected</h2>
        <Link to={createPageUrl("Projects")} className="text-amber-600 hover:text-amber-700 mt-2 inline-block">
          Back to Projects
        </Link>
      </div>
    );
  }

  if (loading || permsLoading || (project && project.id !== projectId)) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-xl font-semibold text-slate-900">Project not found</h2>
        <Link to={createPageUrl("Projects")} className="text-amber-600 hover:text-amber-700 mt-2 inline-block">
          Back to Projects
        </Link>
      </div>
    );
  }

  const status = statusStyles[project.status] || statusStyles.planning;

  return (
    <div className="min-h-screen">
    <div className="p-6 lg:p-8 max-w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <Link
            to={createPageUrl("Projects")}
            className="text-sm text-slate-500 hover:text-slate-700 flex items-center gap-1 mb-3"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Projects
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl lg:text-3xl font-bold text-slate-900 tracking-tight">
              {client?.name || project.name}
            </h1>
            <ProjectStatusPicker
              project={project}
              onChange={(updated) => setProject((p) => ({ ...p, status: updated.status }))}
              className={cn("rounded-md px-2.5 py-0.5 text-xs font-medium", status.class)}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {project.name && project.name !== client?.name && (
              <span className="text-slate-500 text-sm">{project.name}</span>
            )}
            {client && (
              <Link
                to={createPageUrl(`ClientDetail?id=${client.id}`)}
                className="text-amber-600 hover:text-amber-700 text-sm font-medium"
              >
                View Client
              </Link>
            )}
            {client && <ClientWorkflowControl client={client} onUpdated={loadData} />}
            {project.company_id && (
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                {companies.find((company) => company.id === project.company_id)?.name || "Company"}
              </span>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.open(createPageUrl(`ProjectReport?id=${project.id}`), "_blank")} title="Print or save a PDF of this project's overview, budget vs actual and billing">
            <Printer className="w-4 h-4 mr-1" />
            Print overview
          </Button>
          <Button variant="outline" onClick={() => setIsEditDialogOpen(true)}>
            <Edit2 className="w-4 h-4 mr-1" />
            Edit
          </Button>
          <Button variant="outline" className="text-rose-600 hover:text-rose-700" onClick={handleDeleteProject}>
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto max-w-full">
        {PROJECT_TABS.filter((tab) => tab.when !== "selections" || jobUsesSelections(project, hasSelections)).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => {
              if (key === "contracts") setSendChangeOrderId(null);
              setActiveTab(key);
            }}
            className={cn(
              "shrink-0 flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
              activeTab === key
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700",
              !tabAllowed(key) && "opacity-60"
            )}
          >
            <Icon className="w-4 h-4" />
            {label}
            {!tabAllowed(key) && <Lock className="w-3 h-3 text-slate-400" aria-label="No access" />}
          </button>
        ))}
      </div>

      {currentTab === "locked" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <ShieldOff className="w-8 h-8 mx-auto text-slate-300" />
          <h2 className="text-lg font-semibold text-slate-900">You don't have access to this tab</h2>
          <p className="text-sm text-slate-500">Your role doesn't include it. An admin can change that in Settings → Roles &amp; Permissions.</p>
        </div>
      )}

      {currentTab === "overview" && (
        <div className="bg-white rounded-2xl border border-slate-200">
          <div className="px-6 pt-5">
            <h2 className="text-lg font-semibold text-slate-900">Contracts</h2>
            <p className="text-xs text-slate-500">Send contracts, change orders, documents and estimates for this project in one DocuSign package. Signed copies are filed in Files → Contracts; a signed change order is marked approved on the Change Orders tab.</p>
          </div>
          <ContractsPanel
            key={sendChangeOrderId || "contracts"}
            project={project}
            initialChangeOrderId={sendChangeOrderId}
          />
        </div>
      )}

      {currentTab === "changeorders" && (
        <ChangeOrdersPanel
          project={project}
          onSend={(co) => { setSendChangeOrderId(co.id); setActiveTab("overview"); }}
        />
      )}

      {/* Schedule tab: the same schedule PMs run in the Builder Portal */}
      {currentTab === "schedule" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Link to={createPageUrl(`Builder?project=${projectId}`)} className="text-sm font-medium text-amber-700 hover:underline">
              Open in Builder Portal (logs, punch list, inspections) →
            </Link>
          </div>
          <ScheduleEditor project={project} subcontractors={subcontractors} focusRowId={taskId} />
        </div>
      )}

       {currentTab === "schedule" && (
         <div className="grid gap-6 xl:grid-cols-2">
           <AppointmentsPanel
             title="Project Appointments"
             linkedClientId={project.client_id || ""}
             linkedProjectId={projectId}
             defaultLocation={project.address || ""}
           />
           <NextStepsPanel
             title="Project Follow-Up / Next Steps"
             linkedClientId={project.client_id || ""}
             linkedProjectId={projectId}
           />
         </div>
       )}

       {/* Permit tab */}
       {currentTab === "overview" && (
         <PermitTracker project={project} onProjectUpdated={loadData} />
       )}

       {/* Pool Selections tab */}
       {currentTab === "selections" && (
         <PoolSelectionsPanel project={project} />
       )}

       {/* Photos tab */}
       {currentTab === "files" && (
         <PhotoGallery projectId={projectId} />
       )}

       {/* Financials tab */}
       {currentTab === "costs" && (
         <ProjectFinancials project={project} onUpdateProject={loadData} />
       )}

       {/* Accounting tab — AP, lien waivers, cash flow projection */}
       {currentTab === "costs" && (
         <ProjectAccounting project={project} />
       )}

       {/* Cash Flow tab */}
       {currentTab === "cashflow" && (
         <CashFlowTracker
           projectId={projectId}
           contractValue={project.contract_value || 0}
           acculynxJobId={project.acculynx_job_id || ""}
           onProjectUpdated={loadData}
           project={project}
           client={client}
           company={companies.find((c) => c.id === project.company_id) || null}
         />
       )}

       {/* Files tab */}
       {currentTab === "files" && (
         <ProjectFiles projectId={projectId} />
       )}

       {/* Collaboration tab */}
       {currentTab === "overview" && (
         <div className="bg-white rounded-2xl border border-slate-200 p-6">
           <CommentSection entityType="project" entityId={projectId} />
         </div>
       )}

      {/* Overview tab */}
      {currentTab === "overview" && <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Progress Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h2 className="text-lg font-semibold text-slate-900 mb-4">Project Progress</h2>
            <div className="mb-4">
              <div className="flex items-center justify-between text-sm mb-2">
                <span className="text-slate-500">Overall Completion</span>
                <span className="font-semibold text-slate-900">{project.percent_complete || 0}%</span>
              </div>
              <Progress value={project.percent_complete || 0} className="h-3" />
            </div>
            {project.description && (
              <p className="text-slate-600 text-sm leading-relaxed">{project.description}</p>
            )}
          </div>


        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Details Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">Details</h2>
            {project.address && (
              <div className="flex items-start gap-3">
                <MapPin className="w-5 h-5 text-slate-400 mt-0.5" />
                <div>
                  <p className="text-sm text-slate-500">Location</p>
                  <p className="text-slate-900">{project.address}</p>
                </div>
              </div>
            )}
            {(project.start_date || project.end_date) && (
              <div className="flex items-start gap-3">
                <Calendar className="w-5 h-5 text-slate-400 mt-0.5" />
                <div>
                  <p className="text-sm text-slate-500">Timeline</p>
                  <p className="text-slate-900">
                    {project.start_date ? moment(project.start_date).format("MMM D, YYYY") : "TBD"} -{" "}
                    {project.end_date ? moment(project.end_date).format("MMM D, YYYY") : "TBD"}
                  </p>
                </div>
              </div>
            )}
            {project.project_manager && (
              <div className="flex items-start gap-3">
                <User className="w-5 h-5 text-slate-400 mt-0.5" />
                <div>
                  <p className="text-sm text-slate-500">Project Manager</p>
                  <p className="text-slate-900">{project.project_manager}</p>
                </div>
              </div>
            )}
          </div>

          {/* Financials Card (money roles only) */}
          {canSeeMoney && <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">Financials</h2>
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-slate-500">Contract Value</span>
                <span className="font-semibold text-slate-900">${(project.contract_value || 0).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Costs to Date</span>
                <span className="font-semibold text-slate-900">${(project.costs_to_date || 0).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Billed to Date</span>
                <span className="font-semibold text-slate-900">${(project.billed_to_date || 0).toLocaleString()}</span>
              </div>
              <div className="pt-3 border-t border-slate-100">
                <div className="flex justify-between">
                  <span className="text-slate-500">Gross Margin</span>
                  <span className="font-semibold text-emerald-600">
                    ${((project.billed_to_date || 0) - (project.costs_to_date || 0)).toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          </div>}
        </div>
      </div>}

      {/* Edit Project Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Project</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleUpdateProject} className="space-y-4">
            <div>
              <Label>Client *</Label>
              <Select
                value={formData.client_id || "__none__"}
                onValueChange={(v) => {
                  const selected = clients.find(c => c.id === v);
                  setFormData(f => ({
                    ...f,
                    client_id: v === "__none__" ? "" : v,
                    name: selected ? selected.name : f.name,
                  }));
                }}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue placeholder="Select client from CRM" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No client</SelectItem>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Project Name / Description</Label>
              <Input
                value={formData.name || ""}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g. Kitchen Addition, Patio Cover"
                className="mt-1.5"
              />
            </div>
            <div>
              <Label>Company</Label>
              <Select value={formData.company_id || "__none__"} onValueChange={(v) => setFormData({ ...formData, company_id: v === "__none__" ? "" : v })}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue placeholder="No company" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No company</SelectItem>
                  {companies.map((company) => (
                    <SelectItem key={company.id} value={company.id}>{company.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Status</Label>
              <Select value={formData.status} onValueChange={(v) => setFormData({ ...formData, status: v, ...(v === "completed" ? { percent_complete: 100 } : {}) })}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="planning">Planning</SelectItem>
                  <SelectItem value="in_progress">In Progress</SelectItem>
                  <SelectItem value="on_hold">On Hold</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Progress: {formData.percent_complete || 0}%</Label>
              <Slider
                value={[formData.percent_complete || 0]}
                onValueChange={([v]) => setFormData({ ...formData, percent_complete: v })}
                max={100}
                step={5}
                className="mt-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Start Date</Label>
                <Input
                  type="date"
                  value={formData.start_date || ""}
                  onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label>End Date</Label>
                <Input
                  type="date"
                  value={formData.end_date || ""}
                  onChange={(e) => setFormData({ ...formData, end_date: e.target.value })}
                  className="mt-1.5"
                />
              </div>
            </div>
            {canSeeMoney && <>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Contract Value ($)</Label>
                <Input
                  type="number"
                  value={formData.contract_value || ""}
                  onChange={(e) => setFormData({ ...formData, contract_value: e.target.value })}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label>Builder Fee ($)</Label>
                <Input
                  type="number"
                  value={formData.builder_fee ?? ""}
                  onChange={(e) => setFormData({ ...formData, builder_fee: e.target.value })}
                  placeholder="Flat fee included in the contract"
                  className="mt-1.5"
                />
              </div>
            </div>

            {/* Original Costs */}
            <div className="pt-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2 border-b border-slate-100 pb-1">Original Costs</p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Costs to Date ($)</Label>
                  <Input
                    type="number"
                    value={formData.costs_to_date || ""}
                    onChange={(e) => setFormData({ ...formData, costs_to_date: e.target.value })}
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label>Original Cost Budget ($)</Label>
                  <Input
                    type="number"
                    value={formData.original_costs || ""}
                    onChange={(e) => setFormData({ ...formData, original_costs: e.target.value })}
                    className="mt-1.5"
                    placeholder="0.00"
                  />
                </div>
              </div>
            </div>

            {/* Amendment Costs */}
            <div className="pt-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2 border-b border-slate-100 pb-1">Amendment Costs <span className="normal-case font-normal text-slate-400">(After Execution of Contract)</span></p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Amendment Costs ($)</Label>
                  <Input
                    type="number"
                    value={formData.amendment_costs || ""}
                    onChange={(e) => setFormData({ ...formData, amendment_costs: e.target.value })}
                    className="mt-1.5"
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <Label className="text-slate-500">Total Costs (auto)</Label>
                  <div className="mt-1.5 px-3 py-2 border border-slate-200 rounded-md bg-slate-50 text-sm text-slate-700 font-medium">
                    ${((parseFloat(formData.original_costs) || 0) + (parseFloat(formData.amendment_costs) || 0)).toLocaleString()}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <Label>Billed to Date ($)</Label>
              <Input
                type="number"
                value={formData.billed_to_date || ""}
                onChange={(e) => setFormData({ ...formData, billed_to_date: e.target.value })}
                className="mt-1.5"
              />
            </div>
            </>}
            <div className="flex justify-end gap-3 pt-4">
              <Button type="button" variant="outline" onClick={() => setIsEditDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" className="bg-gradient-to-r from-amber-500 to-orange-500">
                Save Changes
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>



    </div>

  </div>
  );
}