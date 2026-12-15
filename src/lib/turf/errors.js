// The words to show when a turf query fails. This is the database's own
// message. It does not guess that a migration file was never applied.
export function describeLoadError(error) {
  const parts = [error?.message, error?.details, error?.hint]
    .map((part) => (part == null ? "" : String(part).trim()))
    .filter(Boolean);
  const unique = [];
  for (const part of parts) {
    if (!unique.some((item) => item === part || item.includes(part))) unique.push(part);
  }
  const text = unique.join(" ") || "Could not load this company.";
  const code = error?.code ? String(error.code) : "";
  if (code && !text.includes(code)) return `${text} (${code})`;
  return text;
}
