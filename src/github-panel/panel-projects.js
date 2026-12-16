import { githubPanelEsc, githubPanelIcon, githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

const BOARD_COPY = {
  en: { project: "Project", closedProject: "closed project", catalogError: "Could not list projects. The configured project can still be opened.", defaultProject: "Open configured project", board: "Board", table: "Table", list: "List", scope: "Read-only preview: authorized open issues only. Closed issues, drafts, PRs and archived items are excluded.", search: "Search project", status: "Status", priority: "Priority", repo: "Repository", label: "Label", state: "Issue state", all: "All", open: "Open", closed: "Closed", issue: "Issue", unassigned: "No status", empty: "No matching issues", unavailable: "Could not read the project.", setup: "Configure a Projects token and project number in GitHub Card settings.", denied: "Administrator access required.", limited: "Some items are hidden or outside this preview.", hidden: "Hidden", omitted: "Other items", link: "Open project on GitHub", refresh: "Refresh", clear: "Clear filters", updated: "Updated", iteration: "Iteration", date: "Target date", package: "Package" },
  pl: { project: "Projekt", closedProject: "projekt zamknięty", catalogError: "Nie udało się pobrać listy projektów. Nadal można otworzyć skonfigurowany projekt.", defaultProject: "Otwórz skonfigurowany projekt", board: "Tablica", table: "Tabela", list: "Lista", scope: "Podgląd tylko do odczytu: wyłącznie dostępne otwarte zgłoszenia. Bez zamkniętych, szkiców, PR i archiwalnych elementów.", search: "Szukaj w projekcie", status: "Status", priority: "Priorytet", repo: "Repozytorium", label: "Etykieta", state: "Stan zgłoszenia", all: "Wszystkie", open: "Otwarte", closed: "Zamknięte", issue: "Zgłoszenie", unassigned: "Bez statusu", empty: "Brak pasujących zgłoszeń", unavailable: "Nie udało się odczytać projektu.", setup: "Skonfiguruj token Projects i numer projektu w ustawieniach integracji GitHub Card.", denied: "Wymagany dostęp administratora.", limited: "Część elementów jest ukryta lub poza zakresem podglądu.", hidden: "Ukryte", omitted: "Pozostałe elementy", link: "Otwórz projekt na GitHubie", refresh: "Odśwież", clear: "Wyczyść filtry", updated: "Aktualizacja", iteration: "Iteracja", date: "Termin", package: "Pakiet" },
};
const boardValue = (row, key) => typeof row.project?.[key] === "string" ? row.project[key] : "";
const boardLabels = (row) => (Array.isArray(row.labels) ? row.labels : []).map((label) => String(label?.name || "")).filter(Boolean);
const boardName = /^[A-Za-z0-9_.-]+$/;
const boardIssueName = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function projectBoardOrder(values, configured = []) {
  const rank = new Map((Array.isArray(configured) ? configured : []).map((name, i) => [name, i]));
  return [...new Set(values)].sort((a, b) => a === b ? 0 : !a ? 1 : !b ? -1 :
    (rank.get(a) ?? Infinity) === (rank.get(b) ?? Infinity) ? a.localeCompare(b) : (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity));
}
export function projectBoardFilter(rows, filters = {}) {
  const search = String(filters.search || "").trim().toLowerCase();
  return rows.filter((row) => (!filters.repo || filters.repo === row.repo)
    && (!filters.status || filters.status === boardValue(row, "status"))
    && (!filters.priority || filters.priority === boardValue(row, "priority"))
    && (!filters.label || boardLabels(row).includes(filters.label))
    && (!filters.iteration || filters.iteration === boardValue(row, "iteration"))
    && (!filters.package || filters.package === boardValue(row, "package"))
    && (!filters.state || filters.state === row.state)
    && (!search || [row.title, row.repo, "#" + row.number, ...boardLabels(row), ...Object.values(row.project || {})].join(" ").toLowerCase().includes(search)));
}

class GitHubPanelProjects {
  _clearProjectBoard() {
    this._projectBoardSeq = (this._projectBoardSeq || 0) + 1;
    this._projectBoard = null;
    this._projectBoardBusy = false;
    this._projectBoardFilters = {};
    this._projectCatalog = null;
    this._projectBoardNumber = null;
    this._renderProjectBoard();
  }

  _selectProject(number) {
    if (this._hass?.user?.is_admin !== true || this._tab !== "projects") return;
    if (number !== null && (!Number.isSafeInteger(number) || !this._projectCatalog?.projects?.some((project) => project.number === number))) return;
    this._projectBoardNumber = number;
    this._projectBoardFilters = {};
    return this._loadProjectBoard();
  }

  async _loadProjectBoard({ refreshCatalog = false } = {}) {
    if (this._hass?.user?.is_admin !== true || this._tab !== "projects") return;
    const seq = (this._projectBoardSeq = (this._projectBoardSeq || 0) + 1);
    this._projectBoardBusy = true;
    this._projectBoard = null;
    this._renderProjectBoard();
    try {
      const request = { type: "github_card/project_board" };
      if (Number.isSafeInteger(this._projectBoardNumber) && this._projectBoardNumber > 0) request.project_number = this._projectBoardNumber;
      const result = await this._hass.callWS(request);
      if (seq !== this._projectBoardSeq || this._tab !== "projects" || this._hass?.user?.is_admin !== true) return;
      this._projectBoard = result;
    } catch {
      if (seq !== this._projectBoardSeq || this._tab !== "projects" || this._hass?.user?.is_admin !== true) return;
      this._projectBoard = { configured: true, error: "cannot_connect", issues: [] };
    }
    this._projectBoardBusy = false;
    if (this._projectBoard?.error === "account_changed") {
      this._clearProjectBoard();
      return;
    }
    if (!this._projectBoard?.configured || this._projectBoard?.error === "no_pat") {
      this._projectCatalog = null;
      this._projectBoardNumber = null;
      this._projectBoardFilters = {};
      this._renderProjectBoard();
      return;
    }
    if (this._projectBoard?.error || refreshCatalog || (this._projectCatalog?.owner && this._projectBoard.owner && this._projectCatalog.owner !== this._projectBoard.owner)) {
      this._projectCatalog = null;
    }
    this._renderProjectBoard();
    if (this._projectCatalog) return;
    let catalog;
    try {
      catalog = await this._hass.callWS({ type: "github_card/project_catalog" });
    } catch {
      catalog = { error: "cannot_connect" };
    }
    if (seq !== this._projectBoardSeq || this._tab !== "projects" || this._hass?.user?.is_admin !== true) return;
    if (catalog?.error === "account_changed") {
      this._clearProjectBoard();
      return;
    }
    this._projectCatalog = Array.isArray(catalog?.projects) && !catalog.error ? catalog : { error: "project_access", projects: [] };
    this._renderProjectBoard();
  }

  _renderProjectBoard() {
    const host = this.shadowRoot?.getElementById?.("projects");
    if (!host) return;
    const esc = githubPanelEsc;
    const s = BOARD_COPY[this._lang()] || BOARD_COPY.en;
    const data = this._projectBoard;
    const admin = this._hass?.user?.is_admin === true;
    if (!admin) { host.innerHTML = `<div class="card cbody">${esc(s.denied)}</div>`; return; }
    if (this._projectBoardBusy || !data) { host.innerHTML = `<div class="card cbody">${esc(this._t("loading"))}</div>`; return; }
    const filters = this._projectBoardFilters ||= {};
    const all = (Array.isArray(data.issues) ? data.issues : []).filter((row) => row && row.state === "OPEN" && boardIssueName.test(row.repo || "") && Number.isSafeInteger(row.number) && row.number > 0);
    const mode = ["table", "list"].includes(this._projectBoardMode) ? this._projectBoardMode : "board";
    const choices = {
      repo: projectBoardOrder(all.map((row) => row.repo)),
      status: projectBoardOrder([...(Array.isArray(data.status_order) ? data.status_order.filter((x) => typeof x === "string" && x) : []), ...all.map((row) => boardValue(row, "status")).filter(Boolean)], data.status_order),
      priority: projectBoardOrder(all.map((row) => boardValue(row, "priority")).filter(Boolean), data.priority_order),
      label: projectBoardOrder(all.flatMap(boardLabels)),
      iteration: projectBoardOrder(all.map((row) => boardValue(row, "iteration")).filter(Boolean)),
      package: projectBoardOrder(all.map((row) => boardValue(row, "package")).filter(Boolean)),
    };
    if (!data.error) for (const key of Object.keys(choices)) {
      if (filters[key] && !choices[key].includes(filters[key])) delete filters[key];
    }
    const rows = projectBoardFilter(all, filters);
    const dropdown = (key, title, values) => `<label class="pb-filter"><span>${esc(title)}</span><select data-pb-filter="${key}"><option value="">${esc(s.all)}</option>${values.map(([value, name]) => `<option value="${esc(value)}"${filters[key] === value ? " selected" : ""}>${esc(name)}</option>`).join("")}</select></label>`;
    const option = (key, title) => dropdown(key, title, choices[key].map((value) => [value, value]));
    const catalog = this._projectCatalog;
    const projectOptions = (Array.isArray(catalog?.projects) ? catalog.projects : []).filter((project) => project && Number.isSafeInteger(project.number) && project.number > 0 && typeof project.title === "string");
    const selectedNumber = this._projectBoardNumber ?? data.number ?? catalog?.default_number;
    const projectSelector = projectOptions.length ? `<label class="pb-filter"><span>${esc(s.project)}</span><select data-pb-project><option value=""${!projectOptions.some((p) => p.number === selectedNumber) ? " selected" : ""}>${esc(s.defaultProject)}</option>${projectOptions.map((project) => `<option value="${project.number}"${selectedNumber === project.number ? " selected" : ""}>#${project.number} · ${esc(project.title)}${project.closed ? " (" + esc(s.closedProject) + ")" : ""}</option>`).join("")}</select></label>` : "";
    const projectUrl = boardName.test(data.owner || "") && Number.isSafeInteger(data.number) && data.number > 0
      ? "https://github.com/users/" + encodeURIComponent(data.owner) + "/projects/" + data.number : "";
    const header = `<div class="card cbody pb-header"><div class="pb-title"><h2>${esc(data.title || this._t("projects"))}</h2><span>${rows.length}/${all.length}</span><span class="grow"></span>
      ${projectUrl ? `<a class="act quiet" href="${esc(projectUrl)}" target="_blank" rel="noopener noreferrer">${esc(s.link)}</a>` : ""}
      <button class="act quiet" data-pb-refresh>${githubPanelIcon("refresh")}${esc(s.refresh)}</button></div>
      ${projectSelector}${catalog?.error ? `<p class="note">${esc(s.catalogError)}</p>` : ""}${this._projectBoardNumber !== null && this._projectBoardNumber !== undefined ? `<button class="act quiet" data-pb-default>${esc(s.defaultProject)}</button>` : ""}
      ${data.configured && !data.error ? `<div class="pb-filters"><label class="pb-filter"><span>${esc(s.search)}</span><input type="search" data-pb-filter="search" value="${esc(filters.search || "")}"></label>
      ${option("repo", s.repo)}${option("status", s.status)}${option("priority", s.priority)}${option("label", s.label)}${choices.iteration.length ? option("iteration", s.iteration) : ""}${choices.package.length ? option("package", s.package) : ""}
      <button class="act quiet" data-pb-clear>${esc(s.clear)}</button></div>
      <div class="pb-modes"><button class="act quiet" data-pb-mode="board" aria-pressed="${mode === "board"}">${esc(s.board)}</button><button class="act quiet" data-pb-mode="table" aria-pressed="${mode === "table"}">${esc(s.table)}</button><button class="act quiet" data-pb-mode="list" aria-pressed="${mode === "list"}">${esc(s.list)}</button></div>` : ""}
      ${data.configured && !data.error ? `<p class="note">${esc(s.scope)}</p>` : ""}${data.hidden || data.omitted ? `<p class="note">${esc(s.limited)} ${esc(s.hidden)}: ${Number(data.hidden) || 0} · ${esc(s.omitted)}: ${Number(data.omitted) || 0}</p>` : ""}</div>`;
    const link = (row) => "https://github.com/" + row.repo.split("/").map(encodeURIComponent).join("/") + "/issues/" + row.number;
    const labels = (row) => boardLabels(row).map((label) => `<span class="pb-tag">${esc(label)}</span>`).join("");
    const fields = (row) => [["priority", s.priority], ["iteration", s.iteration], ["target_date", s.date], ["package", s.package]].map(([key, title]) => boardValue(row, key) ? `<span class="pb-tag">${esc(title)}: ${esc(boardValue(row, key))}</span>` : "").join("");
    const tile = (row) => `<a class="pb-item" href="${esc(link(row))}" target="_blank" rel="noopener noreferrer"><strong>${esc(row.title)}</strong><small>${esc(row.repo)} #${row.number} · ${esc(boardValue(row, "status") || s.unassigned)}</small><div class="pb-tags">${fields(row)}${labels(row)}</div></a>`;
    const configured = Array.isArray(data.status_order) ? data.status_order.filter((x) => typeof x === "string" && x) : [];
    const statuses = projectBoardOrder([...(filters.status ? [filters.status] : configured), ...rows.map((row) => boardValue(row, "status"))], configured);
    const board = `<div class="pb-board">${statuses.map((status) => {
      const group = rows.filter((row) => boardValue(row, "status") === status);
      return `<section class="pb-lane"><h3>${esc(status || s.unassigned)} <span>${group.length}</span></h3>${group.map(tile).join("")}</section>`;
    }).join("")}</div>`;
    const list = `<div class="card cbody pb-list">${rows.map(tile).join("")}</div>`;
    const table = `<div class="card pb-table"><table><thead><tr>${[s.issue, s.status, s.priority, s.iteration, s.date, s.package, s.label].map((title) => `<th>${esc(title)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr><td><a href="${esc(link(row))}" target="_blank" rel="noopener noreferrer">${esc(row.title)}</a><small>${esc(row.repo)} #${row.number}</small></td><td>${esc(boardValue(row, "status") || "—")}</td><td>${esc(boardValue(row, "priority") || "—")}</td><td>${esc(boardValue(row, "iteration") || "—")}</td><td>${esc(boardValue(row, "target_date") || "—")}</td><td>${esc(boardValue(row, "package") || "—")}</td><td><div class="pb-tags">${labels(row)}</div></td></tr>`).join("")}</tbody></table></div>`;
    host.innerHTML = header + (!data.configured ? `<div class="card cbody">${esc(s.setup)}</div>` : data.error ? `<div class="card cbody">${esc(s.unavailable)} (${esc(data.error)})</div>` : (rows.length || (mode === "board" && statuses.length) ? (mode === "board" ? board : mode === "list" ? list : table) : `<div class="card cbody">${esc(s.empty)}</div>`));
    host.querySelector("[data-pb-refresh]")?.addEventListener("click", () => this._loadProjectBoard({ refreshCatalog: true }));
    host.querySelector("[data-pb-project]")?.addEventListener("change", (event) => this._selectProject(event.target.value ? Number(event.target.value) : null));
    host.querySelector("[data-pb-default]")?.addEventListener("click", () => this._selectProject(null));
    host.querySelector("[data-pb-clear]")?.addEventListener("click", () => { this._projectBoardFilters = {}; this._renderProjectBoard(); });
    for (const control of host.querySelectorAll?.("[data-pb-filter]") || []) control.addEventListener("change", () => { filters[control.dataset.pbFilter] = control.value; this._renderProjectBoard(); });
    for (const control of host.querySelectorAll?.("[data-pb-mode]") || []) control.addEventListener("click", () => { this._projectBoardMode = control.dataset.pbMode; this._renderProjectBoard(); });
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelProjects);
