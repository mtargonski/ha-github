// A read-only admin dashboard card. No private data is stored in HA entities or browser storage.
import { esc } from "./helpers.js";

const ISSUES_COPY = {
  en: { title: "GitHub issues", refresh: "Refresh", loading: "Loading issues…", empty: "No open issues", denied: "Administrator access required.", error: "Could not load issues.", partial: "Some data could not be loaded.", showing: "Showing", updated: "Updated", repository: "Repository (owner/name, empty = all)", limit: "Maximum issues", interval: "Refresh interval (minutes)", labels: "Show labels", cardTitle: "Title", projectStatus: "Status", priority: "Priority", group: "Group by project status", unassigned: "No readable status", projectError: "Project data unavailable; issues are still shown.", projectRedacted: "GitHub hid project items. The project token cannot identify some private issues.", projectMatched: "Project matches" },
  pl: { title: "Zgłoszenia GitHub", refresh: "Odśwież", loading: "Pobieranie zgłoszeń…", empty: "Brak otwartych zgłoszeń", denied: "Wymagany dostęp administratora.", error: "Nie udało się pobrać zgłoszeń.", partial: "Nie udało się pobrać części danych.", showing: "Wyświetlono", updated: "Aktualizacja", repository: "Repozytorium (właściciel/nazwa, puste = wszystkie)", limit: "Maksymalna liczba zgłoszeń", interval: "Odświeżanie (minuty)", labels: "Pokaż etykiety", cardTitle: "Tytuł", projectStatus: "Status", priority: "Priorytet", group: "Grupuj według statusu projektu", unassigned: "Brak dostępnego statusu", projectError: "Dane projektu niedostępne. Zgłoszenia nadal są widoczne.", projectRedacted: "GitHub ukrył elementy projektu. Token Projects nie pozwala zidentyfikować części prywatnych zgłoszeń.", projectMatched: "Dopasowania w projekcie" },
};
const issueCopy = (hass) => ISSUES_COPY[(hass?.locale?.language || hass?.language || "en").split("-")[0]] || ISSUES_COPY.en;
const issueRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const issueInt = (value, fallback, min, max) => Number.isInteger(Number(value)) && value !== "" && value != null
  ? Math.min(max, Math.max(min, Number(value))) : fallback;

