import { useCallback, useEffect, useRef, useState } from "react";
import { base44, getCurrentOrgId } from "@/api/base44Client";
import { getSelectedCompanyScope } from "@/lib/companyScope";
import { syncClientContactToLeads } from "@/lib/leadConversion";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { createPageUrl } from "@/utils";
import {
  ArrowLeft,
  Mail,
  Phone,
  MapPin,
  Building2,
  Edit2,
  Trash2,
  Plus,
  FileBarChart2,
  FileText,
  Send,
  CheckCircle,
  XCircle,
  Clock,
  RefreshCw,
  Home,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import ProjectCard from "@/components/projects/ProjectCard";
import ClientWorkflowControl from "@/components/clients/ClientWorkflowControl";
import AppointmentsPanel from "@/components/scheduling/AppointmentsPanel";
import NextStepsPanel from "@/components/scheduling/NextStepsPanel";
import ContactHistoryPanel from "@/components/crm/ContactHistoryPanel";
import ClientFiles from "@/components/files/ClientFiles";
import MessagesPanel from "@/components/messaging/MessagesPanel";
import CustomerPortalDialog from "@/components/clients/CustomerPortalDialog";
import EraseDataDialog from "@/components/privacy/EraseDataDialog";
import { cn } from "@/lib/utils";
import { confirmAction } from "@/components/ui/confirm-dialog";

const statusStyles = {
  active: { label: "Active", class: "bg-emerald-100 text-emerald-700" },
  inactive: { label: "Inactive", class: "bg-slate-100 text-slate-600" },
  prospect: { label: "Prospect", class: "bg-blue-100 text-blue-700" },
};

const ESTIMATE_STATUS = {
  draft:    { label: "Draft",    className: "bg-slate-100 text-slate-600",    icon: Clock },
  sent:     { label: "Sent",     className: "bg-blue-100 text-blue-700",      icon: Send },
  accepted: { label: "Accepted", className: "bg-emerald-100 text-emerald-700", icon: CheckCircle },
  declined: { label: "Declined", className: "bg-rose-100 text-rose-700",     icon: XCircle },
  revised:  { label: "Revised",  className: "bg-amber-100 text-amber-700",   icon: RefreshCw },
};

export default function ClientDetail() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawId = searchParams.get("id");
  const clientId = rawId && rawId !== "null" ? rawId : null;
  const requestRef = useRef(0);

  const [client, setClient] = useState(null);
  const [projects, setProjects] = useState([]);
  const [estimates, setEstimates] = useState([]);
  const [companyProfiles, setCompanyProfiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [formData, setFormData] = useState({});

  const loadData = useCallback(async () => {
    const requestId = ++requestRef.current;
    if (!clientId) {
      setClient(null);
      setProjects([]);
      setEstimates([]);
      setLoading(false);
      return;
    }

    try {
      const clientData = await base44.entities.Client.get(clientId);
      if (requestRef.current !== requestId) return;
      setClient(clientData);
      setFormData(clientData || {});
    } catch (error) {
      console.error("Contact not found.", {
        id: clientId,
        organizationId: getCurrentOrgId(),
        companyScope: getSelectedCompanyScope(),
        error,
      });
      if (requestRef.current !== requestId) return;
      setClient((current) => (current?.id === clientId ? current : null));
      setLoading(false);
      return;
    }
    if (requestRef.current !== requestId) return;
    setLoading(false);

    // Projects, estimates, and company profiles are secondary. A failure
    // here must not hide a contact that already loaded.
    const [projectsResult, estimatesResult, profilesResult] = await Promise.allSettled([
      base44.entities.Project.filter({ client_id: clientId }, "-created_date"),
      base44.entities.Estimate.filter({ client_id: clientId }, "-created_date"),
      base44.entities.CompanyProfile.list("name"),
    ]);
    if (requestRef.current !== requestId) return;
    if (projectsResult.status === "fulfilled") setProjects(projectsResult.value || []);
    else console.error("Error loading client projects:", projectsResult.reason?.message || projectsResult.reason);
    if (estimatesResult.status === "fulfilled") setEstimates(estimatesResult.value || []);
    else console.error("Error loading client estimates:", estimatesResult.reason?.message || estimatesResult.reason);
    if (profilesResult.status === "fulfilled") setCompanyProfiles(profilesResult.value || []);
    else console.error("Error loading company profiles:", profilesResult.reason?.message || profilesResult.reason);
  }, [clientId]);

  useEffect(() => {
    if (!clientId) {
      setClient(null);
      setProjects([]);
      setEstimates([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    loadData();
    const unsubProjects = base44.entities.Project.subscribe(() => loadData());
    const unsubClients = base44.entities.Client.subscribe(() => loadData());

    return () => {
      requestRef.current += 1;
      unsubProjects();
      unsubClients();
    };
  }, [clientId, loadData]);

  const handleUpdateClient = async (e) => {
    e.preventDefault();
    const fullName = [formData.first_name, formData.last_name].filter(Boolean).join(" ").trim() || formData.name;
    await base44.entities.Client.update(clientId, { ...formData, name: fullName, sync_locked: true });
    await syncClientContactToLeads(clientId, { ...formData, name: fullName }, client?.name);
    setIsEditDialogOpen(false);
    loadData();
  };

  const handleDeleteClient = async () => {
    if (await confirmAction("Are you sure you want to delete this client? This will not delete associated projects.")) {
      await base44.entities.Client.delete(clientId);
      navigate(createPageUrl("Clients"));
    }
  };

  // Calculate WIP summary for this client
  const totalContractValue = projects.reduce((sum, p) => sum + (p.contract_value || 0), 0);
  const totalCosts = projects.reduce((sum, p) => sum + (p.costs_to_date || 0), 0);
  const totalBilled = projects.reduce((sum, p) => sum + (p.billed_to_date || 0), 0);
  const activeProjects = projects.filter((p) => p.status === "in_progress");

  if (!clientId) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-xl font-semibold text-slate-900">No contact was selected</h2>
        <Link to={createPageUrl("Clients")} className="text-amber-600 hover:text-amber-700 mt-2 inline-block">
          Back to Contacts
        </Link>
      </div>
    );
  }

  if (loading || (client && client.id !== clientId)) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!client) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-xl font-semibold text-slate-900">Contact not found</h2>
        <Link to={createPageUrl("Clients")} className="text-amber-600 hover:text-amber-700 mt-2 inline-block">
          Back to Contacts
        </Link>
      </div>
    );
  }

  const status = statusStyles[client.status] || statusStyles.active;

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <Link
            to={createPageUrl("Clients")}
            className="text-sm text-slate-500 hover:text-slate-700 flex items-center gap-1 mb-3"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Customers
          </Link>
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-100 to-orange-100 flex items-center justify-center">
              <Building2 className="w-7 h-7 text-amber-600" />
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl lg:text-3xl font-bold text-slate-900 tracking-tight">
                  {client.name}
                </h1>
                {client.customer_number && (
                  <span className="text-sm font-mono bg-slate-100 text-slate-500 px-2 py-0.5 rounded-md">{client.customer_number}</span>
                )}
              </div>
              {client.company && (
                <p className="text-sm text-amber-700 font-medium flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5" />{client.company}
                </p>
              )}
              {client.contact_person && (
                <p className="text-slate-500">{client.contact_person}</p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge className={cn("font-medium", status.class)}>{status.label}</Badge>
                <ClientWorkflowControl client={client} onUpdated={loadData} />
                {client.linked_lead_id && (
                  <Link to={`/LeadDetail?id=${client.linked_lead_id}`} className="text-sm font-medium text-amber-700 hover:underline">
                    View lead
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setPortalOpen(true)}>
            <Home className="w-4 h-4 mr-2" />
            Customer Portal
          </Button>
          <Button variant="outline" onClick={() => navigate(createPageUrl(`Calendar?mode=calendar&new=task&clientId=${clientId}`))}>
            <Plus className="w-4 h-4 mr-2" />
            Add Task
          </Button>
          <Button variant="outline" onClick={() => setIsEditDialogOpen(true)}>
            <Edit2 className="w-4 h-4 mr-2" />
            Edit
          </Button>
          <Button variant="outline" className="text-rose-600 hover:text-rose-700" onClick={() => setEraseOpen(true)} title="Privacy request: remove this person's details, keep financial records">
            <ShieldAlert className="w-4 h-4 mr-2" />
            Delete personal data
          </Button>
          <Button variant="outline" className="text-rose-600 hover:text-rose-700" onClick={handleDeleteClient}>
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {portalOpen && <CustomerPortalDialog client={client} onClose={() => setPortalOpen(false)} />}
      <EraseDataDialog entityType="client" entity={client} open={eraseOpen} onClose={() => setEraseOpen(false)} onDone={loadData} />

      {/* Contact Info */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6">
        <h2 className="text-lg font-semibold text-slate-900 mb-4">Contact Information</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {client.email && (
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
                <Mail className="w-5 h-5 text-slate-500" />
              </div>
              <div>
                <p className="text-sm text-slate-500">Email</p>
                <a href={`mailto:${client.email}`} className="text-slate-900 hover:text-amber-600">
                  {client.email}
                </a>
              </div>
            </div>
          )}
          {client.phone && (
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
                <Phone className="w-5 h-5 text-slate-500" />
              </div>
              <div>
                <p className="text-sm text-slate-500">Phone</p>
                <a href={`tel:${client.phone}`} className="text-slate-900 hover:text-amber-600">
                  {client.phone}
                </a>
              </div>
            </div>
          )}
          {client.address && (
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center">
                <MapPin className="w-5 h-5 text-slate-500" />
              </div>
              <div>
                <p className="text-sm text-slate-500">Address</p>
                <p className="text-slate-900">{client.address}</p>
              </div>
            </div>
          )}
        </div>
        {client.notes && (
          <div className="mt-6 pt-6 border-t border-slate-100">
            <h3 className="text-sm font-medium text-slate-500 mb-2">Notes</h3>
            <p className="text-slate-700">{client.notes}</p>
          </div>
        )}
      </div>

      <ClientFiles clientId={clientId} linkedLeadId={client.linked_lead_id || ""} />

      <div className="grid gap-6 lg:grid-cols-2">
        <AppointmentsPanel title="Appointments" linkedClientId={clientId} defaultLocation={client.address || ""} />
        <NextStepsPanel title="Follow-Up / Next Steps" linkedClientId={clientId} />
      </div>

      <MessagesPanel
        clientId={clientId}
        name={client.name || [client.first_name, client.last_name].filter(Boolean).join(" ")}
        email={client.email}
        phone={client.phone}
      />

      <ContactHistoryPanel
        title="Communication & History"
        contactName={client.name || ""}
        linkedLeadId={client.linked_lead_id || ""}
        linkedClientId={clientId}
        sourceEntity="client"
      />

      {/* WIP Summary */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6">
        <div className="flex items-center gap-2 mb-4">
          <FileBarChart2 className="w-5 h-5 text-amber-500" />
          <h2 className="text-lg font-semibold text-slate-900">WIP Summary</h2>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-slate-50">
            <p className="text-sm text-slate-500">Active Projects</p>
            <p className="text-2xl font-bold text-slate-900">{activeProjects.length}</p>
          </div>
          <div className="p-4 rounded-xl bg-slate-50">
            <p className="text-sm text-slate-500">Total Contract Value</p>
            <p className="text-2xl font-bold text-slate-900">${(totalContractValue / 1000).toFixed(0)}K</p>
          </div>
          <div className="p-4 rounded-xl bg-slate-50">
            <p className="text-sm text-slate-500">Costs to Date</p>
            <p className="text-2xl font-bold text-slate-900">${(totalCosts / 1000).toFixed(0)}K</p>
          </div>
          <div className="p-4 rounded-xl bg-slate-50">
            <p className="text-sm text-slate-500">Billed to Date</p>
            <p className="text-2xl font-bold text-emerald-600">${(totalBilled / 1000).toFixed(0)}K</p>
          </div>
        </div>
      </div>

      {/* Projects */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-slate-900">Projects ({projects.length})</h2>
          <Button
            onClick={() => navigate(createPageUrl("Projects") + `?new=true&clientId=${clientId}`)}
            size="sm"
          >
            <Plus className="w-4 h-4 mr-1" />
            New Project
          </Button>
        </div>
        {projects.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} client={client} />
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
            <p className="text-slate-500">No projects for this contact yet</p>
          </div>
        )}
      </div>

      {/* Estimates */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-slate-900">Estimates ({estimates.length})</h2>
          <Button
            size="sm"
            onClick={() => navigate(createPageUrl(`EstimateDetail?new=true&client_id=${clientId}`))}
          >
            <Plus className="w-4 h-4 mr-1" />
            New Estimate
          </Button>
        </div>
        {estimates.length > 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  <th className="px-5 py-2.5 text-left">Estimate #</th>
                  <th className="px-5 py-2.5 text-left">Title</th>
                  <th className="px-5 py-2.5 text-left">Issue Date</th>
                  <th className="px-5 py-2.5 text-right">Total</th>
                  <th className="px-5 py-2.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {estimates.map(est => {
                  const st = ESTIMATE_STATUS[est.status] || ESTIMATE_STATUS.draft;
                  const Icon = st.icon;
                  return (
                    <tr
                      key={est.id}
                      className="border-b border-slate-100 last:border-0 hover:bg-amber-50/40 cursor-pointer transition-colors"
                      onClick={() => navigate(createPageUrl(`EstimateDetail?id=${est.id}`))}
                    >
                      <td className="px-5 py-3 font-mono text-xs text-slate-500">{est.estimate_number || "—"}</td>
                      <td className="px-5 py-3 font-medium text-slate-900">{est.title}</td>
                      <td className="px-5 py-3 text-slate-500">{est.issue_date || "—"}</td>
                      <td className="px-5 py-3 text-right font-semibold text-slate-900">
                        ${Number(est.total || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3 text-center">
                        <span className={cn("inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full", st.className)}>
                          <Icon className="w-3 h-3" /> {st.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
            <FileText className="w-8 h-8 text-slate-200 mx-auto mb-3" />
            <p className="text-slate-500 text-sm">No estimates for this contact yet</p>
          </div>
        )}
      </div>

      {/* Edit Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Contact</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleUpdateClient} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>First Name</Label>
                <Input
                  value={formData.first_name || ""}
                  onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                  className="mt-1.5"
                  placeholder="John"
                />
              </div>
              <div>
                <Label>Last Name</Label>
                <Input
                  value={formData.last_name || ""}
                  onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                  className="mt-1.5"
                  placeholder="Smith"
                />
              </div>
            </div>
            <div>
              <Label>Company <span className="font-normal text-slate-400">(optional)</span></Label>
              <Select
                value={formData.company || "__none__"}
                onValueChange={(v) => setFormData({ ...formData, company: v === "__none__" ? "" : v })}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue placeholder="— Select company —" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">— None —</SelectItem>
                  {companyProfiles.map(cp => (
                    <SelectItem key={cp.id} value={cp.name}>{cp.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Contact Person</Label>
              <Input
                value={formData.contact_person || ""}
                onChange={(e) => setFormData({ ...formData, contact_person: e.target.value })}
                className="mt-1.5"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Email</Label>
                <Input
                  type="email"
                  value={formData.email || ""}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label>Phone</Label>
                <Input
                  value={formData.phone || ""}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="mt-1.5"
                />
              </div>
            </div>
            <div>
              <Label>Address</Label>
              <Input
                value={formData.address || ""}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label>Status</Label>
              <Select value={formData.status || "active"} onValueChange={(v) => setFormData({ ...formData, status: v })}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="prospect">Prospect</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Notes</Label>
              <Textarea
                value={formData.notes || ""}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                className="mt-1.5"
                rows={3}
              />
            </div>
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
  );
}