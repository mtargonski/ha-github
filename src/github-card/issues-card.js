// A read-only admin dashboard card. No private data is stored in HA entities or browser storage.
import { esc } from "./helpers.js";
import { normalizeLaneOrder, orderedLanes, DEFAULT_STATUS_ORDER, friendlyLane, safeLabelColor, uniqueLaneColor } from "../shared/issue-view.js";
import { ISSUE_CARD_COLUMNS, normalizeIssueColumns, issueColumnText, visibleIssueColumns, issueColumnTitle } from "../shared/issue-table.js";

const ISSUES_COPY = {
  en: { title: "GitHub issues", refresh: "Refresh", loading: "Loading issues…", empty: "No open issues", denied: "Administrator access required.", error: "Could not load issues.", partial: "Some data could not be loaded.", showing: "Showing", updated: "Updated", repository: "Repository (owner/name, empty = all)", limit: "Maximum issues", interval: "Refresh interval (minutes)", labels: "Show labels", cardTitle: "Title", groupStatus: "Status", priority: "Priority", group: "Group by label prefix", prefix: "Status label prefix", conflict: "Conflicting labels", unassigned: "No readable status", filters: "Show filters", search: "Search issues", all: "All", area: "Area", clear: "Clear filters", compact: "Compact rows", noResults: "No matching issues", sort: "Sort by priority", collapse: "Collapse groups by default", viewMode: "View mode", auto: "Automatic", vertical: "List", table: "Table", compactView: "Compact", label: "Label", issue: "Issue", showViewSwitch: "Show view switch", tableColumns: "Table columns (comma separated)", hideEmptyColumns: "Hide empty optional columns", state: "Issue state", open: "Open", closed: "Closed" },
  pl: { title: "Zgłoszenia GitHub", refresh: "Odśwież", loading: "Pobieranie zgłoszeń…", empty: "Brak otwartych zgłoszeń", denied: "Wymagany dostęp administratora.", error: "Nie udało się pobrać zgłoszeń.", partial: "Nie udało się pobrać części danych.", showing: "Wyświetlono", updated: "Aktualizacja", repository: "Repozytorium (właściciel/nazwa, puste = wszystkie)", limit: "Maksymalna liczba zgłoszeń", interval: "Odświeżanie (minuty)", labels: "Pokaż etykiety", cardTitle: "Tytuł", groupStatus: "Status", priority: "Priorytet", group: "Grupuj według prefiksu etykiet", prefix: "Prefiks etykiet statusu", conflict: "Sprzeczne etykiety", unassigned: "Brak dostępnego statusu", filters: "Pokaż filtry", search: "Szukaj zgłoszeń", all: "Wszystkie", area: "Obszar", clear: "Wyczyść filtry", compact: "Kompaktowe wiersze", noResults: "Brak pasujących zgłoszeń", sort: "Sortuj według priorytetu", collapse: "Domyślnie zwijaj grupy", viewMode: "Tryb widoku", auto: "Automatyczny", vertical: "Lista pionowa", table: "Tabela", compactView: "Kompaktowy", label: "Etykieta", issue: "Zgłoszenie", showViewSwitch: "Pokaż przełącznik widoku", tableColumns: "Kolumny tabeli (oddzielone przecinkami)", hideEmptyColumns: "Ukryj puste kolumny opcjonalne", state: "Stan zgłoszenia", open: "Otwarte", closed: "Zamknięte" },
};
const issueCopy = (hass) => ISSUES_COPY[(hass?.locale?.language || hass?.language || "en").split("-")[0]] || ISSUES_COPY.en;
const issueRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const issueInt = (value, fallback, min, max) => Number.isInteger(Number(value)) && value !== "" && value != null
  ? Math.min(max, Math.max(min, Number(value))) : fallback;

