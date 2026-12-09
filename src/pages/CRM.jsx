import { useState } from "react";
import { Kanban, BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils";
import LeadList from "@/components/crm/LeadList";
import SalesDashboard from "./SalesDashboard";

const tabs = [
  { key: "board", label: "Board", icon: Kanban },
  { key: "sales", label: "Sales", icon: BarChart3 },
];

export default function CRM() {
  const urlParams = new URLSearchParams(window.location.search);
  const requested = urlParams.get("tab");
  const initial = requested === "sales" ? "sales" : "board";
  const [activeTab, setActiveTab] = useState(initial);

  return (
    <div className="space-y-6">
      <div className="px-6 pt-6 lg:px-8 lg:pt-8">
        <div className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">Leads</p>
            <h1 className="mt-1 text-3xl font-bold text-slate-900">{activeTab === "sales" ? "Sales" : "Leads"}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {activeTab === "sales"
                ? "One view of new leads, estimates, and pipeline value."
                : "One board. Stages are the list in Settings."}
            </p>
          </div>
          <div className="flex gap-2">
            {tabs.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium",
                  activeTab === key ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600"
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {activeTab === "sales" ? <SalesDashboard /> : <LeadList />}
    </div>
  );
}
