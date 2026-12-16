import { githubPanelEsc, githubPanelIcon, githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";
import { DEFAULT_STATUS_ORDER, normalizeLaneOrder, orderedLanes, sortIssues, normalizeBoardPreferences, friendlyLane, safeLabelColor, moveLane, uniqueLaneColor } from "../shared/issue-view.js";
import { ISSUE_BOARD_COLUMNS, normalizeIssueColumns, issueColumnText, visibleIssueColumns, issueColumnTitle } from "../shared/issue-table.js";


const BOARD_COPY = {
 en: {board:"Board",table:"Table",list:"List",search:"Search issues",status:"Group",prefix:"Label prefix",priority:"Priority",saveError:"Could not save prefix.",repo:"Repository",label:"Label",all:"All",issue:"Issue",unassigned:"No matching label",conflict:"Conflicting labels",empty:"No matching issues",unavailable:"Could not load issues.",denied:"Administrator access required.",limited:"Some results may be missing (API limits or access).",refresh:"Refresh",clear:"Clear filters",title:"Issues Board",area:"Area",state:"Issue state",updated:"Updated",open:"Open",closed:"Closed",columns:"Table columns",columnHelp:"Use comma-separated keys or field:prefix",scope:"Repository scope"},
 pl: {board:"Tablica",table:"Tabela",list:"Lista",search:"Szukaj zgłoszeń",status:"Grupa",prefix:"Prefiks etykiety",priority:"Priorytet",saveError:"Nie udało się zapisać prefiksu.",repo:"Repozytorium",label:"Etykieta",all:"Wszystkie",issue:"Zgłoszenie",unassigned:"Bez pasującej etykiety",conflict:"Sprzeczne etykiety",empty:"Brak pasujących zgłoszeń",unavailable:"Nie udało się pobrać zgłoszeń.",denied:"Wymagany dostęp administratora.",limited:"Część wyników może być niedostępna (limity API lub uprawnienia).",refresh:"Odśwież",clear:"Wyczyść filtry",title:"Issues Board",area:"Obszar",state:"Stan zgłoszenia",updated:"Aktualizacja",open:"Otwarte",closed:"Zamknięte",columns:"Kolumny tabeli",columnHelp:"Klucze oddzielone przecinkami lub field:prefiks",scope:"Zakres repozytoriów"}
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
const defaultStatusOrder = DEFAULT_STATUS_ORDER;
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
    && (!filters.area || boardLabels(row).includes(filters.area))
    && (!search || [row.title, row.repo, "#" + row.number, ...boardLabels(row)].join(" ").toLowerCase().includes(search)));
}

class GitHubPanelIssuesBoard {

  _savedBoardSnapshot(name) {
    const filters = this._issueBoardFilters || {};
    return {
      name: String(name || "").trim(),
      repository: this._issueBoardRepo || "",
      prefix: normalizePrefix(this._boardPrefix ?? this._settings?.issue_board_prefix),
      columns: normalizeIssueColumns(this._boardColumns ?? this._settings?.issue_board_columns, ISSUE_BOARD_COLUMNS).join(","),
      filters: Object.fromEntries(["status","priority","area","label"].map(key=>[key,String(filters[key] || "")])),
      preferences: this._boardPreferences(),
    };
  }

  _boardViewsCurrent(hass, epoch) {
    return this._tab==="issuesboard" && this._hass?.user?.is_admin===true &&
      this._hass?.user?.id===hass?.user?.id && this._hass?.connection===hass?.connection &&
      this._boardViewsEpoch===epoch;
  }

  _acceptBoardViews(response) {
    if (!Array.isArray(response?.views) || !Number.isSafeInteger(response.revision) || response.revision<0) return false;
    this._boardViews=response.views.filter(item=>/^[0-9a-f]{32}$/.test(item?.id||"") &&
      typeof item?.view?.name==="string" && item.view.preferences && item.view.filters).slice(0,12);
    this._boardViewsRevision=response.revision;
    return true;
  }

  async _loadBoardViews() {
    if (this._hass?.user?.is_admin!==true || this._tab!=="issuesboard" || this._boardViewsBusy) return;
    const hass=this._hass, epoch=this._boardViewsEpoch;
    this._boardViewsBusy=true;
    this._boardViewsMessage="";
    try {
      const result=await hass.callWS({type:"github_card/board_views",action:"list"});
      if(!this._boardViewsCurrent(hass,epoch)) return;
      if(!result?.ok || !this._acceptBoardViews(result)) this._boardViewsMessage=result?.error||"request_failed";
    } catch {
      if(this._boardViewsCurrent(hass,epoch)) this._boardViewsMessage="request_failed";
    } finally {
      if(this._boardViewsCurrent(hass,epoch)){
        this._boardViewsBusy=false;
        this._renderIssueBoard();
      }
    }
  }

