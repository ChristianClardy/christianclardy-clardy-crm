import { useEstimatedProfit } from "@/lib/estimatedProfit";

function money(n) {
  const v = Number(n) || 0;
  const cents = Math.round(v * 100) % 100 !== 0;
  const text = Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 });
  return v < 0 ? `-$${text}` : `$${text}`;
}

// Same card on the AP tab and the Cashflow tab so the two never disagree.
export default function EstimatedProfitCard({ project }) {
  const { loading, result } = useEstimatedProfit(project);
  const missing = !loading && result?.profit == null;
  const profit = result?.profit;
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm" title="Sold − Estimate cost">
      <p className="text-xs text-slate-500 uppercase tracking-wider font-medium mb-1">Estimated Profit</p>
      {loading ? (
        <p className="text-xl font-bold text-slate-300">…</p>
      ) : missing ? (
        <p className="text-xl font-bold text-slate-400">No estimate</p>
      ) : (
        <p className={`text-xl font-bold ${profit < 0 ? "text-rose-600" : "text-emerald-700"}`}>{money(profit)}</p>
      )}
      <p className="text-[11px] text-slate-400 mt-1">Sold − Estimate cost</p>
    </div>
  );
}
