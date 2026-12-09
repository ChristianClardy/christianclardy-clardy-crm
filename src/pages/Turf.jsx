import { useEffect, useState } from "react";
import { DISTRIBUTION_MODULE, INSTALL_MODULE, isTurfBrand, TURF_COMPANY_NAME } from "@/lib/turf/constants";
import { supabase } from "@/lib/supabase";
import { useTenant } from "@/lib/TenantContext";
import { applyCustomer, applyJob, applyOrder, applyPayment, applyProduct, applyPurchase, applySettings, removePurchase } from "@/lib/turf/model";
import { isMissingTurfSchema, loadTurf, persistSchedulePatch, recordPayment, saveCustomer, saveJob, saveOrder, saveProduct, savePurchase, deletePurchase, saveSettings } from "@/lib/turf/queries";
import { applySchedulePatch } from "@/lib/turf/schedule";
import { useRolePermissions } from "@/lib/useRolePermissions";
import TurfWorkspace from "@/components/turf/TurfWorkspace";

export default function Turf({ presentation = "module", company: companyProp = null, companyName = TURF_COMPANY_NAME }) {
  const { readOnly, loading: roleLoading } = useRolePermissions();
  const tenant = useTenant();
  const moduleEnabled = typeof tenant.moduleEnabled === "function" ? tenant.moduleEnabled : () => true;
  const modules = { install: moduleEnabled(INSTALL_MODULE), distribution: moduleEnabled(DISTRIBUTION_MODULE) };
  const [access, setAccess] = useState(undefined);
  const [model, setModel] = useState(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const refresh = async () => {
    const data = await loadTurf(model?.company || companyProp);
    setModel(data);
  };

  useEffect(() => {
    let live = true;
    (async () => {
      let company = companyProp;
      if (!company?.id) {
        const { data, error: companyError } = await supabase.from("company_profiles").select("id, name, address, organization_id, invoice_company_name");
        if (companyError) throw companyError;
        company = (data || []).find((row) => isTurfBrand(row)) || null;
      }
      if (!live) return;
      const visible = !!company;
      setAccess(visible ? { companyIds: [company.id] } : { companyIds: [] });
      if (!visible) return;
      try {
        const data = await loadTurf(company);
        if (!live) return;
        setModel(data);
      } catch (err) {
        if (!live) return;
        if (isMissingTurfSchema(err)) setPending(true);
        else setError(err?.message || `Could not load ${company.name || TURF_COMPANY_NAME}.`);
      }
    })().catch((err) => { if (live) setError(err?.message || "Could not load this company."); });
    return () => { live = false; };
  }, [companyProp]);

  if (access === undefined || roleLoading) return <Spinner />;
  if (!access.companyIds?.length) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <h1 className="text-lg font-semibold text-slate-900">Turf&apos;n Texas is not on your account</h1>
        <p className="mt-2 text-sm text-slate-500">Only people assigned to Turf&apos;n Texas, and the owner, can open this.</p>
      </div>
    );
  }
  if (!modules.install && !modules.distribution) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <h1 className="text-lg font-semibold text-slate-900">Install and distribution are turned off</h1>
        <p className="mt-2 text-sm text-slate-500">An admin can turn those modules on in Settings → Workspace. Install is the crew board. Distribution is wholesale orders and deliveries.</p>
      </div>
    );
  }
  if (pending) {
    return (
      <div className="mx-auto max-w-xl p-10">
        <h1 className="text-lg font-semibold text-slate-900">Turf&apos;n Texas is not in the database yet</h1>
        <p className="mt-2 text-sm text-slate-600">Apply <span className="font-medium">065_multi_tenant_foundation.sql</span> first, then <span className="font-medium">066_turf_texas.sql</span>. Neither file has been run. After both are approved, this page loads the catalog and the Midland order.</p>
      </div>
    );
  }
  if (error) return <div className="mx-auto max-w-xl p-10 text-sm text-red-700">{error}</div>;
  if (!model) return <Spinner />;

  const run = async (work) => {
    setError("");
    try {
      await work();
      await refresh();
    } catch (err) {
      setError(err?.message || "That change did not save.");
    }
  };

  return (
    <>
      {error && <div className="mx-auto mt-4 max-w-screen-2xl px-6 text-sm text-red-700">{error}</div>}
      {model.schemaReady === false && <div className="mx-auto mt-4 max-w-screen-2xl px-6 text-sm text-amber-800">The schedule is reading Turf&apos;n Texas projects and sold leads already in the database. Wholesale orders, the price catalog, and saved schedule edits wait on migration 066, which has not been applied.</div>}
      {!model.company && <div className="mx-auto mt-4 max-w-screen-2xl px-6 text-sm text-amber-800">The Turf&apos;n Texas company id was not found on company profiles. New rows cannot be saved until that company exists.</div>}
      <TurfWorkspace
        model={model}
        readOnly={readOnly}
        modules={modules}
        brand="turf"
        companyName={model.company?.name || companyName}
        eyebrow={model.company?.name || companyName}
        title={presentation === "operations" ? "Operations" : "Install and distribution"}
        description={presentation === "operations"
          ? "Schedule, unscheduled jobs, and distribution for this company. Distribution lists this company's orders and products. Payments recorded here are the money collected. A price that is not on file stays blank."
          : "Install jobs and wholesale material orders stay on Turf'n Texas. Payments recorded here are the money collected. A price that is not on file stays blank."}
        onSchedulePatch={(entry, patch) => run(() => persistSchedulePatch(model, entry, patch))}
        onSaveJob={(job) => run(() => saveJob(model.company, job))}
        onSaveOrder={(order, lines) => run(() => saveOrder(model.company, order, lines))}
        onSaveCustomer={(customer) => run(() => saveCustomer(model.company, customer))}
        onSaveProduct={(product) => run(() => saveProduct(model.company, product))}
        onSavePurchase={(purchase) => run(() => savePurchase(model.company, purchase))}
        onDeletePurchase={(id) => run(() => deletePurchase(model.company, id))}
        onSaveSettings={(settings) => run(() => saveSettings(model.company, settings))}
        onRecordPayment={(payload) => run(() => recordPayment(model.company, payload))}
      />
    </>
  );
}

function Spinner() {
  return <div className="flex justify-center py-20"><div className="h-6 w-6 animate-spin rounded-full border-4 border-amber-500 border-t-transparent" /></div>;
}

export function previewHandlers(setModel) {
  return {
    onSchedulePatch: (entry, patch) => setModel((model) => applySchedulePatch(model, entry, patch)),
    onSaveJob: (job) => setModel((model) => applyJob(model, job)),
    onSaveOrder: (order, lines) => setModel((model) => applyOrder(model, order, lines)),
    onSaveCustomer: (customer) => setModel((model) => applyCustomer(model, customer)),
    onSaveProduct: (product) => setModel((model) => applyProduct(model, product)),
    onSavePurchase: (purchase) => setModel((model) => applyPurchase(model, purchase)),
    onDeletePurchase: (id) => setModel((model) => removePurchase(model, id)),
    onSaveSettings: (settings) => setModel((model) => applySettings(model, settings)),
    onRecordPayment: (payload) => setModel((model) => applyPayment(model, {
      amount_received: Number(payload.amount) || 0,
      payment_date: payload.date || null,
      payment_method: payload.method || "Check",
      reference_number: payload.reference || "",
      notes: payload.notes || "",
      linked_job_id: payload.projectId || null,
      turf_order_id: payload.orderId || null,
      turf_install_job_id: payload.installJobId || null,
    })),
  };
}
