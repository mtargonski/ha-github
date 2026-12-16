import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// My pull requests tab: the open pull requests you authored, in any repository.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelMine {
  // ── My pull requests tab ──

  // Load my open pull requests (any repository). The server caches them for a few minutes; the first open of the
  // tab fetches them, the Refresh button (refresh=true) asks GitHub again.
  async _loadMine(refresh = false) {
    if (!this._hass) return;
    this._mineBusy = true;
    this._renderMine();
    try {
      this._mine = await this._hass.callWS({ type: "github_card/mine", refresh });
    } catch (err) {
      this._mine = { pulls: [], error: this._errorText(err) };
    }
    this._mineBusy = false;
    this._renderMine();
  }


  _renderMine() {
    const host = this.shadowRoot.getElementById?.("mine");
    if (!host) return;
    const esc = githubPanelEsc;
    const top = (pill, sub, body) => `<div class="card top">${this._banner("pr", this._t("mine"), pill, sub)}<div class="cbody">${body}</div></div>`;
    // Not opened yet, or the fetch is in flight: show loading.
    if (!this._mine || this._mine.pending || (this._mineBusy && !this._mine.pulls)) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const pulls = this._mine.pulls || [];
    const notes = [];
    for (const warning of [this._mine.pat_error, this._mine.oauth_error, this._mine.pat_truncated ? "Some private pull requests may be missing." : null].filter(Boolean)) notes.push(`<div class="note" role="status">${esc(warning)}</div>`);
    if (this._mine.error) notes.push(`<div class="note bad" role="status">${esc(this._t("items_error", { error: this._mine.error }))}</div>`);
    host.innerHTML = `
      ${top({ tone: this._mine.error ? "bad" : pulls.length ? "" : "muted", text: this._t("open_n", { n: pulls.length }) }, this._fetchedLine(this._mine),
        `<div class="chips"><span class="grow"></span><button class="act quiet" data-action="refresh"${this._mineBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes.join("")}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("open_n", { n: pulls.length }))}</h2></div>
        <div class="rows">${pulls.length ? pulls.map((i) => this._itemHtml(i, "pulls", true)).join("") : `<div class="note">${esc(this._t("no_mine"))}</div>`}</div>
      </div>`;
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => this._loadMine(true));
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelMine);
