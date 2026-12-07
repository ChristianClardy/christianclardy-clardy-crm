import { useProjectProfit } from "@/lib/estimatedProfit";
import { actualSoFar, formatProfitMoney, profitDisplay } from "@/lib/projectProfit";

// Project Detail financials. Gross margin is sold price minus estimate cost.
// "Actual so far" is billed minus costs and is not labeled as margin.
export default function ProjectMarginLines({ project }) {
  const { result } = useProjectProfit(project);
  const view = result ? profitDisplay(result) : null;
  const tone = !view || view.missing ? "text-slate-400" : result.amount < 0 ? "text-rose-600" : "text-emerald-600";
  return (
    <>
      <div className="pt-3 border-t border-slate-100">
        <div className="flex justify-between gap-3">
          <span className="text-slate-500">Gross Margin</span>
          <span className={`font-semibold text-right ${!view ? "text-slate-300" : tone}`}>
            {!view ? "…" : view.missing ? "No estimate" : view.text}
          </span>
        </div>
        {view && !view.missing && (
          <p className="text-[11px] text-slate-400 text-right mt-0.5">{view.note}</p>
        )}
        {result?.changeOrderSell ? (
          <p className="text-[11px] text-slate-400 text-right mt-0.5">
            Sold price includes {formatProfitMoney(result.changeOrderSell)} in approved change orders
            {result.changeOrderCost ? ` (${formatProfitMoney(result.changeOrderCost)} cost)` : ""}
          </p>
        ) : null}
      </div>
      <div>
        <div className="flex justify-between gap-3">
          <span className="text-slate-500">Actual so far</span>
          <span className="font-semibold text-slate-900">{formatProfitMoney(actualSoFar(project))}</span>
        </div>
        <p className="text-[11px] text-slate-400 text-right mt-0.5">Billed to date − costs to date</p>
      </div>
    </>
  );
}
