// estimates.title is NOT NULL and has no default. A blank box is stored as
// null by cleanForWrite ("" → null), which the insert rejects. Use the
// title the user typed, otherwise "<client or project> Estimate <date>".
export function estimateTitle({ title, clientName, projectName, issueDate } = {}) {
  const entered = typeof title === "string" ? title.trim() : "";
  if (entered) return entered;
  const who = String(clientName || projectName || "").trim();
  const day = (issueDate && String(issueDate).slice(0, 10)) || new Date().toISOString().slice(0, 10);
  return who ? `${who} Estimate ${day}` : `Estimate ${day}`;
}
