// Safe, shared table column configuration. Only column names/prefixes are preferences.
const TABLE_BUILTIN = ["issue","status","priority","area","state","updated","labels"];
export const ISSUE_CARD_COLUMNS = "issue,status,priority,area,updated,labels";
export const ISSUE_BOARD_COLUMNS = "issue,status,priority,area,state,updated,labels";

export function normalizeIssueColumns(value, fallback = ISSUE_CARD_COLUMNS) {
  const keys = (Array.isArray(value) ? value : String(value ?? fallback).split(","))
    .map(key => String(key).trim().toLowerCase())
    .filter(key => TABLE_BUILTIN.includes(key) || /^field:[a-z0-9][a-z0-9_.-]{0,39}$/.test(key));
  const result = [...new Set(keys)].slice(0, 10);
  if (!result.includes("issue")) result.unshift("issue");
  return result.slice(0, 10);
}

export function issueColumnText(row, key, prefix = "status", conflict = "Conflicting labels") {
  if (key === "issue") return row.title || "";
  if (key === "updated") return typeof row.updated === "string" && Number.isFinite(Date.parse(row.updated)) ? row.updated.slice(0, 10) : "";
  if (key === "state") return row.state === "CLOSED" ? "CLOSED" : "OPEN";
  const labels = (Array.isArray(row.labels) ? row.labels : []).map(label => String(label?.name || "")).filter(Boolean);
  if (key === "labels") return labels.join(", ");
  const field = key === "status" ? prefix : key.startsWith("field:") ? key.slice(6) : key;
  const start = field.toLowerCase() + ":";
  const values = [...new Set(labels.filter(label => label.toLowerCase().startsWith(start)).map(label => label.slice(start.length).trim()).filter(Boolean))];
  return key === "status" && values.length > 1 ? conflict : values.join(", ");
}

export function visibleIssueColumns(columns, rows, prefix, hideEmpty = true, showLabels = true) {
  return columns.filter(key => (showLabels || key !== "labels") &&
    (!hideEmpty || ["issue", "status", "state"].includes(key) || rows.some(row => issueColumnText(row, key, prefix))));
}

export function issueColumnTitle(key, copy) {
  return key.startsWith("field:") ? key.slice(6) : ({ issue:copy.issue, status:copy.groupStatus || copy.status,
    priority:copy.priority, area:copy.area, state:copy.state, updated:copy.updated, labels:copy.label || copy.labels })[key] || key;
}