export function issueCardConfig(config) {
  const repository = String(config.repository || "").trim();
  if (repository && !issueRepo.test(repository)) throw new Error("Repository must be owner/name");
  return { ...config, repository, status_prefix: normalizePrefix(config.status_prefix), status_order: normalizeLaneOrder(config.status_order), table_columns: normalizeIssueColumns(config.table_columns), hide_empty_columns: config.hide_empty_columns !== false, max_issues: issueInt(config.max_issues, 20, 1, 100),
    refresh_minutes: issueInt(config.refresh_minutes, 5, 1, 60), show_labels: config.show_labels !== false, group_by_status: config.group_by_status === true, show_filters: config.show_filters !== false, compact: config.compact === true, view_mode: ["auto", "list", "vertical", "compact", "table"].includes(config.view_mode) ? (config.view_mode === "vertical" ? "list" : config.view_mode) : config.compact === true ? "compact" : config.compact === false ? "list" : "auto", show_view_switch: config.show_view_switch !== false, sort_by_priority: config.sort_by_priority === true, collapse_groups: config.collapse_groups === true };
}

export function issueCardRows(rows, repository, limit) {
  const unique = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || !issueRepo.test(row.repo || "") || !Number.isSafeInteger(row.number) || row.number < 1) continue;
    if (repository && row.repo.toLowerCase() !== repository.toLowerCase()) continue;
    const key = row.repo.toLowerCase() + "#" + row.number;
    if (!unique.has(key) || String(row.updated || "") > String(unique.get(key).updated || "")) unique.set(key, row);
  }
  return [...unique.values()].sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || ""))).slice(0, limit);
}

export function normalizePrefix(value) {
  const prefix = String(value ?? "status").trim().replace(/:$/, "").toLowerCase();
  return /^[a-z0-9][a-z0-9_.-]{0,39}$/.test(prefix) ? prefix : "status";
}
export function prefixValues(row, prefix = "status") {
  const start = normalizePrefix(prefix) + ":";
  return [...new Set(issueLabels(row).filter(name => name.toLowerCase().startsWith(start)).map(name => name.slice(start.length).trim()).filter(Boolean))].sort();
}
export const labelGroup = (row, prefix = "status") => {
  const values = prefixValues(row, prefix);
  return values.length > 1 ? "__label_conflict__" : values[0] || "";
};
const issueValue = (row, key, prefix = "status") => labelGroup(row, key === "status" ? prefix : key);
const statusOrder = DEFAULT_STATUS_ORDER;
const priorityOrder = ["critical", "high", "normal", "low"];
const issueLabels = (row) => (Array.isArray(row.labels) ? row.labels : []).map((label) => String(label?.name || "")).filter(Boolean);
const issueAreas = (row) => issueLabels(row).filter((name) => name.startsWith("area:"));
export function issueOrder(values, order = []) {
  const ranks = new Map((Array.isArray(order) ? order : []).map((name, i) => [name, i]));
  return [...new Set(values)].sort((a, b) => a === b ? 0 : !a ? 1 : !b ? -1 :
    (ranks.get(a) ?? Infinity) === (ranks.get(b) ?? Infinity) ? a.localeCompare(b) : (ranks.get(a) ?? Infinity) - (ranks.get(b) ?? Infinity));
}
export function issueFilterRows(rows, filters = {}, priorityOrder = [], sortPriority = false, prefix = "status") {
  const query = String(filters.search || "").trim().toLowerCase();
  const result = rows.filter((row) => {
    if (filters.status && issueValue(row, "status", prefix) !== filters.status) return false;
    if (filters.priority && issueValue(row, "priority") !== filters.priority) return false;
    if (filters.area && !issueAreas(row).includes(filters.area)) return false;
    if (filters.label && !issueLabels(row).includes(filters.label)) return false;
    return !query || [row.title, row.repo, "#" + row.number, ...(Array.isArray(row.labels) ? row.labels.map((label) => label?.name) : [])].join(" ").toLowerCase().includes(query);
  });
  if (sortPriority) {
    const ranks = new Map(issueOrder(result.map((row) => issueValue(row, "priority")), priorityOrder).map((value, i) => [value, i]));
    result.sort((a, b) => ranks.get(issueValue(a, "priority")) - ranks.get(issueValue(b, "priority")));
  }
  return result;
}

// Auto mode measures the card container, not the browser viewport.
export function issueLayout(mode, width) {
  if (mode === "vertical") return "list";
  if (mode !== "auto") return mode;
  return width >= 820 ? "table" : width > 0 && width < 420 ? "compact" : "list";
}

