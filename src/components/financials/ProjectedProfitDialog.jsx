import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatMarginPercent, formatProfitMoney, projectProfit } from "@/lib/projectProfit";

// Defined outside the dialog so its inputs keep focus while typing.
function Option({ value, mode, setMode, title, children }) {
  return (
    <label className={cn("block rounded-xl border p-3 cursor-pointer", mode === value ? "border-amber-400 bg-amber-50" : "border-slate-200 hover:bg-slate-50")}>
      <div className="flex items-center gap-2">
        <input type="radio" checked={mode === value} onChange={() => setMode(value)} />
        <span className="font-medium text-slate-900 text-sm">{title}</span>
      </div>
      {mode === value && children && <div className="mt-2 pl-6">{children}</div>}
    </label>
  );
}

// How this job's profit is figured (src/lib/projectProfit.js):
//   From the estimate → sold price − estimate cost
//   Manual override   → projects.projected_profit_override
// The builder fee stays on the project for contracts and draws. This dialog
// does not write it, and it is not profit.
export default function ProjectedProfitDialog({ project, open, onClose, onSaved }) {
  const baseContract = Number(project?.contract_value) || 0;
  const changeOrders = Number(project?.approved_change_orders_total) || 0;
  const sold = baseContract + changeOrders;
  const [mode, setMode] = useState("estimate");
  const [custom, setCustom] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !project) return;
    const current = projectProfit({ project });
    setMode(current.basis === "override" ? "custom" : "estimate");
    setCustom(project.projected_profit_override != null ? String(project.projected_profit_override) : "");
  }, [open, project?.id]);

  const customAmount = Number(custom);
  const preview = projectProfit({
    project: {
      ...project,
      projected_profit_override: mode === "custom" ? (Number.isFinite(customAmount) ? customAmount : 0) : null,
    },
  });
  const previewView = preview.amount == null ? "No estimate" : `${formatProfitMoney(preview.amount)}${formatMarginPercent(preview.margin) ? ` (${formatMarginPercent(preview.margin)})` : ""}`;
  const invalid = mode === "custom" && (custom.trim() === "" || !Number.isFinite(customAmount));

  const save = async () => {
    setSaving(true);
    try {
      await base44.entities.Project.update(project.id, {
        projected_profit_override: mode === "custom" ? customAmount : null,
      });
      onSaved?.();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Projected profit: {project?.name}</DialogTitle></DialogHeader>
        <p className="text-sm text-slate-500 -mt-1">
          Sold price {formatProfitMoney(baseContract)}
          {changeOrders !== 0 && <> + {formatProfitMoney(changeOrders)} approved change orders = {formatProfitMoney(sold)}</>}
          {Number(project?.builder_fee) > 0 && <span className="block mt-1">Builder fee {formatProfitMoney(project.builder_fee)} is part of the contract, not profit.</span>}
        </p>
        <div className="space-y-2">
          <Option value="estimate" mode={mode} setMode={setMode} title="From the estimate (sold price − estimate cost)" />
          <Option value="custom" mode={mode} setMode={setMode} title="Manual override">
            <Label className="text-xs">Projected profit ($)</Label>
            <Input type="number" step="0.01" value={custom} onChange={(e) => setCustom(e.target.value)} className="mt-1 h-9" placeholder="e.g. after a concession" autoFocus />
          </Option>
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm flex justify-between gap-3">
          <span className="text-slate-600">{preview.basis === "override" ? "Manual override" : preview.basis === "no_estimate" ? "No estimate" : "Projected profit"}</span>
          <span className="font-semibold text-slate-900 text-right">{previewView}</span>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving || invalid} className="bg-slate-900 text-white">
            {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