  async _selectBoardView(id) {
    if(this._hass?.user?.is_admin!==true || this._tab!=="issuesboard" || this._boardViewsBusy)return;
    const item=(this._boardViews||[]).find(row=>row.id===id);
    if(id&&!item)return;
    this._boardSelectedView=item?.id||"";
    this._boardViewName=item?.view?.name||"";
    this._boardDeleteConfirm=false;
    this._boardViewsMessage="";
    this._boardPrefixError=false;
    this._boardPrefsResult="";
    this._boardPrefix=item?normalizePrefix(item.view.prefix):undefined;
    this._boardColumns=item?normalizeIssueColumns(item.view.columns,ISSUE_BOARD_COLUMNS).join(","):undefined;
    this._boardPrefs=item?normalizeBoardPreferences(item.view.preferences):undefined;
    this._issueBoardMode=undefined;
    this._issueBoardState=undefined;
    this._issueBoardRepo=item?.view?.repository||"";
    this._issueBoardFilters=item?Object.fromEntries(["status","priority","area","label"].map(key=>[key,String(item.view.filters[key]||"")])):{};
    await this._loadIssueBoard();
  }

  async _writeBoardView(action) {
    if(this._hass?.user?.is_admin!==true || this._tab!=="issuesboard" || this._boardViewsBusy ||
       !Number.isSafeInteger(this._boardViewsRevision))return;
    if(!["create","update","rename","delete"].includes(action))return;
    const item=(this._boardViews||[]).find(row=>row.id===this._boardSelectedView);
    if(action!=="create"&&!item)return;
    if((action==="create"||action==="update")&&(!this._issueBoard||this._issueBoard.error))return;
    if(action==="delete"&&!this._boardDeleteConfirm){
      this._boardDeleteConfirm=true;
      this._renderIssueBoard();
      return;
    }
    const name=String(this._boardViewName||"").trim();
    if(action!=="delete"&&(!name||name.length>60)){
      this._boardViewsMessage="invalid_view";
      this._renderIssueBoard();
      return;
    }
    const hass=this._hass,epoch=this._boardViewsEpoch;
    const request={type:"github_card/board_views",action,revision:this._boardViewsRevision};
    if(action!=="create")request.view_id=item.id;
    if(action==="create"||action==="update")request.view=this._savedBoardSnapshot(name);
    if(action==="rename")request.name=name;
    this._boardViewsBusy=true;
    this._boardDeleteConfirm=false;
    this._boardViewsMessage="";
    this._renderIssueBoard();
    let deleted=false;
    try {
      const result=await hass.callWS(request);
      if(!this._boardViewsCurrent(hass,epoch))return;
      this._acceptBoardViews(result);
      if(!result?.ok){
        this._boardViewsMessage=result?.error||"request_failed";
        // A different tab may have deleted the selected profile.
        if(!(this._boardViews||[]).some(row=>row.id===this._boardSelectedView)) this._boardSelectedView="";
        return;
      }
      this._boardSelectedView=result.selected||"";
      this._boardViewName=(this._boardViews||[]).find(row=>row.id===result.selected)?.view?.name||"";
      this._boardViewsMessage="saved";
      deleted=action==="delete";
    } catch {
      if(this._boardViewsCurrent(hass,epoch))this._boardViewsMessage="request_failed";
    } finally {
      if(this._boardViewsCurrent(hass,epoch)){
        this._boardViewsBusy=false;
        if(deleted){await this._selectBoardView("");this._boardViewsMessage="deleted";}
        this._renderIssueBoard();
      }
    }
  }

