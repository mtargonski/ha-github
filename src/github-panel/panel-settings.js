import { GITHUB_PANEL_MAX_BRANCH_AGE, GITHUB_PANEL_MAX_REFRESH, GITHUB_PANEL_MIN_REFRESH } from "./core.js";
import { githubPanelEsc, githubPanelHideMode } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// Settings tab: the repositories suggested, notifications, refresh intervals, My repositories, gh, branches,
// new repositories and the top bar.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelSettings {
  // ── Settings tab ──

  _value(key) {
    return key in this._draft ? this._draft[key] : this._settings?.[key];
  }


  _changed() {
    return Object.keys(this._draft).some((k) => this._draft[k] !== this._settings?.[k]);
  }

  /** The Settings header card: its banner says whether the changes are saved. */
  _settingsTop() {
    const changed = this._changed();
    const patterns = this._value("filter") || "";
    // The tab's header opens the first settings card: alone in a card of its own, it was only an icon and a pill
    return `<div class="sethead">${this._banner("cog", this._t("settings"), { tone: changed ? "warn" : "good", text: this._t(changed ? "unsaved" : "up_to_date") }, patterns, "#7a8594")}</div>`;
  }

  /** Settings of My repositories: the background fetch interval (Off by default) and its notifications. */
  _ownedSettingsHtml(toggle) {
    const esc = githubPanelEsc;
    const minutes = Number(this._value("owned_refresh_minutes") ?? 0);
    const presets = [0, 15, 60, 360];
    const other = this._ownedOther || !presets.includes(minutes);
    const label = (m) => (m === 0 ? this._t("off") : m < 60 ? `${m} min` : `${m / 60} h`);
    const seg = presets.map((m) => `<button data-owned-refresh="${m}" aria-pressed="${!other && m === minutes}">${esc(label(m))}</button>`).join("");
    const field = other
      ? `<label class="field" title="${esc(this._t("s_owned_refresh"))}"><input type="number" inputmode="numeric" data-key="owned_refresh_minutes" aria-label="${esc(this._t("s_owned_refresh"))}" min="0" max="${GITHUB_PANEL_MAX_REFRESH}" step="1" value="${esc(String(minutes))}"></label>`
      : "";
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("owned"))}</h2></div>
        <div class="interval"><span class="ctl-l">${esc(this._t("s_owned_refresh"))}</span>
          <div class="seg" role="group" aria-label="${esc(this._t("s_owned_refresh"))}">${seg}<button data-owned-refresh="other" aria-pressed="${other}">${esc(this._t("other"))}</button></div>
          ${field}<small class="note">${esc(this._t("s_owned_refresh_hint"))}</small></div>
        <div class="rows">${toggle("owned_hide_archived", "s_owned_hide_archived", "s_owned_hide_archived_hint")}</div>
        <div class="rows${minutes ? "" : " off"}">${toggle("owned_notify_issues", "s_notify_issues", "s_owned_notify_hint", !minutes)}${toggle("owned_notify_pulls", "s_notify_pulls", "", !minutes)}${toggle("owned_notify_releases", "s_notify_releases", "", !minutes)}</div>
      </div>`;
  }

  async _workflowAction(action) {
    if (this._workflowBusy || this._changed() || this._hass?.user?.is_admin !== true) return;
    const hass = this._hass;
    this._workflowBusy = true;
    this._workflowActionResult = "";
    this._renderSettings();
    try {
      const response = await hass.callWS({type:"github_card/workflow_action", action});
      if (this._hass?.user?.id !== hass.user.id || this._hass?.user?.is_admin !== true) return;
      this._workflowDiagnostics = response.workflow_diagnostics;
      this._workflowStatus = response.workflow_status;
      this._workflowActionResult = response.result || "unknown";
    } catch {
      this._workflowActionResult = "request_failed";
    } finally {
      this._workflowBusy = false;
      if (this._tab === "settings") this._renderSettings();
    }
  }

  _workflowSettingsHtml() {
    const esc = githubPanelEsc;
    const pl = this._lang() === "pl";
    const text = (en, polish) => pl ? polish : en;
    const field = (key, title, placeholder = "", type = "text") => `<label class="ctl"><span>${esc(title)}</span><div class="field"><input type="${type}" data-key="${key}" ${type==="number"?'min="5" max="1440" step="1"':'maxlength="1000" spellcheck="false"'} value="${esc(String(this._value(key) ?? ""))}" placeholder="${esc(placeholder)}"></div></label>`;
    const toggle = (key, title) => `<label class="row toggle"><div class="who"><span class="n">${esc(title)}</span></div><input type="checkbox" class="sw" role="switch" data-key="${key}"${this._value(key)?" checked":""}></label>`;
    const targets = Object.keys(this._hass?.services?.notify || {}).filter(name => /^mobile_app_[a-z0-9_]+$/.test(name)).map(name=>"notify."+name).sort();
    const statuses = {disabled:text("Disabled","Wyłączone"),baseline:text("Initial baseline saved","Zapisano stan początkowy"),ok:text("Last scan successful","Ostatni odczyt poprawny"),recipient_unavailable:text("Recipient unavailable","Odbiorca niedostępny"),delivery_failed:text("Delivery failed","Błąd wysyłki"),rate_limit:text("API limit – backoff","Limit API – wstrzymano odczyt")};
    const status = this._workflowStatus || "disabled";
    const diag = this._workflowDiagnostics || {};
    const date = value => typeof value === "number" && Number.isFinite(value) ? new Date(value*1000).toLocaleString(pl?"pl-PL":"en-US") : "—";
    const descriptions = {...statuses,accepted:text("HA accepted the action","HA przyjął akcję"),busy:text("Scan in progress","Odczyt w toku"),cooldown:text("Please respect the 30-second cooldown","Limit ponowienia: 30 s"),backoff:text("API backoff active","Aktywna przerwa API"),no_recipient:text("No mobile recipient","Brak odbiorcy"),request_failed:text("Request failed","Błąd żądania"),storage_failed:text("Baseline storage failed","Błąd zapisu stanu")};
    const delivery = value => value ? date(value.at)+" · "+(descriptions[value.result]||value.result)+" · "+text("accepted","przyjęte")+": "+value.accepted+", "+text("failed","błędy")+": "+value.failed : "—";
    const metrics = [[text("Last scan","Ostatni odczyt"),date(diag.last_scan_at)],[text("Last successful scan","Ostatni poprawny odczyt"),date(diag.last_success_at)],[text("Next scan (estimate)","Następny odczyt (szacunek)"),date(diag.next_scan_estimate)],[text("API backoff until","Przerwa API do"),date(diag.backoff_until)],[text("Monitored issues","Monitorowane zgłoszenia"),diag.issue_count??"—"],[text("Changes in last successful scan","Zmiany w ostatnim poprawnym odczycie"),diag.issue_count==null?"—":Object.values(diag.changes||{}).reduce((a,b)=>a+Number(b||0),0)],[text("Last notification","Ostatnia wysyłka"),delivery(diag.delivery)],[text("Last test","Ostatni test"),delivery(diag.test_delivery)]];
    const blocked = this._workflowBusy || diag.busy || this._changed() || !this._settings?.issue_notify_enabled;
    const buttons = `<div class="seg"><button data-workflow-action="scan"${blocked?" disabled":""}>${esc(text("Scan now","Sprawdź teraz"))}</button><button data-workflow-action="test"${blocked||!this._settings?.issue_notify_targets?" disabled":""}>${esc(text("Send test notification","Wyślij powiadomienie testowe"))}</button></div>`;
    const diagnostics = `<div class="pb-filters">${metrics.map(([label,value])=>`<div class="pb-filter"><span>${esc(label)}</span><strong>${esc(String(value))}</strong></div>`).join("")}</div>${buttons}<small class="note">${esc(text("Save settings before running a test. Acceptance by HA does not prove phone delivery.","Zapisz ustawienia przed testem. Przyjęcie akcji przez HA nie potwierdza odbioru na telefonie."))}</small>${this._workflowActionResult?`<p role="status">${esc(descriptions[this._workflowActionResult]||this._workflowActionResult)}</p>`:""}`;
    const saveError = this._workflowSaveError ? `<p class="note warn" role="alert">${esc(text("Settings not saved. Check exact repository names, recipients, prefix and scan interval.","Nie zapisano ustawień. Sprawdź nazwy repozytoriów, odbiorców, prefiks i odstęp odczytu."))}</p>` : "";
    return `<div class="card list" data-issue-workflow>
      <div class="lhead"><h2 class="lname">${esc(text("Issue workflow notifications","Powiadomienia o zadaniach"))}</h2></div>
      <div class="rows">${toggle("issue_notify_enabled",text("Enable workflow monitoring","Włącz monitorowanie zadań"))}</div>
      ${field("issue_notify_repositories",text("Repositories (up to 5, comma-separated)","Repozytoria (do 5, oddzielone przecinkami)"),"owner/repository")}
      ${field("issue_notify_prefix",text("Status label prefix","Prefiks etykiety statusu"),"status")}
      ${field("issue_notify_statuses",text("Notify on entering these statuses (empty = all)","Powiadamiaj o przejściu do statusów (puste = wszystkie)"),"testing,done")}
      ${field("issue_notify_minutes",text("Scan interval (minutes)","Odstęp sprawdzania (minuty)"),"5","number")}
      ${field("issue_notify_targets",text("Mobile notify actions (up to 5, comma-separated)","Odbiorcy mobilni (do 5, oddzieleni przecinkami)"),"notify.mobile_app_phone")}
      ${targets.length?`<small class="note">${esc(text("Available recipients: ","Dostępni odbiorcy: ")+targets.join(", "))}</small>`:""}
      <div class="rows">${toggle("issue_notify_new",text("New issues","Nowe zgłoszenia"))}${toggle("issue_notify_closed",text("Completed issues (done or closed)","Zakończone zadania (done lub zamknięte)"))}${toggle("issue_notify_events",text("Emit aggregate HA events","Emituj zbiorcze zdarzenia HA"))}</div>
      <p class="note">${esc(text("Explicit recipients only. Push messages and events contain counts, not private titles or links. First scan is silent. Changes between scans can be missed. Monitoring needs at least one repository and a recipient or events.","Tylko jawnie wskazani odbiorcy. Push i zdarzenia zawierają liczniki, bez prywatnych tytułów i linków. Pierwszy odczyt jest cichy. Zmiany między odczytami mogą zostać pominięte. Wymagane repozytorium i odbiorca lub zdarzenia."))}</p>
      <p class="note" role="status">${esc(text("Monitoring: ","Monitorowanie: ")+(statuses[status] || status))}</p>${saveError}${diagnostics}
      </div>`;
  }

  _renderSettings() {
    const host = this.shadowRoot.getElementById?.("settings");
    if (!host) return;
    const esc = githubPanelEsc;
    if (!this._settings) {
      host.innerHTML = `<div class="card top">${this._banner("cog", this._t("settings"), null, this._t("loading"), "#7a8594")}</div>`;
      return;
    }
    const toggle = (key, label, hint, off = false) => `<label class="row toggle"><div class="who"><span class="n">${esc(this._t(label))}</span>${hint ? `<small>${esc(this._t(hint))}</small>` : ""}</div>
        <input type="checkbox" class="sw" role="switch" data-key="${key}"${this._value(key) ? " checked" : ""}${off ? " disabled" : ""}></label>`;
    const minutes = Number(this._value("refresh_minutes") ?? 15);
    const presets = [5, 15, 30, 60];
    const other = this._refreshOther || !presets.includes(minutes);
    const preset = presets
      .map((m) => `<button data-refresh="${m}" aria-pressed="${!other && m === minutes}">${esc(m < 60 ? `${m} min` : `${m / 60} h`)}</button>`)
      .join("");
    const changed = this._changed();
    host.innerHTML = `
      <div class="card list">
        ${this._settingsTop()}
        <div class="lhead"><h2 class="lname">${esc(this._t("s_filter"))}</h2></div>
        <label class="ctl"><span>${esc(this._t("s_patterns"))}</span>
          <div class="field"><input type="text" data-key="filter" value="${esc(this._value("filter"))}" placeholder="juju35/ha-*" spellcheck="false"></div>
          <small>${esc(this._t("s_filter_hint"))}</small></label>
        <div class="rows">${toggle("suggest_starred", "s_starred", "s_starred_hint")}${toggle("ignore_archived", "s_archived", "s_archived_hint")}</div>
      </div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_notify"))}</h2></div>
        <div class="rows">${toggle("notify_issues", "s_notify_issues", "s_notify_hint")}${toggle("notify_pulls", "s_notify_pulls", "")}${toggle("notify_releases", "s_notify_releases", "")}</div>
      </div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_refresh"))}</h2></div>
        <div class="interval">
          <div class="seg" role="group" aria-label="${esc(this._t("s_refresh"))}">${preset}<button data-refresh="other" aria-pressed="${other}">${esc(this._t("other"))}</button></div>
          ${other ? `<label class="field" title="${esc(this._t("s_refresh"))}"><input type="number" inputmode="numeric" data-key="refresh_minutes" aria-label="${esc(this._t("s_refresh"))}" min="${GITHUB_PANEL_MIN_REFRESH}" max="${GITHUB_PANEL_MAX_REFRESH}" step="1" value="${esc(String(this._value("refresh_minutes")))}"></label>` : ""}
          <small class="note">${esc(this._t("s_refresh_hint"))}</small>
        </div>
      </div>
      ${this._workflowSettingsHtml()}
      ${this._ownedSettingsHtml(toggle)}
      ${this._ghSettingsHtml()}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_branches"))}</h2></div>
        <label class="ctl"><span>${esc(this._t("s_branch_age"))}</span>
          <div class="field"><input type="number" inputmode="numeric" data-key="branch_age_days" min="0" max="${GITHUB_PANEL_MAX_BRANCH_AGE}" step="1" value="${esc(String(this._value("branch_age_days") ?? 1))}"></div>
          <small>${esc(this._t("s_branch_age_hint"))}</small></label>
      </div>
      ${this._newRepoSettingsHtml()}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_panel"))}</h2></div>
        <div class="rows"><div class="row toggle"><div class="who"><span class="n">${esc(this._t("s_hide_toolbar"))}</span><small>${esc(this._t("s_hide_toolbar_hint"))}</small></div>
          <div class="seg" role="group" aria-label="${esc(this._t("s_hide_toolbar"))}">${["off", "all", "non_admin"]
            .map((m) => `<button data-hide="${m}" aria-pressed="${githubPanelHideMode(this._value("hide_toolbar")) === m}">${esc(this._t(`hide_${m}`))}</button>`)
            .join("")}</div></div></div>
      </div>
      <div class="card savebar"><button class="act" data-action="save"${changed ? "" : " disabled"}>${esc(this._t("save"))}</button>
        ${changed ? `<button class="act quiet" data-action="revert">${esc(this._t("cancel"))}</button>` : ""}
        <span class="note ${this._saved ? "good" : changed ? "warn" : ""}" role="status">${esc(this._saved ? this._t("saved") : changed ? this._t("unsaved") : "")}</span></div>`;
    for (const input of host.querySelectorAll("input[data-key]")) {
      input.addEventListener(input.type === "checkbox" ? "change" : "input", () => {
        this._draft[input.dataset.key] =
          input.type === "checkbox" ? input.checked : input.type === "number" ? Number(input.value) : input.value;
        this._saved = false;
        // Typing only refreshes the header, the button and the message, so the field keeps its focus
        const now = this._changed();
        const save = host.querySelector("[data-action=save]");
        if (save) save.disabled = !now;
        for (const button of host.querySelectorAll("[data-workflow-action]")) button.disabled = now || this._workflowBusy || this._workflowDiagnostics?.busy || !this._settings?.issue_notify_enabled || (button.dataset.workflowAction==="test" && !this._settings?.issue_notify_targets);
        const note = host.querySelector(".savebar .note");
        if (note) {
          note.className = `note ${now ? "warn" : ""}`;
          note.textContent = now ? this._t("unsaved") : "";
        }
        const top = host.querySelector(".sethead");
        if (top && (top.dataset.changed !== String(now) || input.dataset.key === "filter")) {
          top.outerHTML = this._settingsTop();
          host.querySelector(".sethead").dataset.changed = String(now);
        }
      });
    }
    for (const button of host.querySelectorAll("[data-refresh]"))
      button.addEventListener("click", () => {
        if (button.dataset.refresh === "other") this._refreshOther = true;
        else {
          this._refreshOther = false;
          this._draft.refresh_minutes = Number(button.dataset.refresh);
          this._saved = false;
        }
        this._renderSettings();
      });
    for (const button of host.querySelectorAll("[data-owned-refresh]"))
      button.addEventListener("click", () => {
        if (button.dataset.ownedRefresh === "other") this._ownedOther = true;
        else {
          this._ownedOther = false;
          this._draft.owned_refresh_minutes = Number(button.dataset.ownedRefresh);
          this._saved = false;
        }
        this._renderSettings();
      });
    for (const button of host.querySelectorAll("[data-repo-visibility]"))
      button.addEventListener("click", () => {
        this._draft.repo_visibility = button.dataset.repoVisibility;
        if (this._draft.repo_visibility === this._settings?.repo_visibility) delete this._draft.repo_visibility;
        this._saved = false;
        this._renderSettings();
      });
    for (const button of host.querySelectorAll("[data-hide]"))
      button.addEventListener("click", () => {
        this._draft.hide_toolbar = button.dataset.hide;
        if (this._draft.hide_toolbar === this._settings?.hide_toolbar) delete this._draft.hide_toolbar;
        this._saved = false;
        this._renderSettings();
      });
    host.querySelector("[data-action=gh-check]")?.addEventListener("click", async () => {
      this._ghChecking = true;
      this._renderSettings();
      await this._loadGh(true);
      this._ghChecking = false;
      this._renderSettings();
    });
    for (const button of host.querySelectorAll("[data-workflow-action]")) button.addEventListener("click", () => this._workflowAction(button.dataset.workflowAction));
    host.querySelector("[data-action=save]")?.addEventListener("click", () => this._save());
    host.querySelector("[data-action=revert]")?.addEventListener("click", () => {
      this._draft = {};
      this._refreshOther = false;
      this._ownedOther = false;
      this._renderSettings();
    });
  }

  async _save() {
    const draft = { ...this._draft };
    this._workflowSaveError = false;
    if ("refresh_minutes" in draft) {
      const n = Math.round(Number(draft.refresh_minutes));
      draft.refresh_minutes = Number.isFinite(n)
        ? Math.min(GITHUB_PANEL_MAX_REFRESH, Math.max(GITHUB_PANEL_MIN_REFRESH, n))
        : this._settings.refresh_minutes;
    }
    if ("owned_refresh_minutes" in draft) {
      const n = Math.round(Number(draft.owned_refresh_minutes));
      draft.owned_refresh_minutes = Number.isFinite(n) ? Math.min(GITHUB_PANEL_MAX_REFRESH, Math.max(0, n)) : this._settings.owned_refresh_minutes;
    }
    if ("issue_notify_minutes" in draft) {
      const n = Math.round(Number(draft.issue_notify_minutes));
      draft.issue_notify_minutes = Number.isFinite(n) ? Math.min(1440, Math.max(5,n)) : 5;
    }
    if ("branch_age_days" in draft) {
      const n = Math.round(Number(draft.branch_age_days));
      draft.branch_age_days = Number.isFinite(n) ? Math.min(GITHUB_PANEL_MAX_BRANCH_AGE, Math.max(0, n)) : this._settings.branch_age_days;
    }
    try {
      const res = await this._hass.callWS({ type: "github_card/update_settings", ...draft });
      if (res.ok) {
        this._settings = res.settings;
        this._workflowStatus = res.workflow_status;
        this._workflowDiagnostics = res.workflow_diagnostics;
        this._draft = {};
        this._saved = true;
        this._syncBare();
      } else if (Object.keys(draft).some(k=>k.startsWith("issue_notify_"))) this._workflowSaveError = true;
    } catch (err) {
      if (Object.keys(draft).some(k=>k.startsWith("issue_notify_"))) this._workflowSaveError = true;
      console.error("GitHub panel: could not save the settings", err);
    }
    this._renderSettings();
    this._renderCreate();
    this._renderBranches();
    this._renderOwned();
    // The settings choose the repositories offered
    await this._load();
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelSettings);