export class GitHubIssuesCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._seq = 0;
    this._visible = false;
    this._rows = [];
    this._filters = {};
    this._collapsed = new Map();
    this._visibilityChange = () => this._syncVisibility();
  }

  static getStubConfig() { return { type: "custom:github-issues-card", max_issues: 10 }; }
  static getConfigElement() { return document.createElement("github-issues-card-editor"); }
  getCardSize() { return Math.min(12, 2 + Math.ceil((this._rows?.length || 0) * 0.8)); }
  getGridOptions() { return { columns: "full", min_columns: 3, rows: "auto" }; }

  setConfig(config) {
    this._config = issueCardConfig(config);
    this._viewMode = this._config.view_mode;
    this._filters = {};
    this._collapsed.clear();
    this._invalidate();
    this._render();
    this._syncVisibility();
  }

  set hass(hass) {
    const changed = this._hass?.user?.id !== hass?.user?.id ||
      this._hass?.user?.is_admin !== hass?.user?.is_admin || this._hass?.connection !== hass?.connection;
    const language = issueCopy(this._hass) !== issueCopy(hass);
    this._hass = hass;
    if (changed) {
      this._unsubscribe();
      this._filters = {};
      this._collapsed.clear();
      this._invalidate();
      this._subscribe();
      this._render();
      this._syncVisibility();
    } else if (language) this._render();
  }

  get hass() { return this._hass; }

  connectedCallback() {
    this._visible = typeof IntersectionObserver !== "function";
    if (!this._observer && typeof IntersectionObserver === "function") {
      this._observer = new IntersectionObserver((entries) => {
        this._visible = entries.some((entry) => entry.isIntersecting);
        this._syncVisibility();
      });
      this._observer.observe(this);
    }
    if (!this._resizeObserver && typeof ResizeObserver === "function") {
      this._resizeObserver = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect?.width || 0;
        const mode = this._viewMode || this._config?.view_mode;
        const before = issueLayout(mode, this._width || 0);
        this._width = width;
        if (mode === "auto" && before !== issueLayout(mode, width)) this._render();
      });
      this._resizeObserver.observe(this);
    }
    document.addEventListener("visibilitychange", this._visibilityChange);
    this._subscribe();
    this._render();
    this._syncVisibility();
  }

  disconnectedCallback() {
    this._observer?.disconnect();
    this._observer = null;
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._width = 0;
    this._visible = false;
    document.removeEventListener("visibilitychange", this._visibilityChange);
    this._unsubscribe();
    this._invalidate();
    this._render();
  }

  _admin() { return this._hass?.user?.is_admin === true; }
  _active() { return this.isConnected && this._visible && !document.hidden && this._admin() && !!this._config; }

  _invalidate() {
    this._seq += 1;
    clearTimeout(this._timer);
    this._timer = null;
    this._busy = false;
    this._loaded = false;
    this._rows = [];
    this._total = 0;
    this._error = false;
    this._warning = false;
    this._updated = null;
  }

  _unsubscribe() {
    this._subGeneration = (this._subGeneration || 0) + 1;
    this._unsub?.();
    this._unsub = null;
    this._subPending = false;
  }

  _subscribe() {
    if (!this.isConnected || !this._admin() || this._unsub || this._subPending || !this._hass?.connection?.subscribeMessage) return;
    const generation = this._subGeneration || 0;
    this._subPending = true;
    Promise.resolve(this._hass.connection.subscribeMessage((events) => {
      if ((this._subGeneration || 0) !== generation) return;
      if ([].concat(events || []).some((event) => ["github_card", "github"].includes(event?.entry?.domain))) {
        this._invalidate();
        this._render();
        this._syncVisibility();
      }
    }, { type: "config_entries/subscribe" })).then((unsub) => {
      if ((this._subGeneration || 0) !== generation || !this.isConnected || !this._admin()) unsub();
      else { this._unsub = unsub; this._subPending = false; }
    }).catch(() => { if ((this._subGeneration || 0) === generation) this._subPending = false; });
  }

  _syncVisibility() {
    if (!this._active()) {
      // Clear private rows and invalidate outstanding requests when the card is hidden.
      this._invalidate();
      this._render();
      return;
    }
    if (!this._busy && !this._timer) this._load(false);
  }

  async _load(refresh = false) {
    if (!this._active()) return;
    const seq = ++this._seq;
    clearTimeout(this._timer);
    this._timer = null;
    this._busy = true;
    this._render();
    try {
      const result = await this._hass.callWS({ type: "github_card/dashboard_issues", repository: this._config.repository, refresh });
      if (seq !== this._seq || !this._active()) return;
      this._rows = result.error ? [] : issueCardRows(result.issues, this._config.repository, Number.MAX_SAFE_INTEGER);
      this._total = result.error ? 0 : Math.max(this._rows.length, Number(result.total) || 0);
      this._error = !!result.error;
      this._warning = !!result.warning || !!result.truncated;
      this._updated = result.fetched_at || null;
    } catch {
      if (seq !== this._seq || !this._active()) return;
      this._rows = [];
      this._total = 0;
      this._error = true;
      this._warning = false;
      this._updated = null;
    }
    this._busy = false;
    this._loaded = true;
    this._render();
    this._timer = setTimeout(() => { this._timer = null; this._load(true); }, this._config.refresh_minutes * 60000);
  }

  _render() {
    if (!this._config || !this.shadowRoot) return;
    const s = issueCopy(this._hass);
    const config = this._config;
    const selectedMode = this._viewMode || config.view_mode;
    const mode = issueLayout(selectedMode, this._width || 0);
    const compact = mode === "compact";
    const admin = this._admin();
    const title = esc((admin && config.title) || s.title);
    const allRows = admin ? this._rows : [];
    const prefix = config.status_prefix;
    const groupOrder = config.status_order.length ? config.status_order : prefix === "status" ? statusOrder : [];
    const groupName = value => value === "__label_conflict__" ? s.conflict : value ? friendlyLane(value) : s.unassigned;
    // On successful refresh drop filters whose values are no longer available.
    if (admin && this._loaded && !this._busy && !this._error) {
      for (const key of ["status", "priority", "area", "label"]) {
        const values = key === "area" ? allRows.flatMap(issueAreas) : key === "label" ? allRows.flatMap(issueLabels) : allRows.map((row) => issueValue(row, key, prefix));
        if (this._filters[key] && !values.includes(this._filters[key])) delete this._filters[key];
      }
    }
    const filtered = issueFilterRows(allRows, this._filters, priorityOrder, config.sort_by_priority, prefix);
    const rows = filtered.slice(0, config.max_issues);
    const hasFilters = Object.values(this._filters).some(Boolean);
    const select = (key, title, values) => values.length ? `<label class="filter"><span>${esc(title)}</span><select data-filter="${key}"><option value="">${esc(s.all)}</option>${values.map((value) => `<option value="${esc(value)}"${this._filters[key] === value ? " selected" : ""}>${esc(key === "status" ? groupName(value) : value)}</option>`).join("")}</select></label>` : "";
    const filterHtml = admin && config.show_filters && this._loaded && !this._error && (allRows.length || hasFilters)
      ? `<div class="filters"><label class="filter search"><span>${esc(s.search)}</span><input type="search" data-filter="search" value="${esc(this._filters.search || "")}"></label>
      ${select("status", s.groupStatus, orderedLanes(allRows.map((row) => issueValue(row, "status", prefix)).filter(Boolean), groupOrder))}
      ${select("priority", s.priority, issueOrder(allRows.map((row) => issueValue(row, "priority")).filter(Boolean), priorityOrder))}
      ${select("area", s.area, issueOrder(allRows.flatMap(issueAreas)))}
      ${select("label", s.label, issueOrder(allRows.flatMap(issueLabels)))}
      ${hasFilters ? `<button class="clear" data-clear>${esc(s.clear)}</button>` : ""}</div>` : "";
    const date = this._updated && Number.isFinite(Number(this._updated)) ? new Date(Number(this._updated) * 1000).toLocaleString(s === ISSUES_COPY.pl ? "pl" : "en") : "";
    const status = !admin ? s.denied : this._error ? s.error : this._busy && !this._loaded ? s.loading : this._loaded && !rows.length ? (hasFilters ? s.noResults : s.empty) : "";
    const count = this._loaded && admin && !this._error ? `<span class="count">${esc(this._total)}</span>` : "";
    const renderRow = (row) => {
      // Build links from validated owner/name and issue number, never from untrusted URL fields.
      const href = "https://github.com/" + row.repo.split("/").map(encodeURIComponent).join("/") + "/issues/" + row.number;
      const updated = row.updated && Number.isFinite(Date.parse(row.updated))
        ? new Date(row.updated).toLocaleDateString(issueCopy(this._hass) === ISSUES_COPY.pl ? "pl" : "en")
        : "";
      const labelFields = [["groupStatus", groupName(issueValue(row, "status", prefix))], ["priority", issueValue(row, "priority")]]
        .filter(([, value]) => typeof value === "string" && value)
        .map(([key, value]) => `<span class="group-field">${esc(s[key])}: ${esc(value)}</span>`).join("");
      const labels = config.show_labels ? (Array.isArray(row.labels) ? row.labels.slice(0, 6) : []).map((label) => {
        const color = /^[0-9a-f]{6}$/i.test(label?.color || "") ? "#" + label.color : "var(--secondary-text-color)";
        return `<span class="label" style="--label-color:${color}">${esc(label?.name)}</span>`;
      }).join("") : "";
      return `<a class="issue${compact ? " compact" : ""}" href="${esc(href)}" target="_blank" rel="noopener noreferrer"><ha-icon class="dot" icon="mdi:record-circle-outline"></ha-icon><span class="body"><strong>${esc(row.title)}</strong><small>${compact && config.repository ? "" : esc(row.repo) + " "}#${row.number}${updated && !compact ? " · " + esc(s.updated + ": " + updated) : ""}</small>${labelFields ? `<span class="labels">${labelFields}</span>` : ""}${labels ? `<span class="labels">${labels}</span>` : ""}</span><ha-icon class="open" icon="mdi:open-in-new"></ha-icon></a>`;
    };
    // Derive columns once from all displayed rows, not from each group.
    const columns = visibleIssueColumns(config.table_columns, rows, prefix, config.hide_empty_columns, config.show_labels);
    const cell = (row, key) => {
      if (key === "issue") {
        const url = "https://github.com/" + row.repo.split("/").map(encodeURIComponent).join("/") + "/issues/" + row.number;
        return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(row.title)}</a><small>${config.repository ? "" : esc(row.repo) + " "}#${row.number}</small>`;
      }
      if (key === "labels") return `<div class="labels">${(Array.isArray(row.labels)?row.labels:[]).filter(label=>label?.name).map(label => `<span class="label" style="--label-color:${safeLabelColor(label.color)||"var(--divider-color)"}">${esc(label.name)}</span>`).join("")}</div>`;
      const value = issueColumnText(row, key, prefix, s.conflict);
      return esc(key === "state" ? (value === "CLOSED" ? s.closed : s.open) : value || (key === "status" ? s.unassigned : "—"));
    };
    const renderRows = (group) => mode !== "table" ? group.map(renderRow).join("") : `<div class="table-wrap" style="--issue-table-min:${Math.max(300, columns.length * 105)}px"><table><colgroup>${columns.map(key => `<col${key === "issue" ? ' style="width:44%"' : ""}>`).join("")}</colgroup><thead><tr>${columns.map(key => `<th>${esc(issueColumnTitle(key,s))}</th>`).join("")}</tr></thead><tbody>${group.map(row => `<tr>${columns.map(key => `<td>${cell(row,key)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    const grouped = config.group_by_status && rows.length > 0;
    const groups = new Map();
    if (grouped) for (const row of rows) {
      const status = issueValue(row, "status", prefix);
      if (!groups.has(status)) groups.set(status, []);
      groups.get(status).push(row);
    }
    const items = grouped ? orderedLanes([...groups.keys()], groupOrder)
      .map((key, index) => {
        const group = groups.get(key);
        const open = this._collapsed.has(key) ? !this._collapsed.get(key) : !config.collapse_groups;
        const color=uniqueLaneColor(allRows.flatMap(row=>Array.isArray(row.labels)?row.labels:[]),prefix,key);
        return `<details data-group="${index}"${open ? " open" : ""}><summary class="group"${color?` style="--group-color:${color}"`:""}>${esc(groupName(key))} <span>${group.length}</span></summary>${renderRows(group)}</details>`;
      }).join("") : renderRows(rows);
    const switchHtml = admin && config.show_view_switch ? `<div class="view-switch">${[["auto",s.auto],["list",s.vertical],["compact",s.compactView],["table",s.table]].map(([key,name]) => `<button data-view-mode="${key}" aria-pressed="${selectedMode === key}">${esc(name)}</button>`).join("")}</div>` : "";
    this.shadowRoot.innerHTML = `<style>
      :host{display:block;min-width:0;width:100%} ha-card{box-sizing:border-box;width:100%;padding:16px;overflow:hidden} header{display:flex;align-items:center;gap:8px;margin-bottom:12px}
      h2{font-size:var(--ha-font-size-l,18px);font-weight:600;margin:0;flex:1;overflow-wrap:anywhere}
      .count{font-size:12px;background:var(--secondary-background-color);border-radius:12px;padding:4px 9px}
      button{color:var(--primary-text-color);border:0;background:transparent;cursor:pointer;padding:7px;border-radius:20px}button:hover{background:var(--secondary-background-color)}button:disabled{opacity:.5;cursor:default}
      .issue{display:flex;align-items:flex-start;gap:10px;padding:10px 0;border-top:1px solid var(--divider-color);color:var(--primary-text-color);text-decoration:none}
      .issue:hover{background:var(--secondary-background-color)}.body{flex:1;min-width:0;display:grid;gap:4px;overflow-wrap:anywhere}
      strong{font-size:14px;font-weight:600;line-height:1.35}small,.note,.foot{color:var(--secondary-text-color);font-size:12px}
      .dot{color:var(--success-color,#3fb950);--mdc-icon-size:20px}.open{color:var(--secondary-text-color);--mdc-icon-size:16px}
      .labels{display:flex;gap:5px;flex-wrap:wrap}.label{border:1px solid var(--label-color);border-radius:12px;padding:1px 6px;font-size:11px}
      .group-field{font-size:11px;background:var(--secondary-background-color);border-radius:8px;padding:3px 7px}.group{font-size:14px;margin:14px 0 6px}.group span{color:var(--secondary-text-color);font-weight:400}
      .filters{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 12px}.filter{display:grid;gap:3px;flex:1;min-width:100px;font-size:11px;color:var(--secondary-text-color)}.search{flex-basis:100%}.filter input,.filter select{box-sizing:border-box;min-width:0;width:100%;border:1px solid var(--divider-color);border-radius:8px;padding:8px;background:var(--secondary-background-color);color:var(--primary-text-color);font:inherit;font-size:13px}.clear{font-size:12px}.group{cursor:pointer;padding:7px 0}.compact{padding:6px 0;gap:6px}.compact .body{gap:2px}.compact strong{font-size:13px}
      .view-switch{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}.view-switch button{font-size:12px;border:1px solid var(--divider-color);border-radius:8px}.view-switch button[aria-pressed=true]{border-color:var(--primary-color);color:var(--primary-color);font-weight:600}.table-wrap{overflow-x:auto;max-width:100%}table{width:100%;min-width:var(--issue-table-min,300px);table-layout:fixed;border-collapse:collapse;text-align:left;font-size:13px}th,td{padding:8px;border-bottom:1px solid var(--divider-color);vertical-align:top}th{white-space:nowrap;color:var(--secondary-text-color);font-size:12px}td{overflow-wrap:anywhere}td a{color:var(--primary-text-color);font-weight:600;text-decoration:none}td small{display:block}.table-wrap .label{border-color:var(--label-color,var(--divider-color))}.group{border-inline-start:3px solid var(--group-color,var(--divider-color));padding-inline-start:6px}
      .note{padding:8px 0}.foot{padding-top:10px;display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between}
      button:focus-visible,.issue:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
    </style><ha-card><header><ha-icon icon="mdi:github"></ha-icon><h2>${title}</h2>${count}${admin ? `<button data-refresh aria-label="${esc(s.refresh)}" title="${esc(s.refresh)}"${this._busy ? " disabled" : ""}><ha-icon icon="mdi:refresh"></ha-icon></button>` : ""}</header>
    ${status ? `<div class="note" role="status">${esc(status)}</div>` : ""}${admin && this._warning ? `<div class="note" role="status">${esc(s.partial)}</div>` : ""}${switchHtml}${filterHtml}${items}
    ${admin && this._loaded && !this._error ? `<div class="foot"><span>${esc(s.showing)} ${rows.length}/${esc(hasFilters ? filtered.length : this._total)}</span><span>${date ? esc(s.updated + ": " + date) : ""}</span></div>` : ""}</ha-card>`;
    this.shadowRoot.querySelector("[data-refresh]")?.addEventListener("click", () => this._load(true));
    // Keep filters local to this card, never persisted to browser storage.
    for (const control of this.shadowRoot.querySelectorAll?.("[data-view-mode]") || []) control.addEventListener("click", () => { this._viewMode = control.dataset.viewMode; this._render(); });
    for (const control of this.shadowRoot.querySelectorAll?.("[data-filter]") || []) {
      control.addEventListener("change", () => {
        this._filters[control.dataset.filter] = control.value;
        this._render();
      });
    }
    this.shadowRoot.querySelector("[data-clear]")?.addEventListener("click", () => { this._filters = {}; this._render(); });
    const keys = grouped ? orderedLanes([...groups.keys()], groupOrder) : [];
    for (const detail of this.shadowRoot.querySelectorAll?.("[data-group]") || []) {
      detail.addEventListener("toggle", () => { this._collapsed.set(keys[Number(detail.dataset.group)], !detail.open); });
    }
  }
}

export class GitHubIssuesCardEditor extends HTMLElement {
  setConfig(config) { this._config = config; this._render(); }
  set hass(hass) { this._hass = hass; this._render(); }
  _render() {
    if (!this._hass || !this._config) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.addEventListener("value-changed", (event) => {
        event.stopPropagation();
        const config = { ...this._config, ...event.detail.value };
        this._config = config;
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    const s = issueCopy(this._hass);
    this._form.hass = this._hass;
    this._form.computeLabel = ({ name }) => ({ title: s.cardTitle, repository: s.repository, max_issues: s.limit, refresh_minutes: s.interval, show_labels: s.labels, group_by_status: s.group, status_prefix: s.prefix, status_order: s === ISSUES_COPY.pl ? "Kolejność grup (wartości po przecinku)" : "Group order (comma-separated values)", show_filters: s.filters, compact: s.compact, sort_by_priority: s.sort, collapse_groups: s.collapse, view_mode: s.viewMode, show_view_switch: s.showViewSwitch, table_columns: s.tableColumns, hide_empty_columns: s.hideEmptyColumns })[name] || name;
    if (this._schemaLanguage !== s) { this._schemaLanguage = s; this._schema = [
      { name: "title", selector: { text: {} } }, { name: "repository", selector: { text: {} } },
      { name: "max_issues", selector: { number: { min: 1, max: 100, mode: "box" } } },
      { name: "refresh_minutes", selector: { number: { min: 1, max: 60, mode: "box" } } },
      { name: "show_labels", selector: { boolean: {} } },
      { name: "table_columns", selector: { text: {} } }, { name: "hide_empty_columns", selector: { boolean: {} } },
      { name: "group_by_status", selector: { boolean: {} } }, { name: "status_prefix", selector: { text: {} } }, { name: "status_order", selector: { text: {} } },
      { name: "view_mode", selector: { select: { options: [{value:"auto",label:s.auto},{value:"list",label:s.vertical},{value:"compact",label:s.compactView},{value:"table",label:s.table}], mode:"dropdown" } } },
      ...["show_filters", "sort_by_priority", "collapse_groups", "show_view_switch"].map((name) => ({ name, selector: { boolean: {} } })),
    ]; }
    this._form.schema = this._schema;
    if (this._last !== this._config) {
      this._last = this._config;
      this._form.data = { max_issues: 20, refresh_minutes: 5, show_labels: true, group_by_status: false, status_prefix: "status", show_filters: true, compact: false, sort_by_priority: false, collapse_groups: false, show_view_switch: true, ...this._config, table_columns: normalizeIssueColumns(this._config.table_columns).join(","), status_order: normalizeLaneOrder(this._config.status_order).join(","), hide_empty_columns: this._config.hide_empty_columns !== false, view_mode: issueCardConfig(this._config).view_mode };
    }
  }
}
