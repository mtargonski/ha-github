import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// My issues tab: every open issue of all my repositories (followed or not), most recently updated first — the
// issues of To handle of My repositories (the same GitHub search, cached by the integration), on their own tab.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelMyIssues {
  // ── My issues tab ──

  /** The open issues of my repositories, newest first. */
  _myIssues() {
    const issues = [...(this._ownedTodo?.issues || [])];
    return issues.sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || "")));
  }

  _renderMyIssues() {
    const host = this.shadowRoot?.getElementById?.("myissues");
    if (!host) return;
    const esc = githubPanelEsc;
    const t = this._ownedTodo;
    const top = (pill, sub, body) => `<div class="card top">${this._banner("issue", this._t("myissues"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!t || t.busy) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const all = this._myIssues();
    const repos = [...new Set(all.map((issue) => issue.repo))].sort((a, b) => a.localeCompare(b));
    if (this._myIssuesRepo && !repos.includes(this._myIssuesRepo)) this._myIssuesRepo = "";
    const issues = this._myIssuesRepo ? all.filter((issue) => issue.repo === this._myIssuesRepo) : all;
    const errors = [...new Set([t.error, t.oauth_error, t.pat_error && `PAT: ${t.pat_error}`].filter(Boolean))];
    const notes = errors.map((error) => `<div class="note bad" role="status">${esc(this._t("items_error", { error }))}</div>`).join("")
      + (t.pat_truncated ? `<div class="note" role="status">${esc(this._t("o_more", { n: t.pat_truncated }))}</div>` : "");
    const filters = repos.length > 1 ? `<label class="search"><select data-myissues-repo aria-label="${esc(this._t("select_repo"))}"><option value="">${esc(this._t("all_repos"))}</option>${repos.map((repo) => `<option value="${esc(repo)}"${repo === this._myIssuesRepo ? " selected" : ""}>${esc(repo)}</option>`).join("")}</select></label>` : "";
    const copy = issues.length
      ? `<button class="act quiet" data-action="copy-myissues">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>`
      : "";
    host.innerHTML = `
      ${top({ tone: t.error ? "bad" : issues.length ? "" : "muted", text: this._t("open_n", { n: issues.length }) }, this._fetchedLine(t),
        `<div class="chips">${filters}<span class="grow"></span><button class="act quiet" data-action="myissues-refresh">${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("open_n", { n: issues.length }))}</h2><span class="grow"></span>${copy}</div>
        <div class="rows">${issues.length ? issues.map((i) => this._itemHtml(i, "issues")).join("") : `<div class="note">${esc(this._t("no_myissues"))}</div>`}</div>
      </div>`;
    host.querySelector("[data-action=myissues-refresh]")?.addEventListener("click", () => this._loadOwnedTodo(true));
    host.querySelector("[data-myissues-repo]")?.addEventListener("change", (ev) => {
      this._myIssuesRepo = ev.target.value;
      this._renderMyIssues();
    });
    host.querySelector("[data-action=copy-myissues]")?.addEventListener("click", (ev) => this._copyLinks(issues, ev.currentTarget));
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelMyIssues);
