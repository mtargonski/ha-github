import { githubPanelEsc, githubPanelIcon, githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";


const BOARD_COPY = {
 en: {board:"Board",table:"Table",list:"List",search:"Search issues",status:"Group",prefix:"Label prefix",priority:"Priority",saveError:"Could not save prefix.",repo:"Repository",label:"Label",all:"All",issue:"Issue",unassigned:"No matching label",conflict:"Conflicting labels",empty:"No matching issues",unavailable:"Could not load issues.",denied:"Administrator access required.",limited:"Some results may be missing (API limits or access).",refresh:"Refresh",clear:"Clear filters",title:"Issues Board"},
 pl: {board:"Tablica",table:"Tabela",list:"Lista",search:"Szukaj zgłoszeń",status:"Grupa",prefix:"Prefiks etykiety",priority:"Priorytet",saveError:"Nie udało się zapisać prefiksu.",repo:"Repozytorium",label:"Etykieta",all:"Wszystkie",issue:"Zgłoszenie",unassigned:"Bez pasującej etykiety",conflict:"Sprzeczne etykiety",empty:"Brak pasujących zgłoszeń",unavailable:"Nie udało się pobrać zgłoszeń.",denied:"Wymagany dostęp administratora.",limited:"Część wyników może być niedostępna (limity API lub uprawnienia).",refresh:"Odśwież",clear:"Wyczyść filtry",title:"Issues Board"}
};
const boardValue = (row, key) => labelGroup(row, key);
const boardLabels = (row) => (Array.isArray(row.labels) ? row.labels : []).map((label) => String(label?.name || "")).filter(Boolean);
const normalizePrefix = (value) => {
  const prefix = String(value ?? "status").trim().replace(/:$/, "").toLowerCase();
  return /^[a-z0-9][a-z0-9_.-]{0,39}$/.test(prefix) ? prefix : "status";
};
const labelGroup = (row, prefix) => {
  const start = normalizePrefix(prefix) + ":";
  const values = [...new Set(boardLabels(row).filter(name => name.toLowerCase().startsWith(start)).map(name => name.slice(start.length).trim()).filter(Boolean))];
  return values.length > 1 ? "__label_conflict__" : values[0] || "";
};
const defaultStatusOrder = ["backlog","analysis","ready","in-progress","testing","blocked","done"];
const boardIssueName = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function issueBoardOrder(values, configured = []) {
  const rank = new Map((Array.isArray(configured) ? configured : []).map((name, i) => [name, i]));
  return [...new Set(values)].sort((a, b) => a === b ? 0 : !a ? 1 : !b ? -1 :
    (rank.get(a) ?? Infinity) === (rank.get(b) ?? Infinity) ? a.localeCompare(b) : (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity));
}
export function issueBoardFilter(rows, filters = {}, prefix = "status") {
  const search = String(filters.search || "").trim().toLowerCase();
  return rows.filter((row) => (!filters.repo || filters.repo === row.repo)
    && (!filters.status || filters.status === boardValue(row, prefix))
    && (!filters.priority || filters.priority === boardValue(row, "priority"))
    && (!filters.label || boardLabels(row).includes(filters.label))
    && (!search || [row.title, row.repo, "#" + row.number, ...boardLabels(row)].join(" ").toLowerCase().includes(search)));
}

class GitHubPanelIssuesBoard {
  async _saveBoardPrefix(value) {
    if (this._hass?.user?.is_admin !== true || this._tab !== "issuesboard") return;
    const prefix = normalizePrefix(value);
    const hass = this._hass;
    const identity = hass.user.id;
    this._boardPrefix = prefix;
    this._boardPrefixError = false;
    this._issueBoardFilters = {};
    this._renderIssueBoard();
    try {
      const result = await hass.callWS({type:"github_card/update_settings", issue_board_prefix:prefix});
      if (!result?.ok) throw new Error("not_saved");
      if (this._hass?.user?.id !== identity || this._hass?.user?.is_admin !== true) return;
      this._settings = result.settings;
    } catch {
      if (this._hass?.user?.id !== identity || this._hass?.user?.is_admin !== true) return;
      this._boardPrefixError = true;
    }
    if (this._tab === "issuesboard") this._renderIssueBoard();
  }

  _clearIssueBoard() {
    this._issueBoardSeq = (this._issueBoardSeq || 0) + 1;
    this._issueBoard = null;
    this._issueBoardBusy = false;
    this._issueBoardFilters = {};
    this._renderIssueBoard();
  }

  async _loadIssueBoard() {
    if (this._hass?.user?.is_admin !== true || this._tab !== "issuesboard") return;
    const seq = (this._issueBoardSeq = (this._issueBoardSeq || 0) + 1);
    this._issueBoardBusy = true;
    this._issueBoard = null;
    this._renderIssueBoard();
    try {
      const result = await this._hass.callWS({ type: "github_card/dashboard_issues", repository: "", refresh: true, include_catalog: true });
      if (seq !== this._issueBoardSeq || this._tab !== "issuesboard" || this._hass?.user?.is_admin !== true) return;
      this._issueBoard = result;
    } catch {
      if (seq !== this._issueBoardSeq || this._tab !== "issuesboard" || this._hass?.user?.is_admin !== true) return;
      this._issueBoard = { error: "cannot_connect", issues: [] };
    }
    this._issueBoardBusy = false;
    this._renderIssueBoard();
  }

  _renderIssueBoard() {
    const host = this.shadowRoot?.getElementById?.("issuesboard");
    if (!host) return;
    const esc = githubPanelEsc;
    const s = BOARD_COPY[this._lang()] || BOARD_COPY.en;
    const data = this._issueBoard;
    const admin = this._hass?.user?.is_admin === true;
    if (!admin) { host.innerHTML = `<div class="card cbody">${esc(s.denied)}</div>`; return; }
    if (this._issueBoardBusy || !data) { host.innerHTML = `<div class="card cbody">${esc(this._t("loading"))}</div>`; return; }
    const filters = this._issueBoardFilters ||= {};
    const prefix = normalizePrefix(this._boardPrefix ?? this._settings?.issue_board_prefix);
    const groupName = value => value === "__label_conflict__" ? s.conflict : value || s.unassigned;
    const all = (!data.error && Array.isArray(data.issues) ? data.issues : []).filter((row) => row && (!row.state || row.state === "OPEN") && boardIssueName.test(row.repo || "") && Number.isSafeInteger(row.number) && row.number > 0);
    const mode = ["table", "list"].includes(this._issueBoardMode) ? this._issueBoardMode : "board";
    const catalogLabels = Object.entries(data.error ? {} : data.label_catalog || {}).filter(([repo]) => !filters.repo || filters.repo === repo).flatMap(([, labels]) => Array.isArray(labels) ? labels : []);
    const catalogGroups = catalogLabels.map(label => labelGroup({labels:[label]}, prefix)).filter(Boolean);
    const choices = {
      repo: issueBoardOrder(all.map((row) => row.repo)),
      status: issueBoardOrder([...catalogGroups, ...all.map((row) => boardValue(row, prefix)).filter(Boolean)], prefix === "status" ? defaultStatusOrder : []),
      priority: issueBoardOrder(all.map((row) => boardValue(row, "priority")).filter(Boolean), ["critical","high","normal","low"]),
      label: issueBoardOrder(all.flatMap(boardLabels)),
    };
    if (!data.error) for (const key of Object.keys(choices)) {
      if (filters[key] && !choices[key].includes(filters[key])) delete filters[key];
    }
    const rows = issueBoardFilter(all, filters, prefix);
    const dropdown = (key, title, values) => `<label class="pb-filter"><span>${esc(title)}</span><select data-pb-filter="${key}"><option value="">${esc(s.all)}</option>${values.map(([value, name]) => `<option value="${esc(value)}"${filters[key] === value ? " selected" : ""}>${esc(name)}</option>`).join("")}</select></label>`;
    const option = (key, title) => dropdown(key, title, choices[key].map((value) => [value, key === "status" ? groupName(value) : value]));
    const header = `<div class="card cbody pb-header"><div class="pb-title"><h2>${esc(s.title)}</h2><span>${rows.length}/${Math.max(all.length, Number(data.total) || 0)}</span><span class="grow"></span>
      <button class="act quiet" data-pb-refresh>${githubPanelIcon("refresh")}${esc(s.refresh)}</button></div>
      ${!data.error ? `<div class="pb-filters"><label class="pb-filter"><span>${esc(s.search)}</span><input type="search" data-pb-filter="search" value="${esc(filters.search || "")}"></label>
      <label class="pb-filter"><span>${esc(s.prefix)}</span><input data-pb-prefix value="${esc(prefix)}" maxlength="40"></label>${option("repo", s.repo)}${option("status", s.status)}${option("priority", s.priority)}${option("label", s.label)}
      <button class="act quiet" data-pb-clear>${esc(s.clear)}</button></div>
      <div class="pb-modes"><button class="act quiet" data-pb-mode="board" aria-pressed="${mode === "board"}">${esc(s.board)}</button><button class="act quiet" data-pb-mode="table" aria-pressed="${mode === "table"}">${esc(s.table)}</button><button class="act quiet" data-pb-mode="list" aria-pressed="${mode === "list"}">${esc(s.list)}</button></div>` : ""}
      ${this._boardPrefixError ? `<p role="status" class="note">${esc(s.saveError)}</p>` : ""}${data.warning || data.truncated || data.catalog_limited || Number(data.total) > all.length ? `<p class="note">${esc(s.limited)}</p>` : ""}</div>`;
    const link = (row) => "https://github.com/" + row.repo.split("/").map(encodeURIComponent).join("/") + "/issues/" + row.number;
    const labels = (row) => boardLabels(row).map((label) => `<span class="pb-tag">${esc(label)}</span>`).join("");
    const tile = (row) => `<a class="pb-item" href="${esc(link(row))}" target="_blank" rel="noopener noreferrer"><strong>${esc(row.title)}</strong><small>${esc(row.repo)} #${row.number} · ${esc(groupName(boardValue(row, prefix)))}</small><div class="pb-tags">${labels(row)}</div></a>`;
    const configured = prefix === "status" ? defaultStatusOrder : [];
    const statuses = issueBoardOrder([...(filters.status ? [filters.status] : [...catalogGroups, ...all.filter(row => !filters.repo || row.repo === filters.repo).map(row => boardValue(row, prefix))]), ...rows.map((row) => boardValue(row, prefix))], configured);
    const board = `<div class="pb-board">${statuses.map((status) => {
      const group = rows.filter((row) => boardValue(row, prefix) === status);
      return `<section class="pb-lane"><h3>${esc(groupName(status))} <span>${group.length}</span></h3>${group.map(tile).join("")}</section>`;
    }).join("")}</div>`;
    const list = `<div class="card cbody pb-list">${rows.map(tile).join("")}</div>`;
    const table = `<div class="card pb-table"><table><thead><tr>${[s.issue, s.status, s.priority, s.label].map((title) => `<th>${esc(title)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr><td><a href="${esc(link(row))}" target="_blank" rel="noopener noreferrer">${esc(row.title)}</a><small>${esc(row.repo)} #${row.number}</small></td><td>${esc(groupName(boardValue(row, prefix)))}</td><td>${esc(boardValue(row, "priority") || "—")}</td><td><div class="pb-tags">${labels(row)}</div></td></tr>`).join("")}</tbody></table></div>`;
    host.innerHTML = header + (data.error ? `<div class="card cbody">${esc(s.unavailable)} (${esc(data.error)})</div>` : (rows.length || (mode === "board" && statuses.length) ? (mode === "board" ? board : mode === "list" ? list : table) : `<div class="card cbody">${esc(s.empty)}</div>`));
    host.querySelector("[data-pb-prefix]")?.addEventListener("change", (event) => this._saveBoardPrefix(event.target.value));
    host.querySelector("[data-pb-refresh]")?.addEventListener("click", () => this._loadIssueBoard());
    host.querySelector("[data-pb-clear]")?.addEventListener("click", () => { this._issueBoardFilters = {}; this._renderIssueBoard(); });
    for (const control of host.querySelectorAll?.("[data-pb-filter]") || []) control.addEventListener("change", () => { filters[control.dataset.pbFilter] = control.value; this._renderIssueBoard(); });
    for (const control of host.querySelectorAll?.("[data-pb-mode]") || []) control.addEventListener("click", () => { this._issueBoardMode = control.dataset.pbMode; this._renderIssueBoard(); });
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelIssuesBoard);
