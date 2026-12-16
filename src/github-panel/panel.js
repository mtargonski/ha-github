import { GITHUB_PANEL_HOME, GITHUB_PANEL_OWNED_SORTS, GITHUB_PANEL_SORTS, GITHUB_PANEL_TABS } from "./core.js";
import { GITHUB_PANEL_ICONS, GITHUB_PANEL_SCENE, GITHUB_PANEL_STRINGS, githubPanelEsc, githubPanelHideMode } from "./helpers.js";
import { githubPanelFold } from "./fold.js";
import { GITHUB_PANEL_STYLE } from "./panel-style.js";
import { githubPanelIcon, githubPanelSetHtml } from "./helpers.js";
// ── End of the folded top bar ──

// Contrast (ha-* charter: soft-shadowed cards): the cards stand out from the page and their rows from the cards, in a
// light theme (deeper soft shadow, rows tinted from the text colour) as in a dark one (cards raised a step with a thin
// edge). An adopted stylesheet, so it survives every render and comes after the panel's own styles.
const HA_PANEL_CONTRAST_CSS = `:host { --ha-card-box-shadow:0 1px 3px rgba(31,35,40,.10), 0 12px 30px rgba(47,111,222,.16); --secondary-background-color:color-mix(in srgb, var(--primary-text-color, #1f2328) 7%, var(--card-background-color, #fff)); --gh-sec:var(--secondary-background-color); }
:host(.contrast-dark) { --card-background-color:color-mix(in srgb, #fff 12%, var(--primary-background-color, #111)); --ha-card-background:var(--card-background-color); --secondary-background-color:color-mix(in srgb, #fff 19%, var(--primary-background-color, #111)); --ha-card-box-shadow:inset 0 0 0 1px rgba(255,255,255,.08), 0 10px 26px rgba(0,0,0,.45); }
.box, .card { box-shadow:var(--ha-card-box-shadow); }`;

/** Applies the contrast stylesheet once the shadow root exists, and follows Home Assistant's dark mode. */
function haPanelContrast(el, hass) {
  el.classList?.toggle("contrast-dark", Boolean(hass?.themes?.darkMode));
  const root = el.shadowRoot;
  if (el._contrastSheet) return;
  if (!root) {
    // The shadow root comes with the first render: try again right after it
    setTimeout(() => el.shadowRoot && !el._contrastSheet && haPanelContrast(el, hass), 0);
    return;
  }
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HA_PANEL_CONTRAST_CSS);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    el._contrastSheet = sheet;
  } catch (_err) {
    // No constructable stylesheet (tests): the panel keeps its own styles
  }
}

