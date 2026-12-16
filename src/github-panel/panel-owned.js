import { GITHUB_PANEL_OWNED_SORTS, GITHUB_PANEL_OWNED_TODO } from "./core.js";
import { GITHUB_PANEL_LATEST, GITHUB_PANEL_REPO_STATS, githubPanelEsc, githubPanelIcon, githubPanelKeepView, githubPanelSetHtml } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// My repositories tab: every repository you own, followed or not, its counters, details and open items, To
// handle, the search in place, Follow / Stop following.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelOwned {
  // ── My repositories tab ──

  // Every repository I own, followed or not, with the counters and latest activity of the Repositories tab (from the
  // GitHub API, not the GitHub integration's sensors); loaded the first time the tab opens (cached by the integration
  // a few minutes), Refresh asks GitHub again.
  async _loadOwned(refresh = false) {
    if (!this._hass) return;
    if (!refresh && !this._ownedTodo) this._loadOwnedTodo();
    const seq = (this._ownedSeq = (this._ownedSeq || 0) + 1);
    this._ownedBusy = true;
    this._renderOwned();
    try {
      const result = await this._hass.callWS({ type: "github_card/owned", refresh });
      if (this._ownedSeq !== seq) return;
      if (result.error && !result.pat_enabled && !this._owned?.pat_enabled) throw result.error;
      // Private results are never retained across refreshes or a credential change.
      if (result.pat_enabled || this._owned?.pat_enabled) {
        for (const row of this._owned?.repositories || []) {
          if (row.pat_only) this._repoItems.delete(row.name);
        }
      }
      this._owned = result;
      if (result.repositories?.some((row) => row.pat_only && row.name === this._ownedOpen)) {
        this._loadRepoItems(this._ownedOpen, true);
      }
    } catch (err) {
      if (this._ownedSeq !== seq) return;
      const rows = this._owned?.repositories || [];
      for (const row of rows) {
        if (row.pat_only) this._repoItems.delete(row.name);
      }
      this._owned = { repositories: rows.some((row) => row.pat_only) ? rows.filter((row) => !row.pat_only) : rows, error: this._errorText(err) };
    }
    this._ownedBusy = false;
    this._renderOwned();
  }

  /** To handle in My repositories: the latest open pull requests of others on all my repositories (followed or not),
   * from a GitHub search; the issues have their own tab (My issues); nothing before it loads. */
  _ownedHandleHtml() {
    const t = this._ownedTodo;
    if (!t || t.busy) return "";
    const errors = [...new Set([t.error, t.oauth_error, t.pat_error && `PAT: ${t.pat_error}`, t.totals_limited ? (this._lang()==="pl"?"Niepełne liczniki (limity API).":"Partial totals (API limits).") : null].filter(Boolean))];
    const notes = errors.map((error) => `<div class="note bad" role="status">${githubPanelEsc(this._t("items_error", { error }))}</div>`).join("");
    const list = t.error && !t.pulls?.length ? "" : this._handleCardHtml(this._ownedPulls(), GITHUB_PANEL_OWNED_TODO, "copy-owned-handle", "nothing_to_handle_owned");
    return notes + list;
  }

  /** To handle's items without the issues (in My issues). */
  _ownedPulls() {
    return { pulls: this._ownedTodo?.pulls || [], issues: [] };
  }

  _bindOwnedHandle(host) {
    host.querySelector("[data-action=copy-owned-handle]")?.addEventListener("click", (ev) =>
      this._copyLinks(this._handleItems(this._ownedPulls(), GITHUB_PANEL_OWNED_TODO).map(([i]) => i), ev.currentTarget),
    );
  }

  /** Load To handle of My repositories (cached by the integration a few minutes; `refresh` asks GitHub again). */
  async _loadOwnedTodo(refresh = false) {
    if (!this._hass) return;
    const seq = (this._ownedTodoSeq = (this._ownedTodoSeq || 0) + 1);
    this._ownedTodo = { ...(this._ownedTodo || {}), busy: !this._ownedTodo?.fetched_at };
    try {
      const result = await this._hass.callWS({ type: "github_card/owned_todo", refresh });
      if (this._ownedTodoSeq !== seq) return;
      this._ownedTodo = result;
    } catch (err) {
      if (this._ownedTodoSeq !== seq) return;
      this._ownedTodo = { issues: [], pulls: [], error: this._errorText(err) };
    }
    const slot = this.shadowRoot?.getElementById?.("owned-handle");
    if (slot && githubPanelSetHtml(slot, this._ownedHandleHtml())) this._bindOwnedHandle(slot);
    this._renderMyIssues();
    this._updateTabBadges();
  }

  /** My repositories, the archived ones left out when Settings say so (the list, its count and its totals). */
  _ownedShown() {
    const all = this._owned?.repositories || [];
    return this._settings?.owned_hide_archived ? all.filter((r) => !r.archived) : all;
  }

  /** My repositories matching the search, in the chosen order (by name, or by a counter, highest first). */
  _ownedRows(search = true) {
    const q = search ? this._ownedQuery.trim().toLowerCase() : "";
    const rows = this._ownedShown().filter((r) => !q || `${r.name} ${r.description || ""}`.toLowerCase().includes(q));
    const byName = (a, b) => a.name.localeCompare(b.name);
    const key = { stars: "stargazers_count", issues: "issues_count", pulls: "pulls_count" }[this._ownedSort];
    if (this._ownedSort === "pushed") return rows.sort((a, b) => String(b.pushed || "").localeCompare(String(a.pushed || "")) || byName(a, b));
    if (key) return rows.sort((a, b) => (b.stats?.[key] ?? -1) - (a.stats?.[key] ?? -1) || byName(a, b));
    return rows.sort(byName);
  }

  /** A counter of one of my repositories, or its latest release's name (for the row). */
  _ownedValue(r, key) {
    if (key === "latest_release") return r.latest?.latest_release?.state ?? null;
    // Rows, totals and details all use the cumulative Marketplace count.
    if (key === "latest_release_downloads") return r.stats?.downloads_total ?? null;
    return r.stats?.[key] ?? null;
  }

  _ownedDetailHtml(r) {
    const tiles = this._statTilesHtml(GITHUB_PANEL_REPO_STATS, (key) => ({ v: this._ownedValue(r, key) }));
    const latest = GITHUB_PANEL_LATEST.map(([key, icon]) => [key, icon, r.latest?.[key] || null]);
    return `${this._detailBodyHtml(tiles, latest)}${this._repoItemsHtml(r.name)}`;
  }

  /** The open pull requests, then the open issues, of a repository unfolded in My repositories (loaded on unfolding). */
  _repoItemsHtml(repo) {
    const esc = githubPanelEsc;
    const data = this._repoItems.get(repo);
    if (!data || data.busy) return `<div class="ritems"><div class="note" role="status">${esc(this._t("loading"))}</div></div>`;
    if (data.error) return `<div class="ritems"><div class="note bad" role="status">${esc(this._t("items_error", { error: data.error }))}</div></div>`;
    const total = data.totals?.[Object.keys(data.totals || {})[0]] || {};
    const section = (kind, list, n, none) => {
      const more = n > list.length ? `<a class="more-gh" href="https://github.com/${esc(repo)}/${kind === "pulls" ? "pulls" : "issues"}" target="_blank" rel="noopener noreferrer">${esc(this._t("o_more", { n: n - list.length }))}</a>` : "";
      return `<div class="rsec"><h3 class="rhead">${githubPanelIcon(kind === "pulls" ? "pr" : "issue")}${esc(this._t(kind))} · ${esc(n)}</h3>
        <div class="rows">${list.length ? list.map((i) => this._itemHtml(i, kind, false, true)).join("") : `<div class="note">${esc(this._t(none))}</div>`}</div>${more}</div>`;
    };
    const pulls = data.pulls || [];
    const issues = data.issues || [];
    return `<div class="ritems">${section("pulls", pulls, total.pulls ?? pulls.length, "no_pulls")}${section("issues", issues, total.issues ?? issues.length, "no_issues")}</div>`;
  }

  /** Load the open items of `repo` (once, unless `refresh`), then redraw its details if still unfolded. */
  async _loadRepoItems(repo, refresh = false) {
    if (!this._hass || (!refresh && this._repoItems.has(repo))) return;
    // Only the latest request of a repository is kept: an older answer arriving last (a Refresh while loading) is dropped
    const seq = (this._repoItemsSeq = (this._repoItemsSeq || 0) + 1);
    this._repoItems.set(repo, { busy: true, seq });
    let data;
    try {
      const pat = Boolean(this._owned?.repositories?.find((row) => row.name === repo)?.pat_only);
      data = await this._hass.callWS({ type: "github_card/repo_items", repo, refresh, ...(pat ? { pat: true } : {}) });
      if (pat && !data.error && this._repoItems.get(repo)?.seq === seq) {
        const row = this._owned?.repositories?.find((r) => r.name === repo && r.pat_only);
        const totals = data.totals?.[Object.keys(data.totals || {})[0]];
        if (row && totals) {
          row.stats = { ...row.stats, issues_count: totals.issues, pulls_count: totals.pulls, ...(Number.isInteger(totals.closed_issues)?{closed_issues_count:totals.closed_issues}:{}), ...(Number.isInteger(totals.merged_pulls)?{merged_pulls_count:totals.merged_pulls}:{}), ...(Number.isInteger(totals.watchers)?{subscribers_count:totals.watchers}:{}) };
        }
      }
    } catch (err) {
      data = { error: this._errorText(err) };
    }
    if (this._repoItems.get(repo)?.seq !== seq) return;
    this._repoItems.set(repo, data);
    if (this._ownedOpen === repo) this._renderOwned();
  }

  _ownedRowHtml(r) {
    const esc = githubPanelEsc;
    const open = this._ownedOpen === r.name;
    const flags = [
      this._overview?.followed?.includes(r.name) ? ["followed", "good"] : null,
      r.private ? ["o_private", "muted"] : null,
      r.fork ? ["o_fork", "muted"] : null,
      r.archived ? ["o_archived", "warn"] : null,
    ]
      .filter(Boolean)
      .map(([key, tone]) => `<span class="rev flag ${tone}">${esc(this._t(key))}</span>`)
      .join("");
    const link = `<a class="link" href="https://github.com/${esc(r.name)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a>`;
    const details = esc(this._t("details"));
    // Your repositories are followed (or no longer) from here; stopping asks first, as in Repositories
    const followed = Boolean(this._overview?.followed?.includes(r.name));
    const disabled = this._busy || !this._overview?.configured ? " disabled" : "";
    if (this._ownedConfirm === r.name)
      return `<div class="row confirm"><div class="note">${esc(this._t("confirm_unfollow", { repo: r.name }))}</div>
          <div class="b"><button class="act quiet" data-action="owned-cancel">${esc(this._t("cancel"))}</button>
          <button class="act bad" data-action="owned-unfollow-confirmed" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button></div></div>`;
    const follow = r.pat_only ? "" : followed
      ? `<button class="act quiet" data-action="owned-unfollow" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button>`
      : `<button class="act" data-action="owned-follow" data-repo="${esc(r.name)}"${disabled}>${githubPanelIcon("plus")}${esc(this._t("follow"))}</button>`;
    return `<div class="row${open ? " open" : ""}${r.archived ? " dim" : ""}" data-owned="${esc(r.name)}" data-text="${esc(`${r.name} ${r.description || ""}`.toLowerCase())}">
        <button class="chev" data-action="owned-expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${details}" aria-label="${details}">${githubPanelIcon("chevron")}</button>
        <span class="ic${r.archived ? "" : " acc"}">${githubPanelIcon("code")}</span>
        <button class="who fold" data-action="owned-expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${esc(r.description || this._t("details"))}">${this._repoWho(r.name)}</button>
        ${flags}<span class="info">${this._countsHtml((key) => this._ownedValue(r, key))}</span>${link}${follow}</div>
      ${open ? `<div class="detail" data-repo="${esc(r.name)}">${this._ownedDetailHtml(r)}</div>` : ""}`;
  }

  /** The search applied to the rows in place (hidden or shown), without redrawing the tab: typing stays fluid with a
   * hundred repositories, and the field keeps its focus. A redraw (sort, refresh) applies it through `_ownedRows`. */
  _filterOwned(host) {
    const q = this._ownedQuery.trim().toLowerCase();
    let shown = 0;
    for (const row of host.querySelectorAll?.(".row[data-owned]") || []) {
      const show = !q || row.dataset.text.includes(q);
      row.hidden = !show;
      const next = row.nextElementSibling;
      if (next?.classList?.contains("detail")) next.hidden = !show;
      if (show) shown += 1;
    }
    const count = host.querySelector?.(".owned-count");
    if (count) count.textContent = String(shown);
    const empty = host.querySelector?.(".owned-empty");
    if (empty) empty.hidden = shown > 0;
  }

  /** Follow, or stop following after a confirmation, one of my repositories (one reload of the GitHub integration). */
  async _ownedFollowAction(action, repo) {
    if (action === "owned-follow") return this._follow([repo], []);
    if (action === "owned-unfollow") this._ownedConfirm = repo;
    if (action === "owned-cancel") this._ownedConfirm = null;
    if (action === "owned-unfollow-confirmed") {
      this._ownedConfirm = null;
      return this._follow([], [repo]);
    }
    this._renderOwned();
  }

  _renderOwned() {
    const host = this.shadowRoot?.getElementById?.("owned");
    if (!host) return;
    // A redraw that does not come from typing (an unfolded repository's items, a background fetch) keeps the
    // search field's focus and caret: githubPanelKeepView leaves search fields alone
    const search = host.querySelector?.("input[data-owned-search]");
    const typing = search && host.getRootNode?.()?.activeElement === search ? [search.selectionStart, search.selectionEnd] : null;
    githubPanelKeepView(host, () => this._drawOwned(host));
    if (!typing) return;
    const again = host.querySelector?.("input[data-owned-search]");
    again?.focus?.({ preventScroll: true });
    again?.setSelectionRange?.(...typing);
  }

  _drawOwned(host) {
    const esc = githubPanelEsc;
    const top = (pill, sub, body) => `<div class="card top">${this._banner("account", this._t("owned"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!this._owned || (this._ownedBusy && !this._owned.repositories)) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const all = this._ownedShown();
    // Every row is drawn, the search hides the others in place (see _filterOwned)
    const rows = this._ownedRows(false);
    const sum = (key) => {
      const values = all.map((r) => this._ownedValue(r, key)).filter((v) => typeof v === "number");
      return values.length ? values.reduce((a, b) => a + b, 0) : null;
    };
    const errors = [...new Set([this._owned.error, this._owned.oauth_error, this._owned.pat_error && `PAT: ${this._owned.pat_error}`].filter(Boolean))];
    const notes = errors.map((error) => `<div class="note bad" role="status">${esc(this._t("items_error", { error }))}</div>`).join("");
    const incomplete = all.length && ["issues_count","pulls_count","merged_pulls_count"].some(key => all.some(row => typeof row.stats?.[key] !== "number"));
    const pl = this._lang() === "pl";
    const global = this._owned.global_counts || {};
    const accountMetrics = [["issues_count",pl?"Otwarte Issues":"Open issues"],["closed_issues_count",pl?"Zamknięte Issues":"Closed issues"],["pulls_count",pl?"Otwarte PR":"Open PRs"],["merged_pulls_count",pl?"Scalone PR":"Merged PRs"],["discussions_count",pl?"Dyskusje":"Discussions"],["downloads_total",pl?"Pobrania":"Downloads"]];
    const accountTotals = Object.keys(global).length ? `<div class="pb-filters">${accountMetrics.map(([key,title])=>{const metric=global[key]||{};return `<div class="pb-filter"><span>${esc(title)}</span><strong>${metric.value==null?"—":esc(this._nf(false).format(metric.value))}${metric.complete===false?"*":""}</strong><small>${esc(String(metric.known??0))}/${esc(String(metric.repositories??0))} ${pl?"repozytoriów":"repositories"}</small></div>`;}).join("")}</div><small>${pl?"Konto bez archiwów; * oznacza niepełne dane.":"Account excluding archived repositories; * means incomplete data."}</small>` : "";
    const coverage = incomplete || this._owned.pat_error || this._owned.oauth_error ? `<div class="note" role="status">${esc(this._lang()==="pl"?"Liczniki obejmują tylko dostępne dane; brak danych nie jest zerem.":"Totals cover available data only; unknown is not zero.")}</div>` : "";
    const sub = [this._owned.login ? `github.com/${this._owned.login}` : "", this._fetchedLine(this._owned)].filter(Boolean).join(" · ");
    const sorts = GITHUB_PANEL_OWNED_SORTS.map(
      (v) => `<button data-owned-sort="${v}" aria-pressed="${v === this._ownedSort}">${esc(this._t(`sort_${v}`))}</button>`,
    ).join("");
    host.innerHTML = `
      ${top({ tone: this._owned.error ? "bad" : "", text: this._t("b_repos", { n: all.length }) }, sub,
        `<div class="kpis">${this._kpiTilesHtml(sum, true)}</div>${accountTotals}
        <div class="chips"><label class="search">${githubPanelIcon("search")}<input type="search" data-owned-search placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}" value="${esc(this._ownedQuery)}"></label>
          <span class="grow"></span><button class="act quiet" data-action="owned-refresh"${this._ownedBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes}${coverage}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("owned"))} · <span class="owned-count">${rows.length}</span></h2>
          <div class="seg" role="group" aria-label="${esc(this._t("sort_label"))}">${sorts}</div></div>
        <div class="rows">${rows.map((r) => this._ownedRowHtml(r)).join("")}<div class="note owned-empty"${rows.length ? " hidden" : ""}>${esc(this._t("empty"))}</div></div>
      </div>`;
    this._filterOwned(host);
    // To handle, between the head and the list, as in Repositories
    host.querySelector(".card.top")?.insertAdjacentHTML("afterend", `<div id="owned-handle">${this._ownedHandleHtml()}</div>`);
    this._bindOwnedHandle(host);
    host.querySelector("[data-action=owned-refresh]")?.addEventListener("click", () => {
      // The open items of the other repositories are asked again when they are unfolded next
      this._repoItems.clear();
      this._loadOwned(true);
      this._loadOwnedTodo(true);
      if (this._ownedOpen && !this._owned?.repositories?.find((row) => row.name === this._ownedOpen)?.pat_only) this._loadRepoItems(this._ownedOpen, true);
    });
    const search = host.querySelector("input[data-owned-search]");
    search?.addEventListener("input", () => {
      this._ownedQuery = search.value;
      this._filterOwned(host);
    });
    for (const button of host.querySelectorAll("[data-owned-sort]"))
      button.addEventListener("click", () => {
        this._ownedSort = GITHUB_PANEL_OWNED_SORTS.includes(button.dataset.ownedSort) ? button.dataset.ownedSort : "name";
        try {
          localStorage.setItem("github_card.owned_sort", this._ownedSort);
        } catch (_err) {
          // no storage: the choice lasts until the page is left
        }
        this._renderOwned();
      });
    for (const button of host.querySelectorAll("[data-action^=owned-]:not([data-action=owned-expand]):not([data-action=owned-refresh])"))
      button.addEventListener("click", () => this._ownedFollowAction(button.dataset.action, button.dataset.repo));
    for (const button of host.querySelectorAll("[data-action=owned-expand]"))
      button.addEventListener("click", () => {
        // One repository unfolded at a time; its name again folds it
        this._ownedOpen = this._ownedOpen === button.dataset.repo ? null : button.dataset.repo;
        if (this._ownedOpen) this._loadRepoItems(this._ownedOpen);
        this._renderOwned();
      });
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelOwned);