  _savedBoardViewsHtml(tr) {
    const esc=githubPanelEsc;
    const views=this._boardViews||[];
    const item=views.find(row=>row.id===this._boardSelectedView);
    const busy=this._boardViewsBusy;
    const unavailable=!Array.isArray(this._boardViews);
    const blocked=busy||unavailable;
    const noData=!this._issueBoard||!!this._issueBoard.error;
    const current=item?this._savedBoardSnapshot(item.view.name):null;
    const dirty=item&&JSON.stringify(current)!==JSON.stringify({
      name:item.view.name,repository:item.view.repository,prefix:item.view.prefix,columns:item.view.columns,
      filters:Object.fromEntries(["status","priority","area","label"].map(key=>[key,String(item.view.filters[key]||"")])),
      preferences:normalizeBoardPreferences(item.view.preferences)});
    const messages={saved:tr("View saved","Zapisano widok"),deleted:tr("View deleted","Usunięto widok"),
      conflict:tr("Views changed in another tab. Review and retry.","Widoki zmieniono w innej karcie. Sprawdź i ponów zapis."),
      duplicate_name:tr("This name already exists","Taka nazwa już istnieje"),limit:tr("View limit reached (12)","Osiągnięto limit 12 widoków"),
      invalid_view:tr("Invalid view or name","Nieprawidłowy widok lub nazwa"),not_found:tr("View no longer exists","Widok już nie istnieje"),
      storage_failed:tr("Could not save views","Nie udało się zapisać widoków"),request_failed:tr("Could not load views","Nie udało się pobrać widoków")};
    const button=(action,label,disabled=false)=>`<button class="act quiet" data-pb-view-action="${action}"${disabled?" disabled":""}>${esc(label)}</button>`;
    return `<div class="pb-saved"><label class="pb-filter"><span>${esc(tr("Saved views","Zapisane widoki"))}</span>
      <select data-pb-view-select${blocked?" disabled":""}><option value="">${esc(tr("Default / custom","Domyślny / własny"))}</option>${views.map(row=>`<option value="${esc(row.id)}"${row.id===this._boardSelectedView?" selected":""}>${esc(row.view.name)}</option>`).join("")}</select></label>
      ${dirty?`<small class="note">${esc(tr("Unsaved changes","Niezapisane zmiany"))}</small>`:""}
      ${unavailable?button("list",tr("Load views","Wczytaj widoki"),busy):`<details class="pb-view-editor"${this._boardViewEditorOpen?" open":""}><summary>${esc(tr("Manage views","Zarządzaj widokami"))}</summary>
        <label class="pb-filter"><span>${esc(tr("View name","Nazwa widoku"))}</span><input data-pb-view-name maxlength="60" value="${esc(this._boardViewName||"")}" placeholder="${esc(tr("e.g. HomeLab","np. HomeLab"))}"${busy?" disabled":""}></label>
        <div class="pb-pref-actions">${button("create",tr("Save new","Zapisz nowy"),blocked||noData||views.length>=12)}${button("update",tr("Update selected","Aktualizuj wybrany"),blocked||noData||!item)}${button("rename",tr("Rename","Zmień nazwę"),blocked||!item)}${button("delete",this._boardDeleteConfirm?tr("Confirm deletion","Potwierdź usunięcie"):tr("Delete","Usuń"),blocked||!item)}${this._boardDeleteConfirm?button("cancel",tr("Cancel","Anuluj")):""}</div>
        <small>${esc(tr("Saved privately for your HA administrator account. Includes scope, label filters and layout, not search text. Switching views discards unsaved changes.","Zapis tylko dla Twojego konta administratora HA. Obejmuje repozytorium, filtry etykiet i układ, bez tekstu wyszukiwania. Zmiana widoku odrzuca niezapisane zmiany."))}</small></details>`}
      ${this._boardViewsMessage?`<p class="note" role="status">${esc(messages[this._boardViewsMessage]||tr("Could not load or save views","Nie udało się wczytać lub zapisać widoków"))}</p>`:""}</div>`;
  }

  _boardPreferences() {
    return normalizeBoardPreferences({...this._settings,...this._boardPrefs,
      issue_board_mode:this._issueBoardMode ?? this._boardPrefs?.issue_board_mode ?? this._settings?.issue_board_mode,
      issue_board_state:this._issueBoardState ?? this._boardPrefs?.issue_board_state ?? this._settings?.issue_board_state});
  }

  async _saveBoardPreferences() {
    if (this._hass?.user?.is_admin !== true || this._tab !== "issuesboard" || this._boardPrefsBusy) return;
    const hass = this._hass, identity = hass.user.id;
    const prefs = this._boardPreferences();
    this._boardPrefs = {...prefs};
    this._boardPrefsBusy = true;
    this._boardPrefsResult = "";
    this._renderIssueBoard();
    try {
      const result = await hass.callWS({type:"github_card/update_settings", ...prefs});
      if (this._hass?.user?.id !== identity || this._hass?.user?.is_admin !== true || this._hass?.connection !== hass.connection) return;
      if (!result?.ok) throw new Error("not_saved");
      this._settings = {...this._settings,...result.settings};
      this._boardPrefsResult = "saved";
    } catch {
      if (this._hass?.user?.id === identity && this._hass?.user?.is_admin === true) this._boardPrefsResult = "error";
    } finally {
      if (this._hass?.user?.id === identity && this._hass?.user?.is_admin === true) {
        this._boardPrefsBusy = false;
        if (this._tab === "issuesboard") this._renderIssueBoard();
      }
    }
  }

  _setBoardPreference(key,value) {
    this._boardPrefs ||= {};
    this._boardPrefs[key] = value;
    this._boardPrefsResult = "";
    this._renderIssueBoard();
  }

  _moveBoardLane(source,target) {
    const order=moveLane(this._boardLaneOrder || [],source,target);
    if(order.length) this._setBoardPreference("issue_board_order",order.join(","));
  }