export class GitHubPanel extends HTMLElement {
  static STYLE = GITHUB_PANEL_STYLE;

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    // The counters and latest activity of the unfolded repository and of the account open their more-info dialog
    // (a click, or Enter / Space on the focused row); their GitHub links open as links.
    const moreInfo = (ev) => {
      const el = ev.target?.closest?.(".dt [data-entity]");
      if (!el || ev.target.closest("a")) return;
      if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: el.dataset.entity }, bubbles: true, composed: true }));
    };
    this.shadowRoot.addEventListener?.("click", moreInfo);
    this.shadowRoot.addEventListener?.("keydown", moreInfo);
    this._tab = GITHUB_PANEL_HOME;
    this._overview = null;
    this._settings = null;
    this._draft = {};
    this._query = "";
    this._busy = false;
    this._message = null; // { tone, text }
    this._confirm = null; // repository whose unfollowing is being confirmed
    this._selected = new Set(); // repositories not followed yet, ticked to follow them together
    this._items = null; // open issues and pull requests, loaded with the first of their tabs
    this._itemsBusy = false;
    this._itemRepo = ""; // repository filter of the Issues and Pull requests tabs
    this._mine = null; // my open pull requests (any repository), loaded when the My pull requests tab opens
    this._mineBusy = false;
    this._sort = "followed"; // order of the Repositories tab
    this._branches = null; // branches of my repositories, loaded when the Branches tab opens
    this._owned = null; // all my repositories with their counters, loaded when the My repositories tab opens
    this._ownedBusy = false;
    this._ownedQuery = "";
    this._ownedSort = "name";
    this._ownedOpen = null; // the unfolded repository of the My repositories tab
    this._repoItems = new Map(); // open issues and pull requests of the repositories unfolded there: name → answer
    this._branchesBusy = false;
    this._branchBusy = false; // deleting
    this._branchSel = new Set(); // ticked branches, "owner/repo\nbranch"
    this._branchQuery = "";
    this._branchConfirm = false;
    this._branchResult = null; // the last deletion's results
    this._gh = null; // the GitHub CLI on the Home Assistant host: { installed, authenticated, login, error }
    this._form = GitHubPanel.emptyForm(); // New repository
    this._creating = false;
    this._created = null; // the last creation's result, or { ok: false, error }
    try {
      const saved = localStorage.getItem("github_card.repos_sort");
      if (GITHUB_PANEL_SORTS.includes(saved)) this._sort = saved;
      const owned = localStorage.getItem("github_card.owned_sort");
      if (GITHUB_PANEL_OWNED_SORTS.includes(owned)) this._ownedSort = owned;
    } catch (_err) {
      // no storage: the default order
    }
  }

  // /github-config/<tab> opens that tab (Home Assistant sets the route; the base address is My repositories)
  set route(route) {
    const path = (route?.path || "").split("/").filter(Boolean)[0];
    const tab = GITHUB_PANEL_TABS.includes(path) && this._tabShown(path) ? path : GITHUB_PANEL_HOME;
    if (tab !== this._tab) this._showTab(tab);
  }

  set panel(panel) {
    this._panel = panel;
    this._syncBare();
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) this._menu.narrow = narrow;
    if (this._tabMenu) this._tabMenu.narrow = narrow;
    this._syncBare();
  }

  // The top bar hidden as saved (Settings): for everyone, or for a user who is not an administrator; until the settings
  // arrive, the panel's registration says it, so the bar is never shown then hidden while loading. The tabs stay.
  _bare() {
    const mode = githubPanelHideMode(this._settings?.hide_toolbar ?? this._panel?.config?.hide_toolbar);
    return mode === "all" || (mode === "non_admin" && this._hass?.user?.is_admin === false);
  }

  _syncBare() {
    this.toggleAttribute?.("bare", this._bare());
    // Where Home Assistant shows the menu button: narrow screen, or the sidebar set to always hidden
    this.toggleAttribute?.("menu", Boolean(this._narrow) || this._hass?.dockedSidebar === "always_hidden");
  }

  set hass(hass) {
    haPanelContrast(this, hass);
    const first = !this._hass;
    const before = this._lang();
    const identityChanged = this._hass?.user?.id !== hass?.user?.id || this._hass?.user?.is_admin !== hass?.user?.is_admin || this._hass?.connection !== hass?.connection;
    // Home Assistant sets hass on every state change of the house: the counters are redrawn only when a GitHub sensor
    // the panel shows changed, the top bar when the theme flips or its "updated … ago" line is 30 s old
    const counters = !first && this._watchedChanged(hass);
    const head = !first && (Boolean(hass?.themes?.darkMode) !== Boolean(this._hass?.themes?.darkMode) || Date.now() - (this._headAt || 0) > 30000);
    this._hass = hass;
    if (identityChanged) {
      if (!first) this._settings = null;
      this._boardPrefs = undefined;
      this._boardPrefsResult = "";
      this._boardPrefsBusy = false;
      this._boardPrefsOpen = false;
      this._issueBoardMode = undefined;
      this._boardPrefix = undefined;
      this._boardColumns = undefined;
      this._boardPrefixError = false;
      this._clearIssueBoard();
      if (!first && hass?.user?.is_admin === true) this._loadSettings();
      if (!first && this._tab === "issuesboard") this._loadIssueBoard();
    }
    if (this._menu) this._menu.hass = hass;
    if (this._tabMenu) this._tabMenu.hass = hass;
    this._syncBare();
    if (counters) this._updateInfo();
    if (head) this._renderHead();
    if (first) this._start();
    else if (this._lang() !== before) this._render();
  }

  connectedCallback() {
    if (this._hass && !this._unsub) this._subscribe();
    if (!this._fold && this.shadowRoot?.querySelector?.(".topbar")) this._attachFold();
    this._watchConnection(true);
    // Back on the panel after a failed load: try again now.
    if (this._hass && this._failed) this._reload();
    if (this._tab === "issuesboard" && !this._issueBoard && !this._issueBoardBusy) this._loadIssueBoard();
  }

  disconnectedCallback() {
    this._fold?.detach();
    this._fold = null;
    this._watchConnection(false);
    clearTimeout(this._retryTimer);
    this._clearIssueBoard();
    if (this._unsub) {
      this._unsub.then((off) => off()).catch(() => {});
      this._unsub = null;
    }
    if (this._itemsUnsub) {
      this._itemsUnsub.then((off) => off()).catch(() => {});
      this._itemsUnsub = null;
    }
    if (this._ownedUnsub) {
      this._ownedUnsub.then((off) => off()).catch(() => {});
      this._ownedUnsub = null;
    }
  }


  // The connection back (Home Assistant restarted, the app resumed): load again, the data may have changed meanwhile.
  _watchConnection(on) {
    const connection = this._hass?.connection;
    if (!connection?.addEventListener) return;
    this._onReady ||= () => { this._reload(); if (this._tab === "issuesboard") this._loadIssueBoard(); };
    connection.removeEventListener("ready", this._onReady);
    if (on) connection.addEventListener("ready", this._onReady);
  }

  // A load that failed (Home Assistant still starting, the connection dropped) is tried again after 2 s, 5 s, 15 s,
  // then every 30 s while the panel is shown, instead of leaving it empty.
  _retry(failed) {
    clearTimeout(this._retryTimer);
    this._failed = failed;
    if (!failed) {
      this._retries = 0;
      return;
    }
    const delay = [2000, 5000, 15000, 30000][Math.min(this._retries || 0, 3)];
    this._retries = (this._retries || 0) + 1;
    this._retryTimer = setTimeout(() => {
      if (this.isConnected) this._reload();
    }, delay);
  }

  async _reload() {
    this._loadFailed = false;
    // To handle of My repositories at once (cached by the integration): the tab's badge
    await Promise.all([this._loadSettings(), this._load(), this._loadGh(), this._loadOwnedTodo()]);
    // One retry for the lot, whichever failed
    this._retry(this._loadFailed);
  }
  // Full code when it has a table (sr-Latn), else its base (de-AT → de), else English
  _lang() {
    const code = this._hass?.language || "en";
    if (GITHUB_PANEL_STRINGS[code]) return code;
    const base = code.split("-")[0];
    return GITHUB_PANEL_STRINGS[base] ? base : "en";
  }

  _errorText(err) {
    for (const value of [err?.message, err?.error?.message, err?.error, err?.code, err?.error?.code, err]) {
      if (typeof value === "number") return String(value);
      if (typeof value === "string" && value.trim() && value !== "[object Object]") return value;
    }
    return "—";
  }

  _t(key, vars = {}) {
    if (key === "issuesboard") return "Issues Board";
    let text = GITHUB_PANEL_STRINGS[this._lang()][key] ?? GITHUB_PANEL_STRINGS.en[key] ?? key;
    for (const [k, v] of Object.entries(vars)) text = text.replace(`{${k}}`, () => (k === "error" ? this._errorText(v) : v));
    return text;
  }

  // The panel draws everything itself (the unfolded repository and the account too): no card to load.
  async _start() {
    this._render();
    this._subscribe();
    this._watchConnection(this.isConnected);
    await this._reload();
  }

  // Reload the list when the GitHub integration changes (a repository followed elsewhere, a reload)
  _subscribe() {
    if (this._unsub || !this._hass?.connection) return;
    this._unsub = this._hass.connection
      .subscribeMessage(
        (events) => {
          const changes = [].concat(events || []);
          if (!this._busy && changes.some((ev) => ev?.entry?.domain === "github")) this._load();
          if (changes.some((ev) => ev?.entry?.domain === "github_card")) {
            // Invalidate any outstanding admin requests when the PAT config changes.
            this._clearIssueBoard();
            if (this._tab === "issuesboard") this._loadIssueBoard();
            this._ownedSeq = (this._ownedSeq || 0) + 1;
            this._ownedTodoSeq = (this._ownedTodoSeq || 0) + 1;
            for (const row of this._owned?.repositories || []) {
              if (row.pat_only) this._repoItems.delete(row.name);
            }
            if (this._owned) this._owned.repositories = (this._owned.repositories || []).filter((row) => !row.pat_only);
            this._ownedTodo = null;
            this._ownedBusy = false;
            this._renderOwned();
            this._renderMyIssues();
            this._updateTabBadges();
            this._loadOwnedTodo();
            this._loadOwned();
          }
        },
        { type: "config_entries/subscribe" },
      )
      .catch(() => () => {});
    this._subscribeItems();
    this._subscribeOwned();
  }

  // My repositories: pushed after each background fetch (when an interval is set in Settings)
  _subscribeOwned() {
    if (this._ownedUnsub || !this._hass?.connection) return;
    this._ownedUnsub = this._hass.connection
      .subscribeMessage(
        (owned) => {
          if (!owned) return;
          // A background OAuth snapshot never replaces the merged, on-demand private list.
          if (owned.pat_enabled || this._owned?.pat_enabled) {
            if (!this._ownedBusy && this._owned) this._loadOwned();
            return;
          }
          if (owned.error && this._owned?.repositories?.length) return;
          this._owned = owned;
          this._renderOwned();
          // The background fetch refreshed To handle too: read it from the cache
          this._loadOwnedTodo();
        },
        { type: "github_card/subscribe_owned" },
      )
      .catch(() => () => {});
  }

  // The open issues and pull requests: pushed by the background poller (the current snapshot at once, then after
  // each fetch), so the panel shows them without ever querying GitHub when a tab opens.
  _subscribeItems() {
    if (this._itemsUnsub || !this._hass?.connection) return;
    this._itemsUnsub = this._hass.connection
      .subscribeMessage(
        (items) => {
          this._items = items;
          this._itemsBusy = false;
          this._renderItems("issues");
          this._renderItems("pulls");
          this._renderHandle();
          this._updateTabBadges();
          // The normal OAuth poll also refreshes on-demand private data while the admin panel is open.
          this._loadOwnedTodo();
          if (this._owned?.pat_enabled && !this._ownedBusy) this._loadOwned();
        },
        { type: "github_card/subscribe_items" },
      )
      .catch(() => () => {});
  }

  async _load() {
    try {
      this._overview = await this._hass.callWS({ type: "github_card/repositories" });
      // Known: Issues and Pull requests follow the followed repositories from now on
      this._overviewOk = true;
      // The error of a failed load goes once a load succeeds (a retry, the connection back).
      if (this._message && this._message === this._loadError) this._message = null;
    } catch (err) {
      this._message = { tone: "bad", text: this._t("error", { error: err?.message || err }) };
      this._loadError = this._message;
      this._overview = this._overview || { configured: true, followed: [], offered: [], offered_error: true };
      this._loadFailed = true;
    }
    this._syncTabs();
    this._renderRepos();
    // My repositories flags the followed ones
    if (this._owned) this._renderOwned();
  }

  async _loadSettings() {
    const hass = this._hass;
    const current = () => this._hass?.user?.id === hass?.user?.id && this._hass?.user?.is_admin === hass?.user?.is_admin && this._hass?.connection === hass?.connection;
    try {
      const response = await hass.callWS({ type: "github_card/settings" });
      if (!current()) return;
      this._settings = response.settings;
      this._workflowStatus = response.workflow_status;
      this._workflowDiagnostics = response.workflow_diagnostics;
    } catch (_err) {
      if (!current()) return;
      this._settings = this._settings || { filter: "", suggest_starred: true, ignore_archived: false, notify_issues: false, notify_pulls: false, notify_releases: false, refresh_minutes: 15 };
      this._loadFailed = true;
    }
    this._syncBare();
    this._renderSettings();
    this._renderCreate();
    this._renderBranches();
    this._renderOwned();
    if (this._tab === "issuesboard") {
      if (this._boardRequestedState && this._boardRequestedState !== this._boardPreferences().issue_board_state) this._loadIssueBoard();
      else this._renderIssueBoard();
    }
  }

  // ── Tabs ──

  /** Whether a tab may open (an address to it): New repository only when gh is signed in, Issues and Pull requests
   * only with followed repositories — until the status or the repositories arrive, an address to them is kept. */
  _tabShown(tab) {
    if (tab === "create") return !this._gh || Boolean(this._gh.authenticated);
    if (tab === "issues" || tab === "pulls") return !this._overviewOk || this._hasFollowed();
    return true;
  }

  /** The tabs in the row: New repository once gh is known to be signed in, Issues and Pull requests once followed
   * repositories are known (they list only the followed repositories' items). */
  _tabs() {
    return GITHUB_PANEL_TABS.filter((tab) => {
      if (tab === "create") return Boolean(this._gh?.authenticated);
      if (tab === "issues" || tab === "pulls") return Boolean(this._overviewOk) && this._hasFollowed();
      return true;
    });
  }

  _hasFollowed() {
    return Boolean(this._overview?.followed?.length);
  }

  /** The row's tabs shown or hidden as `_tabs()` says; an open tab that is no longer offered goes back to the first tab (My repositories). */
  _syncTabs() {
    const shown = this._tabs();
    for (const tab of GITHUB_PANEL_TABS) {
      const button = this.shadowRoot?.getElementById?.(`tabbtn-${tab}`);
      if (button) button.hidden = !shown.includes(tab);
    }
    if (!this._tabShown(this._tab)) this._goTab(GITHUB_PANEL_HOME);
  }

  _goTab(tab, focus) {
    if (!GITHUB_PANEL_TABS.includes(tab) || !this._tabShown(tab)) return;
    this._showTab(tab, focus);
    const base = (this._panel?.url_path || "github-config").replace(/^\//, "");
    try {
      history.replaceState(history.state, "", `/${base}${tab === GITHUB_PANEL_HOME ? "" : `/${tab}`}`);
    } catch (_err) {
      // no history (a test, a sandboxed page): the tab still shows
    }
  }

  _showTab(tab, focus) {
    const previous = this._tab;
    this._tab = tab;
    const root = this.shadowRoot;
    root.querySelector?.("main")?.classList.toggle("issuesboard-wide", tab === "issuesboard");
    if (previous === "issuesboard" && tab !== "issuesboard") this._clearIssueBoard();
    for (const button of root.querySelectorAll?.(".tab") || []) {
      const selected = button.dataset.tab === tab;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      if (selected && focus) button.focus({ preventScroll: true });
    }
    for (const name of GITHUB_PANEL_TABS) {
      const section = root.getElementById?.(`tab-${name}`);
      if (section) section.hidden = name !== tab;
    }
    // The issues and pull requests are not fetched when their tab opens: a background poller fetches them on its
    // interval and pushes them here (see _subscribeItems).
    // My pull requests are not followed repositories, so they load the first time their tab opens (then cached).
    if (tab === "mine" && !this._mine && !this._mineBusy) this._loadMine();
    if (tab === "branches" && !this._branches && !this._branchesBusy) this._loadBranches();
    if (tab === "owned" && !this._owned && !this._ownedBusy) this._loadOwned();
    if (tab === "issuesboard") {
      if (!this._issueBoard && !this._issueBoardBusy) this._loadIssueBoard();
      this._renderIssueBoard();
    }
    if (tab === "myissues") {
      if (!this._ownedTodo) this._loadOwnedTodo();
      else this._renderMyIssues();
    }
  }

  _render() {
    const root = this.shadowRoot;
    const tabs = GITHUB_PANEL_TABS.map((tab) => {
      const selected = tab === this._tab;
      const count = this._tabCount(tab);
      const badge = count ? `<span class="badge" aria-hidden="true">${count}</span>` : "";
      const hidden = this._tabs().includes(tab) ? "" : " hidden";
      return `<button class="tab${selected ? " active" : ""}" role="tab" id="tabbtn-${tab}" data-tab="${tab}" aria-selected="${selected}" aria-controls="tab-${tab}" tabindex="${selected ? 0 : -1}"${hidden}>${githubPanelEsc(this._t(tab))}${badge}</button>`;
    }).join("");
    root.innerHTML = `
      <style>${GitHubPanel.STYLE}</style>
      <div class="topbar"><div class="banner${this._hass?.themes?.darkMode ? " night" : ""}">${GITHUB_PANEL_SCENE}
        <div class="bhead"><ha-menu-button class="hmenu"></ha-menu-button><div class="hinfo" style="display:contents"></div></div>
        <div class="hacts"></div></div></div>
      <div class="tabs" role="tablist"><ha-menu-button class="tabmenu"></ha-menu-button>${tabs}</div>
      <main>
        <section id="tab-repos" role="tabpanel" aria-labelledby="tabbtn-repos"><div id="repos"></div></section>
        <section id="tab-owned" role="tabpanel" aria-labelledby="tabbtn-owned"><div id="owned"></div></section>
        <section id="tab-myissues" role="tabpanel" aria-labelledby="tabbtn-myissues"><div id="myissues"></div></section>
        <section id="tab-issuesboard" role="tabpanel" aria-labelledby="tabbtn-issuesboard"><div id="issuesboard"></div></section>
        <section id="tab-issues" role="tabpanel" aria-labelledby="tabbtn-issues"><div id="issues"></div></section>
        <section id="tab-pulls" role="tabpanel" aria-labelledby="tabbtn-pulls"><div id="pulls"></div></section>
        <section id="tab-mine" role="tabpanel" aria-labelledby="tabbtn-mine"><div id="mine"></div></section>
        <section id="tab-branches" role="tabpanel" aria-labelledby="tabbtn-branches"><div id="branches"></div></section>
        <section id="tab-create" role="tabpanel" aria-labelledby="tabbtn-create"><div id="create"></div></section>
        <section id="tab-settings" role="tabpanel" aria-labelledby="tabbtn-settings"><div id="settings"></div></section>
      </main>`;
    this._menu = root.querySelector(".topbar ha-menu-button");
    this._renderHead();
    this._tabMenu = root.querySelector(".tabmenu");
    for (const menu of [this._menu, this._tabMenu]) {
      if (!menu) continue;
      menu.hass = this._hass;
      menu.narrow = this._narrow;
    }
    for (const button of root.querySelectorAll(".tab")) {
      button.addEventListener("click", () => this._goTab(button.dataset.tab));
      // Left and right arrows move between the tabs, as in a native tab bar
      button.addEventListener("keydown", (ev) => {
        const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        ev.preventDefault();
        const tabs = this._tabs();
        const i = tabs.indexOf(this._tab);
        this._goTab(tabs[(i + step + tabs.length) % tabs.length], true);
      });
    }
    this._showTab(this._tab);
    this._renderRepos();
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    this._renderMine();
    this._renderOwned();
    this._renderBranches();
    this._renderCreate();
    this._renderSettings();
    this._attachFold();
  }

  /** The top bar folds on scroll into one bar with the tabs as icon pills (see githubPanelFold). */
  _attachFold() {
    this._fold?.detach();
    const I = GITHUB_PANEL_ICONS;
    this._fold = githubPanelFold(this, {
      top: ".topbar",
      tabs: ".tabs",
      tab: ".tab:not([hidden])",
      key: (b) => b.dataset.tab,
      icons: { repos: I.code, owned: I.account, myissues: I.issue, issuesboard: I.issue, issues: I.issue, pulls: I.pr, mine: I.account, branches: I.branch, create: I.plus, settings: I.cog },
      badge: ".badge",
      name: ".topbar .bname",
      sub: ".topbar .bsub",
      icon: ".topbar .badge-ic",
      status: ".topbar .stpill",
      acts: ".topbar .hacts > *",
      accent: "var(--gh-accent)",
      menu: () => ({ hass: this._hass, narrow: this._narrow, show: this.hasAttribute("menu") }),
    });
  }


  /** The GitHub sensors the panel shows (followed repositories' rows and details, the account), kept per overview. */
  _watchedIds() {
    const o = this._overview;
    if (this._watched?.overview !== o) {
      const ids = [...Object.values(o?.sensors || {}).flatMap((m) => Object.values(m)), ...Object.values(o?.account || {})];
      this._watched = { overview: o, ids };
    }
    return this._watched.ids;
  }

  /** Whether one of the shown GitHub sensors changed between the current hass and `hass` (state objects are replaced
   * on change, so an identity check is enough). */
  _watchedChanged(hass) {
    const before = this._hass?.states;
    const after = hass?.states;
    if (!before || !after) return true;
    // A GitHub sensor renamed, disabled or moved: the entity registry changed
    if (hass.entities !== this._hass.entities) return true;
    return this._watchedIds().some((id) => before[id] !== after[id]);
  }

  /** The top bar across the page: GitHub, how many repositories are followed, the account and when the items were
   * fetched; Refresh, the account on GitHub and the integration as round buttons. Its menu button is kept. */
  _renderHead() {
    this._headAt = Date.now();
    const root = this.shadowRoot;
    const info = root?.querySelector?.(".topbar .hinfo");
    if (!info) return;
    const esc = githubPanelEsc;
    const o = this._overview;
    root.querySelector(".topbar .banner")?.classList.toggle("night", Boolean(this._hass?.themes?.darkMode));
    const pill = o?.configured ? `<span class="stpill" role="status">${esc(this._t("summary", { followed: o.followed.length, offered: o.offered.length }))}</span>` : "";
    const sub = [o?.login ? `github.com/${o.login}` : "", this._fetchedLine(this._items)].filter(Boolean).join(" · ");
    githubPanelSetHtml(info, `<span class="badge-ic">${githubPanelIcon("code")}</span>
      <div class="btitles"><div class="brow"><span class="bname">${esc(this._t("title"))}</span>${pill}</div>${sub ? `<div class="bsub">${esc(sub)}</div>` : ""}</div>`);
    const acts = root.querySelector(".topbar .hacts");
    const refresh = esc(this._t("refresh"));
    const cog = esc(this._t("open_integration"));
    const gh = esc(this._t("open_github"));
    const html = `<button data-action="head-refresh" class="${this._itemsBusy ? "spin" : ""}" title="${refresh}" aria-label="${refresh}"${this._itemsBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}</button>
      ${o?.login ? `<a href="https://github.com/${esc(o.login)}" target="_blank" rel="noopener noreferrer" title="${gh}" aria-label="${gh}">${githubPanelIcon("open")}</a>` : ""}
      <a href="/config/integrations/integration/github" title="${cog}" aria-label="${cog}">${githubPanelIcon("cog")}</a>`;
    // Rewritten (and its button bound again) only when it changed: a state update leaves the top bar alone
    if (!githubPanelSetHtml(acts, html)) return;
    acts.querySelector("[data-action=head-refresh]")?.addEventListener("click", () => this._refreshItems());
  }
}
