import { useState, useEffect, useMemo } from "react";
import { base44 } from "@/api/base44Client";
import { syncClientContactToLeads } from "@/lib/leadConversion";
import { Link, useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import {
  Plus,
  Search,
  Mail,
  Phone,
  MapPin,
  MoreHorizontal,
  User,
  Building2,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import ClientWorkflowControl from "@/components/clients/ClientWorkflowControl";
import CompaniesView from "@/components/crm/CompaniesView";
import { useCompanyScope, scopeFilter } from "@/lib/companyScope";
import { confirmAction } from "@/components/ui/confirm-dialog";

const statusStyles = {
  active:   { label: "Active",   class: "bg-emerald-100 text-emerald-700" },
  inactive: { label: "Inactive", class: "bg-slate-100 text-slate-600" },
  prospect: { label: "Prospect", class: "bg-blue-100 text-blue-700" },
};

export default function Clients() {
  const navigate = useNavigate();
  const companyScope = useCompanyScope();
  const [clients, setClients]           = useState([]);
  const [projects, setProjects]         = useState([]);
  const [companyProfiles, setCompanyProfiles] = useState([]);
  const [loading, setLoading]           = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [customerTab, setCustomerTab] = useState(() => new URLSearchParams(window.location.search).get("tab") === "businesses" ? "businesses" : "people");
  const [selectedCompany, setSelectedCompany] = useState("__all__");
  const [isDialogOpen, setIsDialogOpen]   = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [duplicateError, setDuplicateError] = useState("");

  const [formData, setFormData] = useState({
    first_name: "", last_name: "", name: "", contact_person: "", email: "", phone: "",
    address: "", notes: "", status: "active", company: "",
  });

  useEffect(() => { loadData(); }, []);

  const loadData = async () => {
    try {
      const [clientsData, projectsData, profilesData] = await Promise.all([
        base44.entities.Client.list("-created_date"),
        base44.entities.Project.list(),
        base44.entities.CompanyProfile.list("name"),
      ]);

      // One-time backfill: assign customer_number to any client that doesn't have one
      const withoutNumber = clientsData.filter(c => !c.customer_number);
      if (withoutNumber.length) {
        let maxNum = clientsData.reduce((max, c) => {
          const n = parseInt((c.customer_number || "").replace(/\D/g, ""), 10);
          return isNaN(n) ? max : Math.max(max, n);
        }, 0);
        await Promise.all(
          withoutNumber.map(c => {
            maxNum += 1;
            const num = `CUST-${String(maxNum).padStart(4, "0")}`;
            c.customer_number = num;
            return base44.entities.Client.update(c.id, { customer_number: num }).catch(() => {});
          })
        );
      }

      setClients(clientsData);
      setProjects(projectsData);
      setCompanyProfiles(profilesData || []);
    } catch (error) {
      console.error("Error loading data:", error);
    } finally {
      setLoading(false);
    }
  };

  const getClientProjectCount = (clientId) =>
    projects.filter((p) => p.client_id === clientId).length;

  const scopedClients = useMemo(() => scopeFilter(clients, companyScope), [clients, companyScope]);

  const filtered = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return scopedClients.filter(c => {
      const matchesSearch =
        c.name?.toLowerCase().includes(q) ||
        c.contact_person?.toLowerCase().includes(q) ||
        c.email?.toLowerCase().includes(q) ||
        c.company?.toLowerCase().includes(q);
      const matchesCompany =
        selectedCompany === "__all__" ||
        (selectedCompany === "__none__" ? !c.company?.trim() : (c.company || "").trim() === selectedCompany);
      return matchesSearch && matchesCompany;
    });
  }, [scopedClients, searchQuery, selectedCompany]);

  // When viewing "all", group by company then unassigned
  const groups = useMemo(() => {
    if (selectedCompany !== "__all__") {
      return [{ company: null, items: filtered }];
    }
    const map = new Map();
    for (const c of filtered) {
      const key = (c.company || "").trim() || "__none__";
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(c);
    }
    const result = [];
    for (const cp of companyProfiles) {
      if (map.has(cp.name)) result.push({ company: cp.name, items: map.get(cp.name) });
    }
    if (map.has("__none__")) result.push({ company: null, items: map.get("__none__") });
    return result;
  }, [filtered, companyProfiles, selectedCompany]);

  const splitName = (fullName) => {
    const parts = (fullName || "").trim().split(/\s+/);
    return { first: parts[0] || "", last: parts.length > 1 ? parts.slice(1).join(" ") : "" };
  };

  const openNewDialog = () => {
    setDuplicateError("");
    setEditingClient(null);
    setFormData({
      first_name: "", last_name: "", name: "", contact_person: "", email: "", phone: "",
      address: "", notes: "", status: "active",
      company: selectedCompany !== "__all__" && selectedCompany !== "__none__" ? selectedCompany : "",
    });
    setIsDialogOpen(true);
  };

  const openEditDialog = (client) => {
    setDuplicateError("");
    setEditingClient(client);
    const { first, last } = splitName(client.name);
    setFormData({
      first_name: client.first_name || first,
      last_name: client.last_name || last,
      name: client.name || "",
      contact_person: client.contact_person || "",
      email: client.email || "",
      phone: client.phone || "",
      address: client.address || "",
      notes: client.notes || "",
      status: client.status || "active",
      company: client.company || "",
    });
    setIsDialogOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setDuplicateError("");
    // Compute full name from first + last
    const fullName = [formData.first_name, formData.last_name].filter(Boolean).join(" ").trim();
    if (!fullName) { setDuplicateError("First or last name is required."); return; }
    const normalizedName  = fullName.toLowerCase();
    const normalizedEmail = formData.email?.trim().toLowerCase();
    const duplicate = clients.find((c) => c.id !== editingClient?.id && (
      (c.name || "").trim().toLowerCase() === normalizedName ||
      (normalizedEmail && c.email?.trim().toLowerCase() === normalizedEmail)
    ));
    if (duplicate) {
      setDuplicateError(
        (duplicate.name || "").trim().toLowerCase() === normalizedName
          ? `A contact named "${duplicate.name}" already exists.`
          : `A contact with email "${duplicate.email}" already exists.`
      );
      return;
    }
    const payload = {
      ...formData,
      name: fullName,
      first_name: formData.first_name.trim(),
      last_name: formData.last_name.trim(),
      sync_locked: true,
    };
    if (editingClient) {
      await base44.entities.Client.update(editingClient.id, payload);
      await syncClientContactToLeads(editingClient.id, payload, editingClient.name);
    } else {
      // Auto-assign next customer number
      const maxNum = clients.reduce((max, c) => {
        const n = parseInt((c.customer_number || "").replace(/\D/g, ""), 10);
        return isNaN(n) ? max : Math.max(max, n);
      }, 0);
      payload.customer_number = `CUST-${String(maxNum + 1).padStart(4, "0")}`;
      await base44.entities.Client.create(payload);
    }
    setIsDialogOpen(false);
    loadData();
  };

  const handleDelete = async (id) => {
    if (await confirmAction("Are you sure you want to delete this contact?")) {
      await base44.entities.Client.delete(id);
      loadData();
    }
  };

  if (customerTab === "businesses") {
    return (
      <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-4">
        <button type="button" onClick={() => setCustomerTab("people")} className="text-sm font-medium text-amber-700">Customers</button>
        <h1 className="text-2xl font-bold text-slate-900">Businesses</h1>
        <p className="text-sm text-slate-500">A customer’s company. This is not a brand you operate, and it is not the workspace.</p>
        <CompaniesView />
      </div>
    );
  }

  if (loading) return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="mb-2 flex gap-2">
            <button type="button" className="rounded-xl bg-slate-900 px-3 py-1.5 text-sm font-medium text-white">People</button>
            <button type="button" onClick={() => setCustomerTab("businesses")} className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-600">Businesses</button>
          </div>
          <h1 className="text-2xl lg:text-3xl font-bold text-slate-900 tracking-tight">Customers</h1>
          <p className="text-slate-500 mt-1">{scopedClients.length} customers</p>
        </div>
        <Button
          onClick={openNewDialog}
          className="bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white shadow-lg shadow-orange-500/25"
        >
          <Plus className="w-4 h-4 mr-2" />
          Add Contact
        </Button>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
        <Input
          placeholder="Search contacts..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-10 bg-white border-slate-200 rounded-xl h-11"
        />
      </div>

      {/* Company filter dropdown */}
      <div className="flex items-center gap-3 max-w-xs">
        <Building2 className="w-4 h-4 text-slate-400 flex-shrink-0" />
        <Select value={selectedCompany} onValueChange={setSelectedCompany}>
          <SelectTrigger className="bg-white border-slate-200 rounded-xl h-10">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All Companies</SelectItem>
            {companyProfiles.map(cp => (
              <SelectItem key={cp.id} value={cp.name}>{cp.name}</SelectItem>
            ))}
            {clients.some(c => !c.company?.trim()) && (
              <SelectItem value="__none__">No Company</SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>

      {/* Contact groups */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-4">
            <User className="w-8 h-8 text-slate-400" />
          </div>
          <h3 className="font-semibold text-slate-900 mb-2">No contacts found</h3>
          <p className="text-slate-500 mb-4">
            {searchQuery ? "Try a different search term" : "Add your first contact to get started"}
          </p>
          {!searchQuery && (
            <Button onClick={openNewDialog} className="bg-gradient-to-r from-amber-500 to-orange-500">
              <Plus className="w-4 h-4 mr-2" /> Add Contact
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {groups.map(({ company, items }) => (
            <div key={company ?? "__none__"}>
              {/* Company header (only when showing "All People") */}
              {selectedCompany === "__all__" && (
                <div className="flex items-center gap-2 mb-3">
                  {company ? (
                    <>
                      <Building2 className="w-4 h-4 text-amber-500" />
                      <h2 className="text-sm font-semibold text-slate-700">{company}</h2>
                    </>
                  ) : (
                    <>
                      <User className="w-4 h-4 text-slate-400" />
                      <h2 className="text-sm font-semibold text-slate-400">No Company</h2>
                    </>
                  )}
                  <span className="text-xs text-slate-400">({items.length})</span>
                  <div className="flex-1 h-px bg-slate-100 ml-1" />
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {items.map((client) => {
                  const status = statusStyles[client.status] || statusStyles.active;
                  const projectCount = getClientProjectCount(client.id);
                  return (
                    <div
                      key={client.id}
                      className="bg-white rounded-2xl border border-slate-200 p-5 hover:shadow-lg hover:shadow-slate-200/50 transition-all duration-300 group"
                    >
                      <div className="flex items-start justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-full bg-gradient-to-br from-amber-100 to-orange-100 flex items-center justify-center flex-shrink-0">
                            <span className="text-lg font-bold text-amber-600">
                              {(client.first_name || client.name)?.charAt(0)?.toUpperCase() || "?"}
                            </span>
                          </div>
                          <div>
                            <h3 className="font-semibold text-slate-900 leading-tight">{client.name}</h3>
                            {client.customer_number && (
                              <p className="text-xs text-slate-400 font-mono mt-0.5">{client.customer_number}</p>
                            )}
                            {client.company && selectedCompany === "__all__" && (
                              <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                                <Building2 className="w-3 h-3" />{client.company}
                              </p>
                            )}
                            {client.contact_person && (
                              <p className="text-xs text-slate-400 mt-0.5">{client.contact_person}</p>
                            )}
                          </div>
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="opacity-0 group-hover:opacity-100 transition-opacity">
                              <MoreHorizontal className="w-4 h-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => openEditDialog(client)}>Edit</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleDelete(client.id)} className="text-rose-600">Delete</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      <div className="space-y-2 mb-4">
                        {client.email && (
                          <div className="flex items-center gap-2 text-sm text-slate-500">
                            <Mail className="w-4 h-4 flex-shrink-0" />
                            <span className="truncate">{client.email}</span>
                          </div>
                        )}
                        {client.phone && (
                          <div className="flex items-center gap-2 text-sm text-slate-500">
                            <Phone className="w-4 h-4 flex-shrink-0" />
                            <span>{client.phone}</span>
                          </div>
                        )}
                        {client.address && (
                          <div className="flex items-center gap-2 text-sm text-slate-500">
                            <MapPin className="w-4 h-4 flex-shrink-0" />
                            <span className="truncate">{client.address}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge className={cn("font-medium", status.class)}>{status.label}</Badge>
                          <ClientWorkflowControl client={client} onUpdated={loadData} />
                        </div>
                        <Link
                          to={createPageUrl(`ClientDetail?id=${client.id}`)}
                          className="flex items-center gap-1 text-sm text-amber-600 hover:text-amber-700 font-medium"
                        >
                          {projectCount} project{projectCount !== 1 ? "s" : ""}
                          <ChevronRight className="w-4 h-4" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingClient ? "Edit Contact" : "Add New Contact"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>First Name *</Label>
                <Input
                  placeholder="John"
                  value={formData.first_name}
                  onChange={(e) => { setDuplicateError(""); setFormData({ ...formData, first_name: e.target.value }); }}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label>Last Name</Label>
                <Input
                  placeholder="Smith"
                  value={formData.last_name}
                  onChange={(e) => { setDuplicateError(""); setFormData({ ...formData, last_name: e.target.value }); }}
                  className="mt-1.5"
                />
              </div>
            </div>
            {duplicateError && (
              <p className="text-sm text-rose-600 -mt-2">{duplicateError}</p>
            )}
            <div>
              <Label className="text-slate-500">Company <span className="font-normal text-slate-400">(optional)</span></Label>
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
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Email</Label>
                <Input
                  type="email"
                  value={formData.email}
                  onChange={(e) => { setDuplicateError(""); setFormData({ ...formData, email: e.target.value }); }}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label>Phone</Label>
                <Input
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="mt-1.5"
                />
              </div>
            </div>
            <div>
              <Label>Address</Label>
              <Input
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label>Status</Label>
              <Select value={formData.status} onValueChange={(v) => setFormData({ ...formData, status: v })}>
                <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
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
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                className="mt-1.5"
                rows={3}
              />
            </div>
            <div className="flex justify-end gap-3 pt-4">
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>Cancel</Button>
              <Button type="submit" className="bg-gradient-to-r from-amber-500 to-orange-500">
                {editingClient ? "Update" : "Create"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