  _scheduleBoardRefresh() {
    clearTimeout(this._boardRefreshTimer);
    const minutes=this._boardPreferences().issue_board_refresh;
    if (!minutes || !this.isConnected || this._tab!=="issuesboard" || this._hass?.user?.is_admin!==true) return;
    this._boardRefreshTimer=setTimeout(()=>{
      const active=this.shadowRoot?.activeElement;
      if(typeof document!=="undefined" && document.visibilityState==="visible" && !this._issueBoardBusy && !this._boardPrefsBusy && !this._boardViewsBusy && !this._boardDrag && !active?.matches?.("input,select,textarea,button")) this._loadIssueBoard(false,true);
      else this._scheduleBoardRefresh();
    },minutes*60000);
  }

  async _saveBoardPrefix(value) {
    if (this._hass?.user?.is_admin !== true || this._tab !== "issuesboard") return;
    const prefix = normalizePrefix(value);
    const hass = this._hass;
    const identity = hass.user.id;
    this._boardPrefix = prefix;
    this._boardPrefixError = false;
    this._issueBoardFilters = {};
    this._renderIssueBoard();
    if(this._boardSelectedView)return;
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

  async _saveBoardColumns(value) {
    if (this._hass?.user?.is_admin !== true || this._tab !== "issuesboard") return;
    const columns = normalizeIssueColumns(value, ISSUE_BOARD_COLUMNS).join(",");
    const hass = this._hass;
    this._boardColumns = columns;
    this._boardPrefixError = false;
    this._renderIssueBoard();
    if(this._boardSelectedView)return;
    try {
      const result = await hass.callWS({type:"github_card/update_settings", issue_board_columns:columns});
      if (!result?.ok) throw new Error("not_saved");
      if (this._hass?.user?.id !== hass.user.id || this._hass?.user?.is_admin !== true) return;
      this._settings = result.settings;
    } catch {
      if (this._hass?.user?.id !== hass.user.id || this._hass?.user?.is_admin !== true) return;
      this._boardPrefixError = true;
    }
    if (this._tab === "issuesboard") this._renderIssueBoard();
  }

  _clearIssueBoard() {
    if(this._boardSelectedView){this._boardPrefs=undefined;this._boardPrefix=undefined;this._boardColumns=undefined;this._issueBoardMode=undefined;}
    this._boardViewsEpoch=(this._boardViewsEpoch||0)+1;
    this._boardViews=undefined;
    this._boardViewsRevision=undefined;
    this._boardViewsBusy=false;
    this._boardViewsMessage="";
    this._boardSelectedView="";
    this._boardViewName="";
    this._boardDeleteConfirm=false;
    this._boardViewEditorOpen=false;
    clearTimeout(this._boardRefreshTimer);
    this._boardDrag = null;
    this._boardLastRefresh = null;
    this._boardAdvancedOpen = false;
    this._issueBoardSeq = (this._issueBoardSeq || 0) + 1;
    this._issueBoard = null;
    this._issueBoardBusy = false;
    this._issueBoardFilters = {};
    this._issueBoardRepo = "";
    this._issueBoardState = undefined;
    this._boardRequestedState = undefined;
    this._boardPrefsResult = "";
    this._renderIssueBoard();
  }

  async _loadIssueBoard(refresh = false, background = false) {
    if (this._hass?.user?.is_admin !== true || this._tab !== "issuesboard") return;
    const seq = (this._issueBoardSeq = (this._issueBoardSeq || 0) + 1);
    if(this.isConnected && this._boardViews===undefined && !this._boardViewsBusy && !this._boardViewsMessage) this._loadBoardViews();
    const requestedState = this._boardPreferences().issue_board_state;
    this._boardRequestedState = requestedState;
    this._issueBoardBusy = true;
    if (!background) { this._issueBoard = null; this._renderIssueBoard(); }
    try {
      const result = await this._hass.callWS({ type: "github_card/dashboard_issues", repository: this._issueBoardRepo || "", refresh, include_catalog: true, board_state: requestedState });
      if (seq !== this._issueBoardSeq || this._tab !== "issuesboard" || this._hass?.user?.is_admin !== true) return;
      this._issueBoard = result;
    } catch {
      if (seq !== this._issueBoardSeq || this._tab !== "issuesboard" || this._hass?.user?.is_admin !== true) return;
      this._issueBoard = { error: "cannot_connect", issues: [] };
    }
    this._issueBoardBusy = false;
    if (!this._issueBoard?.error) this._boardLastRefresh = Date.now();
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
    if (!data) { host.innerHTML = `<div class="card cbody">${esc(this._t("loading"))}</div>`; return; }
    const filters = this._issueBoardFilters ||= {};
    const prefix = normalizePrefix(this._boardPrefix ?? this._settings?.issue_board_prefix);
    const groupName = value => value === "__label_conflict__" ? s.conflict : value ? friendlyLane(value) : s.unassigned;
    const scrollLeft=host.querySelector?.(".pb-board")?.scrollLeft || 0;
    const all = (!data.error && Array.isArray(data.issues) ? data.issues : []).filter((row) => row && (!row.state || ["OPEN","CLOSED"].includes(row.state)) && boardIssueName.test(row.repo || "") && Number.isSafeInteger(row.number) && row.number > 0);
    const prefs = this._boardPreferences();
    const mode = prefs.issue_board_mode;
    const configured = normalizeLaneOrder(prefs.issue_board_order, []);
    const laneOrder = configured.length ? configured : prefix === "status" ? defaultStatusOrder : [];
    const pl = this._lang() === "pl";
    const tr = (en, polish) => pl ? polish : en;
    const availableRepos = issueBoardOrder([...(Array.isArray(data.repositories) ? data.repositories.filter(name => boardIssueName.test(name)) : []), ...all.map(row => row.repo)]);
    const scope = this._issueBoardRepo || "";
    if(scope&&!availableRepos.includes(scope))availableRepos.push(scope);
    const state = prefs.issue_board_state;
    const columns = visibleIssueColumns(normalizeIssueColumns(this._boardColumns ?? this._settings?.issue_board_columns, ISSUE_BOARD_COLUMNS), all, prefix, true, prefs.issue_board_show_labels);
    const catalogLabels = Object.entries(data.error ? {} : data.label_catalog || {}).filter(([repo]) => !filters.repo || filters.repo === repo).flatMap(([, labels]) => Array.isArray(labels) ? labels : []);
    const colorLabels=[...catalogLabels,...all.flatMap(row=>Array.isArray(row.labels)?row.labels:[])];
    const colorFor=value=>uniqueLaneColor(colorLabels,prefix,value);
    const catalogGroups = catalogLabels.map(label => labelGroup({labels:[label]}, prefix)).filter(Boolean);
    const choices = {
      repo: issueBoardOrder(all.map((row) => row.repo)),
      status: orderedLanes([...catalogGroups, ...all.map((row) => boardValue(row, prefix)).filter(Boolean)], laneOrder),
      area: issueBoardOrder(all.flatMap(row=>boardLabels(row).filter(label=>label.toLowerCase().startsWith("area:")))),
      priority: issueBoardOrder(all.map((row) => boardValue(row, "priority")).filter(Boolean), ["critical","high","normal","low"]),
      label: issueBoardOrder(all.flatMap(boardLabels)),
    };
    if (!data.error) for (const key of Object.keys(choices)) {
      if (filters[key] && !choices[key].includes(filters[key])) choices[key].push(filters[key]);
    }
    const rows = sortIssues(issueBoardFilter(all, filters, prefix), prefs.issue_board_sort, row=>boardValue(row,"priority"));
    const dropdown = (key, title, values) => `<label class="pb-filter"><span>${esc(title)}</span><select data-pb-filter="${key}"><option value="">${esc(s.all)}</option>${values.map(([value, name]) => `<option value="${esc(value)}"${filters[key] === value ? " selected" : ""}>${esc(name)}</option>`).join("")}</select></label>`;
    const option = (key, title) => dropdown(key, title, choices[key].map((value) => [value, key === "status" ? groupName(value) : value]));
    const sortChoices = [["updated",s.updated],["created",tr("Created","Utworzenie")],["priority",s.priority],["title",tr("Title","Tytuł")]];
    const densityChoices=[["compact",tr("Compact","Kompaktowa")],["comfortable",tr("Comfortable","Standardowa")],["wide",tr("Wide","Szeroka")]];
    const preferences = `<details class="pb-preferences"${this._boardPrefsOpen?" open":""}><summary>${esc(tr("View preferences","Ustawienia widoku"))}</summary>
      <div class="pb-filters"><label class="pb-filter"><span>${esc(tr("Lane order (comma-separated values; blank = default)","Kolejność kolumn (wartości po przecinku; puste = domyślna)"))}</span><input data-pb-pref="issue_board_order" maxlength="500" value="${esc(prefs.issue_board_order)}" placeholder="${esc(prefix==="status"?defaultStatusOrder.join(","):"")}"></label>
      <label class="pb-filter"><span>${esc(tr("Sort issues","Sortuj zgłoszenia"))}</span><select data-pb-pref="issue_board_sort">${sortChoices.map(([key,title])=>`<option value="${key}"${prefs.issue_board_sort===key?" selected":""}>${esc(title)}</option>`).join("")}</select></label><label class="pb-filter"><span>${esc(tr("Card density","Gęstość kart"))}</span><select data-pb-pref="issue_board_density">${densityChoices.map(([key,title])=>`<option value="${key}"${prefs.issue_board_density===key?" selected":""}>${esc(title)}</option>`).join("")}</select></label><label class="pb-filter"><span>${esc(tr("Auto refresh","Automatyczne odświeżanie"))}</span><select data-pb-pref="issue_board_refresh">${[0,5,10,15].map(n=>`<option value="${n}"${prefs.issue_board_refresh===n?" selected":""}>${n?`${n} min`:esc(tr("Off","Wyłączone"))}</option>`).join("")}</select></label></div>
      <div class="pb-pref-actions"><label><input type="checkbox" data-pb-pref="issue_board_hide_empty"${prefs.issue_board_hide_empty?" checked":""}> ${esc(tr("Hide empty lanes","Ukryj puste kolumny"))}</label><label><input type="checkbox" data-pb-pref="issue_board_show_labels"${prefs.issue_board_show_labels?" checked":""}> ${esc(tr("Show labels","Pokaż etykiety"))}</label>
      <button class="act quiet" data-pb-save-defaults${this._boardPrefsBusy?" disabled":""}>${esc(tr("Save as default","Zapisz jako domyślne"))}</button></div>
      <small>${esc(tr("Saves layout, issue state, lane order, sorting, density, refresh and label visibility for all administrators. Repository and filters are not saved.","Zapisuje układ, stan zgłoszeń, kolejność kolumn, sortowanie, gęstość, odświeżanie i widoczność etykiet dla administratorów. Repozytorium i filtry nie są zapisywane."))}</small>
      ${this._boardPrefsResult?`<p role="status">${esc(this._boardPrefsResult==="saved"?tr("Preferences saved","Zapisano ustawienia"):tr("Could not save preferences","Nie zapisano ustawień"))}</p>`:""}</details>`;
    const filterCount=Object.entries(filters).filter(([key,value])=>key!=="search"&&value).length;
    const modes=`<div class="pb-modes" role="group" aria-label="${esc(tr("View","Widok"))}">${[["board",s.board],["table",s.table],["list",s.list]].map(([key,title])=>`<button class="act quiet" data-pb-mode="${key}" aria-pressed="${mode===key}">${esc(title)}</button>`).join("")}</div>`;
    const header = `<div class="card cbody pb-header pb-header-v12"><div class="pb-title"><h2>${esc(s.title)}</h2><span class="pb-count">${rows.length}/${Math.max(all.length, Number(data.total) || 0)}</span><span class="grow"></span>
      ${this._boardLastRefresh?`<small class="pb-last">${esc(tr("Loaded","Odczytano"))}: ${esc(new Date(this._boardLastRefresh).toLocaleTimeString(pl?"pl-PL":"en-US",{hour:"2-digit",minute:"2-digit"}))}</small>`:""}
      <button class="act quiet" data-pb-refresh${this._issueBoardBusy?" disabled":""}>${githubPanelIcon("refresh")}${esc(s.refresh)}</button></div>
      ${this._savedBoardViewsHtml(tr)}
      <div class="pb-filters pb-primary"><label class="pb-filter"><span>${esc(s.search)}</span><input type="search" data-pb-filter="search" value="${esc(filters.search || "")}" placeholder="${esc(tr("Title, #number, label…","Tytuł, #numer, etykieta…"))}"></label>
      <label class="pb-filter"><span>${esc(s.scope)}</span><select data-pb-scope><option value="">${esc(s.all)}</option>${availableRepos.map(repo => `<option value="${esc(repo)}"${scope === repo ? " selected" : ""}>${esc(repo)}</option>`).join("")}</select></label>
      <label class="pb-filter"><span>${esc(s.state)}</span><select data-pb-state>${[["ALL",s.all],["OPEN",s.open],["CLOSED",s.closed]].map(([key,title]) => `<option value="${key}"${state===key?" selected":""}>${esc(title)}</option>`).join("")}</select></label></div>
      ${!data.error?`<div class="pb-toolbar">${modes}<div class="pb-quick" role="group" aria-label="${esc(tr("Quick filters","Szybkie filtry"))}">${prefix==="status"?[["",tr("All groups","Wszystkie grupy")],["testing",tr("Testing","Do testów")],["in-progress",tr("In progress","W toku")],["ready",tr("Ready","Gotowe")]].map(([key,title])=>`<button class="act quiet" data-pb-quick="${key}" aria-pressed="${(filters.status||"")===key}">${esc(title)}</button>`).join(""):""}</div></div>
      <details class="pb-advanced"${this._boardAdvancedOpen?" open":""}><summary>${esc(tr("Filters","Filtry"))}${filterCount?` · ${filterCount}`:""}</summary><div class="pb-filters"><label class="pb-filter"><span>${esc(s.prefix)}</span><input data-pb-prefix value="${esc(prefix)}" maxlength="40"></label>${option("status",s.status)}${option("priority",s.priority)}${option("area",s.area)}${option("label",s.label)}<button class="act quiet" data-pb-clear>${esc(s.clear)}</button></div></details>
      ${mode==="table"?`<label class="pb-filter"><span>${esc(s.columns)} · ${esc(s.columnHelp)}</span><input data-pb-columns maxlength="500" value="${esc(normalizeIssueColumns(this._boardColumns??this._settings?.issue_board_columns,ISSUE_BOARD_COLUMNS).join(","))}"></label>`:""}${preferences}`:""}
      ${this._boardPrefixError?`<p role="status" class="note">${esc(s.saveError)}</p>`:""}${data.warning||data.truncated||data.catalog_limited||Number(data.total)>all.length?`<p class="note">${esc(s.limited)}</p>`:""}</div>`;
    const link = (row) => "https://github.com/" + row.repo.split("/").map(encodeURIComponent).join("/") + "/issues/" + row.number;
    const labels = (row) => !prefs.issue_board_show_labels ? "" : (Array.isArray(row.labels)?row.labels:[]).filter(label=>label?.name).map(label=>{const color=safeLabelColor(label.color);return `<span class="pb-tag"${color?` style="--label-color:${color}"`:""}>${esc(label.name)}</span>`;}).join("");
    const priorityBadge=row=>{const p=boardValue(row,"priority");if(!p||p==="__label_conflict__")return "";const color=uniqueLaneColor(colorLabels,"priority",p);return `<span class="pb-priority"${color?` style="--label-color:${color}"`:""}>${esc(s.priority)}: ${esc(friendlyLane(p))}</span>`;};
    const tile = (row) => `<a class="pb-item" href="${esc(link(row))}" target="_blank" rel="noopener noreferrer"><strong>${esc(row.title)}</strong>${priorityBadge(row)}<small>${esc(row.repo)} #${row.number}${mode==="board"?"":` · ${esc(groupName(boardValue(row,prefix)))}`} · ${esc(row.state === "CLOSED" ? s.closed : s.open)}</small><div class="pb-tags">${labels(row)}</div></a>`;
    const statuses = orderedLanes([...(filters.status ? [filters.status] : [...catalogGroups, ...all.filter(row => !filters.repo || row.repo === filters.repo).map(row => boardValue(row, prefix))]), ...rows.map((row) => boardValue(row, prefix))], laneOrder).filter(status=>!prefs.issue_board_hide_empty || rows.some(row=>boardValue(row,prefix)===status));
    this._boardLaneOrder=orderedLanes([...catalogGroups,...all.map(row=>boardValue(row,prefix))],laneOrder).filter(x=>x&&x!=="__label_conflict__");
    const board = `<div class="pb-board pb-density-${prefs.issue_board_density}">${statuses.map((status) => {
      const group = rows.filter((row) => boardValue(row, prefix) === status);
      const color=colorFor(status);const index=this._boardLaneOrder.indexOf(status);const movable=index>=0;return `<section class="pb-lane" data-lane="${esc(status)}"${color?` style="--lane-color:${color}"`:""}><h3${movable?` draggable="true" data-pb-drag="${esc(status)}"`:""}>${esc(groupName(status))} <span>${group.length}</span>${movable?`<span class="grow"></span><button class="pb-arrow" data-pb-move="${esc(status)}" data-direction="-1" aria-label="${esc(tr("Move left","Przesuń w lewo"))}"${index===0?" disabled":""}>‹</button><button class="pb-arrow" data-pb-move="${esc(status)}" data-direction="1" aria-label="${esc(tr("Move right","Przesuń w prawo"))}"${index===this._boardLaneOrder.length-1?" disabled":""}>›</button>`:""}</h3>${group.map(tile).join("")}</section>`;
    }).join("")}</div>`;
    const list = `<div class="card cbody pb-list">${rows.map(tile).join("")}</div>`;
    const cell = (row,key) => {
      if (key === "issue") return `<a href="${esc(link(row))}" target="_blank" rel="noopener noreferrer">${esc(row.title)}</a><small>${esc(row.repo)} #${row.number}</small>`;
      if (key === "labels") return `<div class="pb-tags">${labels(row)}</div>`;
      const value = issueColumnText(row,key,prefix,s.conflict);
      return esc(key === "state" ? (value === "CLOSED" ? s.closed : s.open) : key==="status"?groupName(boardValue(row,prefix)):key==="priority"&&value?friendlyLane(value):value||"—");
    };
    const table = `<div class="card pb-table" style="--issue-table-min:${Math.max(400,columns.length*120)}px"><table><colgroup>${columns.map(key=>`<col${key==="issue"?' style="width:40%"':""}>`).join("")}</colgroup><thead><tr>${columns.map(key=>`<th>${esc(issueColumnTitle(key,s))}</th>`).join("")}</tr></thead><tbody>${rows.map(row=>`<tr>${columns.map(key=>`<td>${cell(row,key)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    host.innerHTML = header + (data.error ? `<div class="card cbody">${esc(s.unavailable)} (${esc(data.error)})</div>` : (rows.length || (mode === "board" && statuses.length) ? (mode === "board" ? board : mode === "list" ? list : table) : `<div class="card cbody">${esc(s.empty)}</div>`));
    const boardEl=host.querySelector(".pb-board");if(boardEl)boardEl.scrollLeft=scrollLeft;
    host.querySelector("[data-pb-view-select]")?.addEventListener("change",e=>this._selectBoardView(e.target.value));
    host.querySelector("[data-pb-view-name]")?.addEventListener("input",e=>{this._boardViewName=e.target.value;});
    host.querySelector(".pb-view-editor")?.addEventListener("toggle",e=>{this._boardViewEditorOpen=e.target.open;});
    for(const button of host.querySelectorAll?.("[data-pb-view-action]")||[])button.addEventListener("click",()=>{const action=button.dataset.pbViewAction;if(action==="list")this._loadBoardViews();else if(action==="cancel"){this._boardDeleteConfirm=false;this._renderIssueBoard();}else this._writeBoardView(action);});
    host.querySelector(".pb-advanced")?.addEventListener("toggle",e=>{this._boardAdvancedOpen=e.target.open;});
    for(const button of host.querySelectorAll?.("[data-pb-quick]")||[])button.addEventListener("click",()=>{filters.status=button.dataset.pbQuick;this._renderIssueBoard();});
    for(const button of host.querySelectorAll?.("[data-pb-move]")||[])button.addEventListener("click",()=>{const source=button.dataset.pbMove,i=this._boardLaneOrder.indexOf(source);const dir=button.dataset.direction;this._moveBoardLane(source,this._boardLaneOrder[i+Number(dir)]);[...(host.querySelectorAll?.("[data-pb-move]")||[])].find(el=>el.dataset.pbMove===source&&el.dataset.direction===dir)?.focus?.();});
    for(const handle of host.querySelectorAll?.("[data-pb-drag]")||[]){handle.addEventListener("dragstart",e=>{this._boardDrag=handle.dataset.pbDrag;e.dataTransfer?.setData("text/plain",this._boardDrag);});handle.addEventListener("dragend",()=>{this._boardDrag=null;});}
    for(const lane of host.querySelectorAll?.("[data-lane]")||[]){lane.addEventListener("dragover",e=>{if(this._boardDrag&&this._boardLaneOrder.includes(lane.dataset.lane))e.preventDefault();});lane.addEventListener("drop",e=>{if(this._boardDrag){e.preventDefault();const source=this._boardDrag;this._boardDrag=null;this._moveBoardLane(source,lane.dataset.lane);}});}
    host.querySelector("[data-pb-scope]")?.addEventListener("change", event => { this._issueBoardRepo = event.target.value; this._issueBoardFilters = {}; this._loadIssueBoard(); });
    host.querySelector("[data-pb-state]")?.addEventListener("change", event => { this._issueBoardState = event.target.value; this._boardPrefsResult = ""; this._issueBoardFilters = {}; this._loadIssueBoard(); });
    host.querySelector(".pb-preferences")?.addEventListener("toggle", event => { this._boardPrefsOpen = event.target.open; });
    for (const control of host.querySelectorAll?.("[data-pb-pref]") || []) control.addEventListener("change", () => this._setBoardPreference(control.dataset.pbPref, control.type==="checkbox"?control.checked:control.dataset.pbPref==="issue_board_refresh"?Number(control.value):control.value));
    host.querySelector("[data-pb-save-defaults]")?.addEventListener("click", () => this._saveBoardPreferences());
    host.querySelector("[data-pb-columns]")?.addEventListener("change", event => this._saveBoardColumns(event.target.value));
    host.querySelector("[data-pb-prefix]")?.addEventListener("change", (event) => this._saveBoardPrefix(event.target.value));
    host.querySelector("[data-pb-refresh]")?.addEventListener("click", () => this._loadIssueBoard(true));
    host.querySelector("[data-pb-clear]")?.addEventListener("click", () => { this._issueBoardFilters = {}; this._renderIssueBoard(); });
    for (const control of host.querySelectorAll?.("[data-pb-filter]") || []) control.addEventListener("change", () => { filters[control.dataset.pbFilter] = control.value; this._renderIssueBoard(); });
    for (const control of host.querySelectorAll?.("[data-pb-mode]") || []) control.addEventListener("click", () => { this._issueBoardMode = control.dataset.pbMode; this._boardPrefsResult = ""; this._renderIssueBoard(); });
    this._scheduleBoardRefresh();
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelIssuesBoard);