export function issueCardConfig(config) {
  const repository = String(config.repository || "").trim();
  if (repository && !issueRepo.test(repository)) throw new Error("Repository must be owner/name");
  return { ...config, repository, max_issues: issueInt(config.max_issues, 20, 1, 100),
    refresh_minutes: issueInt(config.refresh_minutes, 5, 1, 60), show_labels: config.show_labels !== false, group_by_status: config.group_by_status === true };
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

export class GitHubIssuesCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._seq = 0;
    this._visible = false;
    this._rows = [];
    this._visibilityChange = () => this._syncVisibility();
  }

  static getStubConfig() { return { type: "custom:github-issues-card", max_issues: 10 }; }
  static getConfigElement() { return document.createElement("github-issues-card-editor"); }
  getCardSize() { return Math.min(12, 2 + Math.ceil((this._rows?.length || 0) * 0.8)); }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

  setConfig(config) {
    this._config = issueCardConfig(config);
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
    document.addEventListener("visibilitychange", this._visibilityChange);
    this._subscribe();
    this._render();
    this._syncVisibility();
  }

  disconnectedCallback() {
    this._observer?.disconnect();
    this._observer = null;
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
    this._project = null;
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
      this._rows = result.error ? [] : issueCardRows(result.issues, this._config.repository, this._config.max_issues);
      this._total = result.error ? 0 : Math.max(this._rows.length, Number(result.total) || 0);
      this._error = !!result.error;
      this._warning = !!result.warning || !!result.truncated;
      this._updated = result.fetched_at || null;
      this._project = result.error ? null : result.project || null;
    } catch {
      if (seq !== this._seq || !this._active()) return;
      this._rows = [];
      this._total = 0;
      this._error = true;
      this._warning = false;
      this._updated = null;
      this._project = null;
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
    const admin = this._admin();
    const title = esc((admin && config.title) || s.title);
    const rows = admin ? this._rows : [];
    const date = this._updated && Number.isFinite(Number(this._updated)) ? new Date(Number(this._updated) * 1000).toLocaleString(s === ISSUES_COPY.pl ? "pl" : "en") : "";
    const status = !admin ? s.denied : this._error ? s.error : this._busy && !this._loaded ? s.loading : this._loaded && !rows.length ? s.empty : "";
    const count = this._loaded && admin && !this._error ? `<span class="count">${esc(this._total)}</span>` : "";
    const renderRow = (row) => {
      // Build links from validated owner/name and issue number, never from untrusted URL fields.
      const href = "https://github.com/" + row.repo.split("/").map(encodeURIComponent).join("/") + "/issues/" + row.number;
      const updated = row.updated && Number.isFinite(Date.parse(row.updated))
        ? new Date(row.updated).toLocaleDateString(issueCopy(this._hass) === ISSUES_COPY.pl ? "pl" : "en")
        : "";
      const projectFields = [["projectStatus", row.project?.status], ["priority", row.project?.priority]]
        .filter(([, value]) => typeof value === "string" && value)
        .map(([key, value]) => `<span class="project-field">${esc(s[key])}: ${esc(value)}</span>`).join("");
      const labels = config.show_labels ? (Array.isArray(row.labels) ? row.labels.slice(0, 6) : []).map((label) => {
        const color = /^[0-9a-f]{6}$/i.test(label?.color || "") ? "#" + label.color : "var(--secondary-text-color)";
        return `<span class="label" style="--label-color:${color}">${esc(label?.name)}</span>`;
      }).join("") : "";
      return `<a class="issue" href="${esc(href)}" target="_blank" rel="noopener noreferrer"><ha-icon class="dot" icon="mdi:record-circle-outline"></ha-icon><span class="body"><strong>${esc(row.title)}</strong><small>${esc(row.repo)} #${row.number}${updated ? " · " + esc(s.updated + ": " + updated) : ""}</small>${projectFields ? `<span class="labels">${projectFields}</span>` : ""}${labels ? `<span class="labels">${labels}</span>` : ""}</span><ha-icon class="open" icon="mdi:open-in-new"></ha-icon></a>`;
    };
    const grouped = config.group_by_status && rows.some((row) => row.project?.status);
    const groups = new Map();
    if (grouped) for (const row of rows) {
      const status = row.project?.status || "";
      if (!groups.has(status)) groups.set(status, []);
      groups.get(status).push(row);
    }
    const items = grouped ? [...groups].sort(([a], [b]) => !a ? 1 : !b ? -1 : a.localeCompare(b))
      .map(([key, group]) => `<h3 class="group">${esc(key || s.unassigned)} <span>${group.length}</span></h3>${group.map(renderRow).join("")}`).join("") : rows.map(renderRow).join("");
    const project = admin ? this._project : null;
    const projectNote = project?.configured ? [
      project.error ? s.projectError : `${s.projectMatched}: ${Number(project.matched) || 0}`,
      project.redacted ? s.projectRedacted : "",
    ].filter(Boolean).join(" · ") : "";
    this.shadowRoot.innerHTML = `<style>
      :host{display:block} ha-card{padding:16px;overflow:hidden} header{display:flex;align-items:center;gap:8px;margin-bottom:12px}
      h2{font-size:var(--ha-font-size-l,18px);font-weight:600;margin:0;flex:1;overflow-wrap:anywhere}
      .count{font-size:12px;background:var(--secondary-background-color);border-radius:12px;padding:4px 9px}
      button{color:var(--primary-text-color);border:0;background:transparent;cursor:pointer;padding:7px;border-radius:20px}button:hover{background:var(--secondary-background-color)}button:disabled{opacity:.5;cursor:default}
      .issue{display:flex;align-items:flex-start;gap:10px;padding:10px 0;border-top:1px solid var(--divider-color);color:var(--primary-text-color);text-decoration:none}
      .issue:hover{background:var(--secondary-background-color)}.body{flex:1;min-width:0;display:grid;gap:4px;overflow-wrap:anywhere}
      strong{font-size:14px;font-weight:600;line-height:1.35}small,.note,.foot{color:var(--secondary-text-color);font-size:12px}
      .dot{color:var(--success-color,#3fb950);--mdc-icon-size:20px}.open{color:var(--secondary-text-color);--mdc-icon-size:16px}
      .labels{display:flex;gap:5px;flex-wrap:wrap}.label{border:1px solid var(--label-color);border-radius:12px;padding:1px 6px;font-size:11px}
      .project-field{font-size:11px;background:var(--secondary-background-color);border-radius:8px;padding:3px 7px}.group{font-size:14px;margin:14px 0 6px}.group span{color:var(--secondary-text-color);font-weight:400}
      .note{padding:8px 0}.foot{padding-top:10px;display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between}
      button:focus-visible,.issue:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
    </style><ha-card><header><ha-icon icon="mdi:github"></ha-icon><h2>${title}</h2>${count}${admin ? `<button data-refresh aria-label="${esc(s.refresh)}" title="${esc(s.refresh)}"${this._busy ? " disabled" : ""}><ha-icon icon="mdi:refresh"></ha-icon></button>` : ""}</header>
    ${status ? `<div class="note" role="status">${esc(status)}</div>` : ""}${admin && this._warning ? `<div class="note" role="status">${esc(s.partial)}</div>` : ""}${projectNote ? `<div class="note" role="status">${esc(projectNote)}</div>` : ""}${items}
    ${admin && this._loaded && !this._error ? `<div class="foot"><span>${esc(s.showing)} ${rows.length}/${esc(this._total)}</span><span>${date ? esc(s.updated + ": " + date) : ""}</span></div>` : ""}</ha-card>`;
    this.shadowRoot.querySelector("[data-refresh]")?.addEventListener("click", () => this._load(true));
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
    this._form.computeLabel = ({ name }) => ({ title: s.cardTitle, repository: s.repository, max_issues: s.limit, refresh_minutes: s.interval, show_labels: s.labels, group_by_status: s.group })[name] || name;
    if (!this._schema) this._schema = [
      { name: "title", selector: { text: {} } }, { name: "repository", selector: { text: {} } },
      { name: "max_issues", selector: { number: { min: 1, max: 100, mode: "box" } } },
      { name: "refresh_minutes", selector: { number: { min: 1, max: 60, mode: "box" } } },
      { name: "show_labels", selector: { boolean: {} } },
      { name: "group_by_status", selector: { boolean: {} } },
    ];
    this._form.schema = this._schema;
    if (this._last !== this._config) {
      this._last = this._config;
      this._form.data = { max_issues: 20, refresh_minutes: 5, show_labels: true, group_by_status: false, ...this._config };
    }
  }
}
