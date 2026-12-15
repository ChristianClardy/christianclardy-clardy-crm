import { useProjectProfit } from "@/lib/estimatedProfit";
import { formatProfitMoney, profitDisplay } from "@/lib/projectProfit";

// Same card on the AP tab and the Cashflow tab so the two never disagree.
export default function EstimatedProfitCard({ project }) {
  const { result } = useProjectProfit(project);
  const view = result ? profitDisplay(result) : null;
  const negative = result?.amount < 0;
  const coNote = result?.changeOrderSell
    ? ` · includes ${formatProfitMoney(result.changeOrderSell)} approved change orders`
    : "";
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
      <p className="text-xs text-slate-500 uppercase tracking-wider font-medium mb-1">Estimated Profit</p>
      {!view ? (
        <p className="text-xl font-bold text-slate-300">…</p>
      ) : view.missing ? (
        <p className="text-xl font-bold text-slate-400">No estimate</p>
      ) : (
        <p className={`text-xl font-bold ${negative ? "text-rose-600" : "text-emerald-700"}`}>
          {view.money}
          {view.percent && <span className="ml-1.5 text-sm font-semibold text-slate-500">{view.percent}</span>}
        </p>
      )}
      <p className="text-[11px] text-slate-400 mt-1">
        {!view ? "Sold price − estimate cost" : `${view.note}${view.missing ? "" : coNote}`}
      </p>
    </div>
  );
}
