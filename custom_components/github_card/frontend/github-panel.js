// Presentation preferences only. No repository names, search terms or issue data.
const DEFAULT_STATUS_ORDER = ["backlog","analysis","ready","in-progress","testing","blocked","done"];
const ISSUE_SORTS = ["updated","created","priority","title"];
function normalizeLaneOrder(value, fallback = []) {
  const raw = value == null ? fallback : Array.isArray(value) ? value : String(value).split(",");
  const values = [...new Set(raw.map(v=>String(v).trim().toLowerCase()).filter(v=>v && v.length<=80 && !/[\x00-\x1f\x7f,]/.test(v) && !v.startsWith("__")))].slice(0,30);
  const result=[];
  for(const value of values) { if([...result,value].join(",").length>500) break; result.push(value); }
  return result;
}
function orderedLanes(values, order=[]) {
  const ranks=new Map(normalizeLaneOrder(order).map((v,i)=>[v,i]));
  const rank=v=>ranks.get(String(v).toLowerCase())??Infinity;
  return [...new Set(values)].sort((a,b)=>{
    if(a===b)return 0;
    if(!a)return 1;if(!b)return -1;
    if(a==="__label_conflict__")return 1;if(b==="__label_conflict__")return -1;
    return rank(a)===rank(b)?String(a).localeCompare(String(b)):rank(a)-rank(b);
  });
}
function sortIssues(rows, mode="updated", priority=()=> "") {
  const text=(v)=>String(v??"");
  const date=v=>Number.isFinite(Date.parse(v))?Date.parse(v):0;
  const ranks=new Map(["critical","high","normal","medium","low"].map((v,i)=>[v,i]));
  const pr=row=>ranks.get(text(priority(row)).toLowerCase())??99;
  return [...rows].sort((a,b)=>{
    let diff=mode==="title"?text(a.title).localeCompare(text(b.title),undefined,{sensitivity:"base"}):
      mode==="created"?date(b.created)-date(a.created):mode==="priority"?pr(a)-pr(b):date(b.updated)-date(a.updated);
    return diff || date(b.updated)-date(a.updated) || text(a.repo).localeCompare(text(b.repo)) || Number(a.number)-Number(b.number);
  });
}
function normalizeBoardPreferences(value={}) {
  return {
    issue_board_mode:["board","table","list"].includes(value.issue_board_mode)?value.issue_board_mode:"board",
    issue_board_state:["ALL","OPEN","CLOSED"].includes(value.issue_board_state)?value.issue_board_state:"ALL",
    issue_board_sort:ISSUE_SORTS.includes(value.issue_board_sort)?value.issue_board_sort:"updated",
    issue_board_order:normalizeLaneOrder(value.issue_board_order).join(","),
    issue_board_hide_empty:value.issue_board_hide_empty===true,
    issue_board_show_labels:value.issue_board_show_labels!==false,
    issue_board_density:["compact","comfortable","wide"].includes(value.issue_board_density)?value.issue_board_density:"comfortable",
    issue_board_refresh:[0,5,10,15].includes(value.issue_board_refresh)?value.issue_board_refresh:0,
  };
}

function friendlyLane(value) {
  const name=String(value??"").replace(/[-_]+/g," ").trim();
  return name ? name[0].toLocaleUpperCase()+name.slice(1) : "";
}
function safeLabelColor(value) {
  return typeof value==="string" && /^[0-9a-f]{6}$/i.test(value) ? "#"+value.toLowerCase() : "";
}
function moveLane(values, source, target) {
  const order=normalizeLaneOrder(values);
  const from=order.indexOf(String(source).toLowerCase()), to=order.indexOf(String(target).toLowerCase());
  if(from<0 || to<0 || from===to)return order;
  order.splice(from,1);order.splice(to,0,String(source).toLowerCase());
  return order;
}
function uniqueLaneColor(labels,prefix,value) {
  const name=(prefix+":"+value).toLowerCase();
  const colors=[...new Set(labels.filter(l=>String(l?.name||"").toLowerCase()===name).map(l=>safeLabelColor(l.color)).filter(Boolean))];
  return colors.length===1?colors[0]:"";
}

// Safe, shared table column configuration. Only column names/prefixes are preferences.
const TABLE_BUILTIN = ["issue","status","priority","area","state","updated","labels"];
const ISSUE_CARD_COLUMNS = "issue,status,priority,area,updated,labels";
const ISSUE_BOARD_COLUMNS = "issue,status,priority,area,state,updated,labels";

function normalizeIssueColumns(value, fallback = ISSUE_CARD_COLUMNS) {
  const keys = (Array.isArray(value) ? value : String(value ?? fallback).split(","))
    .map(key => String(key).trim().toLowerCase())
    .filter(key => TABLE_BUILTIN.includes(key) || /^field:[a-z0-9][a-z0-9_.-]{0,39}$/.test(key));
  const result = [...new Set(keys)].slice(0, 10);
  if (!result.includes("issue")) result.unshift("issue");
  return result.slice(0, 10);
}

function issueColumnText(row, key, prefix = "status", conflict = "Conflicting labels") {
  if (key === "issue") return row.title || "";
  if (key === "updated") return typeof row.updated === "string" && Number.isFinite(Date.parse(row.updated)) ? row.updated.slice(0, 10) : "";
  if (key === "state") return row.state === "CLOSED" ? "CLOSED" : "OPEN";
  const labels = (Array.isArray(row.labels) ? row.labels : []).map(label => String(label?.name || "")).filter(Boolean);
  if (key === "labels") return labels.join(", ");
  const field = key === "status" ? prefix : key.startsWith("field:") ? key.slice(6) : key;
  const start = field.toLowerCase() + ":";
  const values = [...new Set(labels.filter(label => label.toLowerCase().startsWith(start)).map(label => label.slice(start.length).trim()).filter(Boolean))];
  return key === "status" && values.length > 1 ? conflict : values.join(", ");
}

function visibleIssueColumns(columns, rows, prefix, hideEmpty = true, showLabels = true) {
  return columns.filter(key => (showLabels || key !== "labels") &&
    (!hideEmpty || ["issue", "status", "state"].includes(key) || rows.some(row => issueColumnText(row, key, prefix))));
}

function issueColumnTitle(key, copy) {
  return key.startsWith("field:") ? key.slice(6) : ({ issue:copy.issue, status:copy.groupStatus || copy.status,
    priority:copy.priority, area:copy.area, state:copy.state, updated:copy.updated, labels:copy.label || copy.labels })[key] || key;
}

/*
 * GitHub panel for Home Assistant (administrators only)
 * https://github.com/juju35/ha-github
 *
 * Eight tabs under the toolbar, as in Smart Comfort and IPTV (text tabs, the active one underlined, the tab in the
 * address, Settings last):
 * - Repositories: the repositories of other accounts to follow with the core GitHub integration — your starred ones
 *   suggested (if chosen), any other added by its name or address (github_card/add_repository); yours are followed from
 *   My repositories. Follow or stop following one, the ticked ones or all of them at once (one reload of the GitHub
 *   integration for the whole change), through the github_card/* WebSocket commands. Each followed repository shows
 *   its live counters and unfolds the GitHub Card's details; the head gives the totals (stars, open issues and pull
 *   requests), the GitHub account (followers…) closes the list;
 * - My repositories: every repository of your GitHub account, followed or not, with the counters and latest activity
 *   of the Repositories tab, read from the GitHub API (github_card/owned, cached 5 minutes; loaded when the tab opens,
 *   Refresh asks GitHub again);
 * - Issues and Pull requests: the open ones of the followed repositories, most recently updated first, from the
 *   GitHub API (github_card/items, cached 5 minutes by the integration; Refresh asks GitHub again);
 * - My pull requests: the open pull requests you authored, in any repository (not only the followed ones), from a
 *   GitHub search (github_card/mine, cached 5 minutes; loaded when the tab opens, Refresh asks GitHub again);
 * - Branches: the branches of your own repositories (the default ones left out) whose last commit is older than
 *   the age set in Settings, with their open pull request; tick some and delete them (github_card/branches,
 *   github_card/delete_branches);
 * - New repository: shown only when the GitHub CLI (gh) is installed on the Home Assistant host and signed in
 *   (github_card/gh_status); creates a repository with gh — name, owner, description, website, topics, visibility
 *   (github_card/create_repo);
 * - Settings: which repositories are offered (name patterns, starred ones, archived ones ignored), the new issue / pull request
 *   notifications, and the title bar hidden (the tabs and the menu button stay).
 */

const GITHUB_PANEL_VERSION = "2.27.4-dev.13";
// No Activity tab since 2.3.0: the Repositories tab shows the same; /github-config/activity opens Repositories.
// Your own first (repositories, issues, pull requests), then the followed repositories of other accounts and theirs
const GITHUB_PANEL_TABS = ["owned", "myissues", "issuesboard", "mine", "repos", "issues", "pulls", "branches", "create", "settings"];
// The tab of the base address (/github-config), the first one
const GITHUB_PANEL_HOME = "owned";
// Upper bound of the minimum age of the Branches tab, in days (kept in step with const.py)
const GITHUB_PANEL_MAX_BRANCH_AGE = 3650;
// Topics of a new repository: at most this many (kept in step with gh_cli.py)
const GITHUB_PANEL_MAX_TOPICS = 20;
// Protections of a new repository, in the order they are applied (kept in step with REPO_PROTECTIONS of const.py),
// and their defaults when the settings are not loaded yet
const GITHUB_PANEL_PROTECTIONS = [
  "repo_empty_commit", "repo_squash_only", "repo_squash_pr", "repo_delete_branch", "repo_auto_merge", "repo_no_wiki",
  "repo_protect_branch", "repo_protect_tags",
];
const GITHUB_PANEL_PROTECTION_DEFAULTS = {
  repo_empty_commit: true, repo_squash_only: true, repo_squash_pr: true, repo_delete_branch: true, repo_auto_merge: false,
  repo_no_wiki: true, repo_protect_branch: true, repo_protect_tags: true,
};
// Bounds of the items refresh interval, in minutes (kept in step with const.py)
const GITHUB_PANEL_MIN_REFRESH = 1;
const GITHUB_PANEL_MAX_REFRESH = 1440;
// Orders of the Repositories tab (see GitHubPanel._rows)
const GITHUB_PANEL_SORTS = ["followed", "name", "stars", "issues", "pulls"];
// Orders of the My repositories tab (see GitHubPanel._ownedRows)
// To handle in My repositories: at most this many of the latest open pull requests (every open issue is shown)
const GITHUB_PANEL_OWNED_TODO = 10;
const GITHUB_PANEL_OWNED_SORTS = ["name", "pushed", "stars", "issues", "pulls"];

// Translations: one list per language, in the order of KEYS (the tests check the parity).
const GITHUB_PANEL_KEYS = [
  "title", "repos", "activity", "settings", "open_integration", "loading",
  "no_github", "add_github", "not_loaded", "offered_error",
  "summary", "search", "follow_all", "follow", "unfollow", "followed", "confirm_unfollow", "cancel",
  "working", "done", "skipped", "error", "empty", "open_github",
  "s_filter", "s_filter_hint", "s_starred", "s_starred_hint", "s_archived", "s_archived_hint", "s_notify_issues", "s_notify_pulls", "s_notify_releases", "s_notify_hint",
  "save", "saved",
  // Issues and Pull requests tabs
  "issues", "pulls", "refresh", "no_issues", "no_pulls", "no_followed", "items_error",
  "draft", "approved", "changes_requested", "review_required", "by", "updated", "comments", "all_repos", "open_n",
  // Rows of the followed repositories
  "stars", "release", "details",
  // Order of the Repositories tab
  "sort_label", "sort_followed", "sort_name", "sort_stars", "sort_issues", "sort_pulls",
  // A failed load, tried again at once
  "retry",
  // Several repositories followed at once
  "follow_selected", "select_repo",
  // Refresh interval of the Issues and Pull requests
  "s_refresh", "s_refresh_hint",
  // My pull requests tab (open pull requests I authored, in any repository) and the checks state of a pull request
  "mine", "no_mine", "checks_passing", "checks_failing", "checks_pending",
  // Downloads of the followed repositories: a row counter and the page total
  "downloads", "total_downloads",
  // The panel's title bar hidden (the tabs stay)
  "s_hide_toolbar", "s_hide_toolbar_hint",
  // The cards' charter: list titles, the Settings header's pill, the Settings groups, the other refresh interval
  "followed_head", "to_follow", "unsaved", "up_to_date", "s_group_notify", "s_group_refresh", "s_group_panel", "s_patterns", "other",
  // The ENT ONE layout: the Repositories "To handle" card and the repository filter's overflow
  "to_handle", "nothing_to_handle", "more_repos",
  // The top bar hidden for nobody, everyone or the users who are not administrators
  "hide_off", "hide_all", "hide_non_admin",
  // The unfolded repository and the account, drawn by the panel: counters, latest activity, account (the card's words)
  "d_stars", "d_forks", "d_watchers", "d_issues", "d_pulls", "d_merged_pulls", "d_discussions", "d_downloads", "d_latest_release", "d_latest_tag", "d_latest_commit", "d_latest_issue", "d_latest_pull_request", "d_latest_discussion", "d_account", "d_followers", "d_following", "d_public_repos", "d_public_gists",
  // Issues and Pull requests: the links of the listed items copied to the clipboard
  "copy_links", "links_copied",
  // New repository tab (GitHub CLI): the form, its result and its errors
  "create", "c_name", "c_owner", "c_owner_hint", "c_description", "c_topics", "c_topics_hint", "c_visibility", "c_public", "c_private",
  "c_submit", "c_creating", "c_created", "c_gh_ready",
  "c_err_invalid_name", "c_err_invalid_owner", "c_err_invalid_description", "c_err_invalid_topics", "c_err_invalid_visibility",
  "c_err_gh_missing", "c_err_gh_not_authenticated", "c_err_gh_failed",
  // New repository: its website (gh repo create --homepage)
  "c_homepage", "c_homepage_hint", "c_err_invalid_homepage",
  // New repository: its protections (this repository in the tab, the defaults in Settings) and the steps that failed
  "s_group_new_repo", "s_new_repo_hint", "c_homepage_template_hint", "c_topics_default_hint", "c_protections", "c_defaults_hint",
  "p_empty_commit", "p_empty_commit_hint", "p_squash_only", "p_squash_pr", "p_delete_branch", "p_auto_merge", "p_no_wiki",
  "p_protect_branch", "p_protect_branch_hint", "p_protect_tags", "p_protect_tags_hint", "p_rulesets_from", "p_rulesets_from_hint",
  "c_steps_failed", "c_step_failed", "step_empty_commit", "step_merge", "step_topics", "step_rulesets", "c_err_invalid_rulesets_from",
  // Branches tab, and its minimum age in Settings
  "branches", "b_summary", "b_repos", "b_none", "b_select_all", "b_delete", "b_confirm", "b_deleted", "b_failed", "b_open_pr", "b_days",
  "b_default_branch", "b_invalid", "s_group_branches", "s_branch_age", "s_branch_age_hint",
  // Settings: the GitHub CLI on the Home Assistant host
  "s_group_gh", "s_gh_ok", "s_gh_missing", "s_gh_signed_out", "s_gh_hint",
  // My repositories tab: every repository of the account, its flags, and its order by last push
  "owned", "o_private", "o_fork", "o_archived", "sort_pushed",
  // My repositories: the open items of an unfolded repository beyond the 50 listed
  "o_more",
  // Settings of My repositories: the background fetch and its notifications
  "off", "s_owned_refresh", "s_owned_refresh_hint", "s_owned_notify_hint",
  // Repositories: a repository of another account added by its name or address
  "add_repo", "add_repo_hint", "add_err_invalid", "add_err_not_found", "add_err_already", "add_done",
  // My repositories: the archived ones hidden
  "s_owned_hide_archived", "s_owned_hide_archived_hint",
  // My repositories: To handle empty
  "nothing_to_handle_owned",
  // Repositories: no repository of another account followed yet
  "no_followed_others",
  // My issues tab: the open issues of all my repositories (out of To handle of My repositories)
  "myissues", "no_myissues",
];

const GITHUB_PANEL_TRANSLATIONS = {
  en: [
    "GitHub", "Repositories", "Activity", "Settings", "GitHub integration", "Loading…",
    "The GitHub integration is not set up yet. Add it with your GitHub account: this panel follows your repositories through it.",
    "Add the GitHub integration",
    "The GitHub integration is not loaded ({state}): the followed repositories are listed, following new ones needs it loaded.",
    "The GitHub integration could not list your repositories (connection or GitHub API limit). Try again later.",
    "Followed: {followed} · Not followed: {offered}", "Search a repository", "Follow all ({n})", "Follow", "Stop following", "Followed",
    "Stop following {repo}? Its sensors and their history are removed from Home Assistant.", "Cancel",
    "Updating the GitHub integration…", "Followed: {added} · No longer followed: {removed}",
    "Not offered by the GitHub integration: {names}", "Error: {error}", "No repository matches.", "Open on GitHub",
    "Suggested repositories", "Name patterns separated by commas, e.g. home-assistant/*. Empty: all of them.",
    "Suggest starred repositories", "The repositories of other accounts you starred, to follow in the Repositories tab. Yours are in My repositories.",
    "Ignore archived repositories", "Archived repositories are not suggested. Followed ones stay listed.",
    "Notify new issues", "Notify new pull requests", "Notify new releases",
    "A Home Assistant notification for each new issue or pull request of the followed repositories.",
    "Save", "Saved.",
    "Issues", "Pull requests", "Refresh", "No open issue in the followed repositories.", "No open pull request in the followed repositories.", "Follow repositories in the Repositories or My repositories tab to see their issues and pull requests here.", "GitHub could not be queried ({error}). Try again later.", "Draft", "Approved", "Changes requested", "Review required", "by {author}", "updated {when}", "Comments: {n}", "All repositories", "Open: {n}",
    "Stars", "Latest release", "Show or hide the details",
    "Sort", "Followed first", "Name", "Stars", "Open issues", "Open pull requests",
    "Retry",
    "Follow selected ({n})", "Select {repo}",
    "Refresh interval (minutes)", "How often the open issues and pull requests are fetched from GitHub.",
    // My pull requests
    "My pull requests", "You have no open pull request.", "Checks passing", "Checks failing", "Checks running",
    // Downloads: row counter + page total
    "Downloads", "Total downloads: {n}",
    "Hide the top bar", "The title bar goes, the tabs stay; the menu button stays wherever Home Assistant shows it.",
    "Followed", "To follow", "Unsaved changes", "Up to date", "Notifications", "Refresh", "Panel", "Name patterns", "Other",
    "To handle", "Nothing to handle on your followed repositories", "+ {n} more",
    "No", "For everyone", "For non-admins",
    "Stars", "Forks", "Watchers", "Issues", "Pull requests", "Merged PRs", "Discussions", "Downloads", "Latest release", "Latest tag", "Latest commit", "Latest issue", "Latest pull request", "Latest discussion", "Account", "Followers", "Following", "Public repositories", "Public gists",
    "Copy the links", "Links copied",
    "New repository", "Name", "Owner", "Empty: your account ({login}). Or an organization you belong to.", "Description", "Topics", "Separated by commas or spaces: lower case letters, digits and '-', at most 20.", "Visibility", "Public", "Private", "Create the repository", "Creating…", "{repo} created.", "GitHub CLI signed in", "Invalid name: letters, digits, '-', '_' and '.', up to 100 characters.", "Invalid owner: a GitHub user or organization name.", "Description: at most 350 characters, on one line.", "Topics: lower case letters, digits and '-', up to 50 characters each, at most 20.", "Invalid visibility.", "The GitHub CLI (gh) is not installed on the Home Assistant host.", "The GitHub CLI (gh) is not signed in: run gh auth login on the Home Assistant host.", "gh could not create the repository: {error}",
    "Website", "Optional: the repository's homepage (https://…).", "Website: an http(s) address of up to 255 characters.",
    "New repositories", "Defaults of the New repository tab; each one can be changed there for a repository.", "{name} and {owner} are replaced by the repository's name and owner.", "Topics given to every new repository (commas or spaces).", "Protections", "Defaults set in Settings.", "Initial empty commit on main", "So the branch exists before it is protected (needs git on the host).", "Squash merges only", "Squash commit: pull request title and description", "Delete branches once merged", "Allow auto-merge", "No wiki and no projects", "Protect the default branch", "Ruleset: pull requests only, no force push or deletion; squash only and linear history with squash merges only.", "Protect the v* tags", "Ruleset: v* tags can be neither deleted nor moved.", "Copy the rulesets of", "owner/repository: its rulesets replace the two above. Empty: the two above.", "Created, but some steps failed:", "{step}: {error}", "Initial empty commit", "Merge settings", "Topics", "Ruleset", "Copy the rulesets of: owner/repository.",
    "Branches", "{n} older than {days} d", "{n} repositories", "No branch older than {days} days, apart from the default branches.", "Select all shown", "Delete ({n})", "Delete {n} branches? This cannot be undone.", "{n} branches deleted.", "{n} could not be deleted:", "Open pull request #{number}", "{n} d", "default branch", "invalid name", "Branches", "Minimum age of the branches (days)", "The Branches tab lists the branches of your repositories, apart from the default ones, whose last commit is older than this. 0: all of them.",
    "GitHub CLI", "Signed in as {login}.", "gh is not found on the Home Assistant host.", "gh is not signed in: {error}", "Needed by the New repository tab and to delete branches. On Home Assistant OS, put gh in /config/.gh/bin and sign it in from the Terminal & SSH add-on: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "My repositories", "Private", "Fork", "Archived", "Last push",
    "{n} more on GitHub",
    "Off", "Background fetch", "Fetch your repositories in the background on this interval (Off: only when the tab opens). Needed by the notifications below.", "A notification for each new issue, pull request or release of your repositories, from the background fetch.",
    "Add a repository", "owner/repository or GitHub address", "Not a repository name: owner/repository or a github.com address.", "Repository not found (or private and not readable with the GitHub integration's account).", "{repo} is followed already.", "{repo} followed.",
    "Hide archived repositories", "Archived repositories are left out of My repositories and its totals.",
    "Nothing to handle on your repositories",
    "No repository of another account followed yet: pick a suggestion or add one below.",
    "My issues", "No open issue on your repositories.",
  ],
  fr: [
    "GitHub", "Dépôts", "Activité", "Réglages", "Intégration GitHub", "Chargement…",
    "L’intégration GitHub n’est pas encore configurée. Ajoutez-la avec votre compte GitHub : ce panneau suit vos dépôts à travers elle.",
    "Ajouter l’intégration GitHub",
    "L’intégration GitHub n’est pas chargée ({state}) : les dépôts suivis sont listés, en suivre de nouveaux demande qu’elle soit chargée.",
    "L’intégration GitHub n’a pas pu lister vos dépôts (connexion ou limite de l’API GitHub). Réessayez plus tard.",
    "Suivis : {followed} · Non suivis : {offered}", "Rechercher un dépôt", "Tout suivre ({n})", "Suivre", "Ne plus suivre", "Suivi",
    "Ne plus suivre {repo} ? Ses capteurs et leur historique sont retirés de Home Assistant.", "Annuler",
    "Mise à jour de l’intégration GitHub…", "Suivis : {added} · Plus suivis : {removed}",
    "Non proposés par l’intégration GitHub : {names}", "Erreur : {error}", "Aucun dépôt ne correspond.", "Ouvrir sur GitHub",
    "Dépôts suggérés", "Modèles de noms séparés par des virgules, par ex. home-assistant/*. Vide : tous.",
    "Suggérer les dépôts favoris", "Les dépôts d’autres comptes que vous avez mis en favoris, à suivre dans l’onglet Dépôts. Les vôtres sont dans Mes dépôts.",
    "Ignorer les dépôts archivés", "Les dépôts archivés ne sont pas suggérés. Ceux déjà suivis restent listés.",
    "Notifier les nouvelles issues", "Notifier les nouvelles pull requests", "Notifier les nouvelles versions",
    "Une notification Home Assistant pour chaque nouvelle issue ou pull request des dépôts suivis.",
    "Enregistrer", "Enregistré.",
    "Issues", "Pull requests", "Actualiser", "Aucune issue ouverte dans les dépôts suivis.", "Aucune pull request ouverte dans les dépôts suivis.", "Suivez des dépôts dans l’onglet Dépôts ou Mes dépôts pour voir ici leurs issues et pull requests.", "GitHub n’a pas pu être interrogé ({error}). Réessayez plus tard.", "Brouillon", "Approuvée", "Modifications demandées", "Revue requise", "par {author}", "mise à jour {when}", "Commentaires : {n}", "Tous les dépôts", "Ouvertes : {n}",
    "Étoiles", "Dernière version", "Afficher ou masquer le détail",
    "Tri", "Suivis d’abord", "Nom", "Étoiles", "Issues ouvertes", "Pull requests ouvertes",
    "Réessayer",
    "Suivre la sélection ({n})", "Sélectionner {repo}",
    "Intervalle d’actualisation (minutes)", "Fréquence de récupération des issues et pull requests ouvertes depuis GitHub.",
    // My pull requests
    "Mes pull requests", "Vous n’avez aucune pull request ouverte.", "Tests réussis", "Tests en échec", "Tests en cours",
    // Downloads: row counter + page total
    "Téléchargements", "Total des téléchargements : {n}",
    "Masquer la barre du haut", "La barre de titre disparaît, les onglets restent ; le bouton menu reste là où Home Assistant l’affiche.",
    "Suivis", "À suivre", "Modifications non enregistrées", "À jour", "Notifications", "Actualisation", "Panneau", "Modèles de noms", "Autre",
    "À traiter", "Rien à traiter sur les dépôts suivis", "+ {n} autres",
    "Non", "Pour tout le monde", "Pour les non-admins",
    "Étoiles", "Forks", "Observateurs", "Issues", "Pull requests", "PR fusionnées", "Discussions", "Téléchargements", "Dernière version", "Dernier tag", "Dernier commit", "Dernière issue", "Dernière pull request", "Dernière discussion", "Compte", "Abonnés", "Abonnements", "Dépôts publics", "Gists publics",
    "Copier les liens", "Liens copiés",
    "Nouveau dépôt", "Nom", "Propriétaire", "Vide : votre compte ({login}). Ou une organisation dont vous êtes membre.", "Description", "Topics", "Séparés par des virgules ou des espaces : minuscules, chiffres et « - », 20 au plus.", "Visibilité", "Public", "Privé", "Créer le dépôt", "Création…", "{repo} créé.", "GitHub CLI connecté", "Nom invalide : lettres, chiffres, « - », « _ » et « . », 100 caractères au plus.", "Propriétaire invalide : un nom d'utilisateur ou d'organisation GitHub.", "Description : 350 caractères au plus, sur une ligne.", "Topics : minuscules, chiffres et « - », 50 caractères chacun au plus, 20 au plus.", "Visibilité invalide.", "Le GitHub CLI (gh) n'est pas installé sur l'hôte Home Assistant.", "Le GitHub CLI (gh) n'est pas connecté : lancez gh auth login sur l'hôte Home Assistant.", "gh n'a pas pu créer le dépôt : {error}",
    "Site web", "Facultatif : la page d'accueil du dépôt (https://…).", "Site web : une adresse http(s) de 255 caractères au plus.",
    "Nouveaux dépôts", "Valeurs par défaut de l'onglet Nouveau dépôt ; chacune se change là pour un dépôt.", "{name} et {owner} sont remplacés par le nom et le propriétaire du dépôt.", "Topics donnés à chaque nouveau dépôt (virgules ou espaces).", "Protections", "Valeurs par défaut réglées dans Réglages.", "Commit initial vide sur main", "Pour que la branche existe avant d'être protégée (nécessite git sur l'hôte).", "Squash merge uniquement", "Commit de squash : titre et description de la pull request", "Supprimer les branches une fois fusionnées", "Autoriser l'auto-merge", "Ni wiki ni projets", "Protéger la branche par défaut", "Ruleset : pull requests uniquement, ni force push ni suppression ; squash seul et historique linéaire avec « Squash merge uniquement ».", "Protéger les tags v*", "Ruleset : les tags v* ne peuvent être ni supprimés ni déplacés.", "Copier les rulesets de", "propriétaire/dépôt : ses rulesets remplacent les deux ci-dessus. Vide : les deux ci-dessus.", "Créé, mais certaines étapes ont échoué :", "{step} : {error}", "Commit initial vide", "Réglages de fusion", "Topics", "Ruleset", "Copier les rulesets de : propriétaire/dépôt.",
    "Branches", "{n} de plus de {days} j", "{n} dépôts", "Aucune branche de plus de {days} jours, hors branches par défaut.", "Tout sélectionner", "Supprimer ({n})", "Supprimer {n} branches ? C'est irréversible.", "{n} branches supprimées.", "{n} n'ont pas pu être supprimées :", "Pull request ouverte #{number}", "{n} j", "branche par défaut", "nom invalide", "Branches", "Âge minimal des branches (jours)", "L'onglet Branches liste les branches de vos dépôts, hors branches par défaut, dont le dernier commit est plus ancien. 0 : toutes.",
    "GitHub CLI", "Connecté en tant que {login}.", "gh est introuvable sur l'hôte Home Assistant.", "gh n'est pas connecté : {error}", "Nécessaire à l'onglet Nouveau dépôt et à la suppression des branches. Sur Home Assistant OS, mettez gh dans /config/.gh/bin et connectez-le depuis l'add-on Terminal & SSH : GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Mes dépôts", "Privé", "Fork", "Archivé", "Dernier push",
    "{n} de plus sur GitHub",
    "Désactivé", "Chargement en arrière-plan", "Charge vos dépôts en arrière-plan à cet intervalle (Désactivé : seulement à l’ouverture de l’onglet). Nécessaire aux notifications ci-dessous.", "Une notification pour chaque nouvelle issue, pull request ou release de vos dépôts, lors du chargement en arrière-plan.",
    "Ajouter un dépôt", "propriétaire/dépôt ou adresse GitHub", "Ce n’est pas un nom de dépôt : propriétaire/dépôt ou une adresse github.com.", "Dépôt introuvable (ou privé et illisible avec le compte de l’intégration GitHub).", "{repo} est déjà suivi.", "{repo} suivi.",
    "Masquer les dépôts archivés", "Les dépôts archivés n’apparaissent plus dans Mes dépôts ni dans ses totaux.",
    "Rien à traiter sur vos dépôts",
    "Aucun dépôt d’un autre compte suivi : choisissez une suggestion ou ajoutez-en un ci-dessous.",
    "Mes issues", "Aucune issue ouverte sur vos dépôts.",
  ],
  de: [
    "GitHub", "Repositorys", "Aktivität", "Einstellungen", "GitHub-Integration", "Wird geladen…",
    "Die GitHub-Integration ist noch nicht eingerichtet. Füge sie mit deinem GitHub-Konto hinzu: Dieses Panel verfolgt deine Repositorys über sie.",
    "GitHub-Integration hinzufügen",
    "Die GitHub-Integration ist nicht geladen ({state}): Die verfolgten Repositorys werden angezeigt, zum Verfolgen neuer muss sie geladen sein.",
    "Die GitHub-Integration konnte deine Repositorys nicht auflisten (Verbindung oder GitHub-API-Limit). Versuche es später erneut.",
    "Verfolgt: {followed} · Nicht verfolgt: {offered}", "Repository suchen", "Alle verfolgen ({n})", "Verfolgen", "Nicht mehr verfolgen", "Verfolgt",
    "{repo} nicht mehr verfolgen? Seine Sensoren und deren Verlauf werden aus Home Assistant entfernt.", "Abbrechen",
    "GitHub-Integration wird aktualisiert…", "Verfolgt: {added} · Nicht mehr verfolgt: {removed}",
    "Von der GitHub-Integration nicht angeboten: {names}", "Fehler: {error}", "Kein Repository passt.", "Auf GitHub öffnen",
    "Vorgeschlagene Repositorys", "Namensmuster, durch Kommas getrennt, z. B. home-assistant/*. Leer: alle.",
    "Markierte Repositorys vorschlagen", "Die von dir markierten Repositorys anderer Konten, zum Verfolgen im Tab Repositorys. Deine eigenen sind unter Meine Repositories.",
    "Archivierte Repositorys ignorieren", "Archivierte Repositorys werden nicht vorgeschlagen. Verfolgte bleiben aufgelistet.",
    "Neue Issues melden", "Neue Pull Requests melden", "Neue Releases melden",
    "Eine Home-Assistant-Benachrichtigung für jedes neue Issue oder jeden neuen Pull Request der verfolgten Repositorys.",
    "Speichern", "Gespeichert.",
    "Issues", "Pull Requests", "Aktualisieren", "Kein offenes Issue in den verfolgten Repositorys.", "Kein offener Pull Request in den verfolgten Repositorys.", "Verfolge Repositorys im Tab Repositorys oder Meine Repositories, um hier ihre Issues und Pull Requests zu sehen.", "GitHub konnte nicht abgefragt werden ({error}). Versuche es später erneut.", "Entwurf", "Genehmigt", "Änderungen angefordert", "Review erforderlich", "von {author}", "aktualisiert {when}", "Kommentare: {n}", "Alle Repositorys", "Offen: {n}",
    "Sterne", "Neuestes Release", "Details ein- oder ausblenden",
    "Sortierung", "Verfolgte zuerst", "Name", "Sterne", "Offene Issues", "Offene Pull Requests",
    "Erneut versuchen",
    "Auswahl verfolgen ({n})", "{repo} auswählen",
    "Aktualisierungsintervall (Minuten)", "Wie oft die offenen Issues und Pull Requests von GitHub abgerufen werden.",
    // My pull requests
    "Meine Pull Requests", "Du hast keinen offenen Pull Request.", "Prüfungen bestanden", "Prüfungen fehlgeschlagen", "Prüfungen laufen",
    // Downloads: row counter + page total
    "Downloads", "Downloads insgesamt: {n}",
    "Obere Leiste ausblenden", "Die Titelleiste verschwindet, die Tabs bleiben; der Menüknopf bleibt, wo Home Assistant ihn zeigt.",
    "Verfolgt", "Zu verfolgen", "Nicht gespeicherte Änderungen", "Aktuell", "Benachrichtigungen", "Aktualisierung", "Panel", "Namensmuster", "Andere",
    "Zu erledigen", "Nichts zu erledigen in den verfolgten Repositorys", "+ {n} weitere",
    "Nein", "Für alle", "Für Nicht-Admins",
    "Sterne", "Forks", "Beobachter", "Issues", "Pull Requests", "Gemergte PRs", "Diskussionen", "Downloads", "Neuestes Release", "Neuester Tag", "Letzter Commit", "Neuestes Issue", "Neuester Pull Request", "Neueste Diskussion", "Konto", "Follower", "Folgt", "Öffentliche Repositorys", "Öffentliche Gists",
    "Links kopieren", "Links kopiert",
    "Neues Repository", "Name", "Besitzer", "Leer: dein Konto ({login}). Oder eine Organisation, der du angehörst.", "Beschreibung", "Topics", "Durch Kommas oder Leerzeichen getrennt: Kleinbuchstaben, Ziffern und „-“, höchstens 20.", "Sichtbarkeit", "Öffentlich", "Privat", "Repository erstellen", "Wird erstellt…", "{repo} erstellt.", "GitHub CLI angemeldet", "Ungültiger Name: Buchstaben, Ziffern, „-“, „_“ und „.“, bis zu 100 Zeichen.", "Ungültiger Besitzer: ein GitHub-Benutzer- oder Organisationsname.", "Beschreibung: höchstens 350 Zeichen, in einer Zeile.", "Topics: Kleinbuchstaben, Ziffern und „-“, je bis zu 50 Zeichen, höchstens 20.", "Ungültige Sichtbarkeit.", "Die GitHub CLI (gh) ist auf dem Home-Assistant-Host nicht installiert.", "Die GitHub CLI (gh) ist nicht angemeldet: führe gh auth login auf dem Home-Assistant-Host aus.", "gh konnte das Repository nicht erstellen: {error}",
    "Website", "Optional: die Homepage des Repositorys (https://…).", "Website: eine http(s)-Adresse mit bis zu 255 Zeichen.",
    "Neue Repositorys", "Standardwerte des Tabs Neues Repository; jeder lässt sich dort für ein Repository ändern.", "{name} und {owner} werden durch Name und Besitzer des Repositorys ersetzt.", "Topics für jedes neue Repository (Kommas oder Leerzeichen).", "Schutz", "Standardwerte aus den Einstellungen.", "Leerer erster Commit auf main", "Damit der Branch existiert, bevor er geschützt wird (benötigt git auf dem Host).", "Nur Squash-Merges", "Squash-Commit: Titel und Beschreibung des Pull Requests", "Branches nach dem Merge löschen", "Auto-Merge erlauben", "Kein Wiki und keine Projekte", "Standard-Branch schützen", "Ruleset: nur Pull Requests, kein Force-Push und kein Löschen; nur Squash und lineare Historie bei „Nur Squash-Merges“.", "v*-Tags schützen", "Ruleset: v*-Tags können weder gelöscht noch verschoben werden.", "Rulesets kopieren von", "Besitzer/Repository: seine Rulesets ersetzen die beiden oben. Leer: die beiden oben.", "Erstellt, aber einige Schritte sind fehlgeschlagen:", "{step}: {error}", "Leerer erster Commit", "Merge-Einstellungen", "Topics", "Ruleset", "Rulesets kopieren von: Besitzer/Repository.",
    "Branches", "{n} älter als {days} T.", "{n} Repositorys", "Kein Branch älter als {days} Tage, außer den Standard-Branches.", "Alle angezeigten auswählen", "Löschen ({n})", "{n} Branches löschen? Das lässt sich nicht rückgängig machen.", "{n} Branches gelöscht.", "{n} konnten nicht gelöscht werden:", "Offener Pull Request #{number}", "{n} T.", "Standard-Branch", "ungültiger Name", "Branches", "Mindestalter der Branches (Tage)", "Der Tab Branches listet die Branches deiner Repositorys außer den Standard-Branches, deren letzter Commit älter ist. 0: alle.",
    "GitHub CLI", "Angemeldet als {login}.", "gh wurde auf dem Home-Assistant-Host nicht gefunden.", "gh ist nicht angemeldet: {error}", "Nötig für den Tab Neues Repository und zum Löschen von Branches. Unter Home Assistant OS gh nach /config/.gh/bin legen und im Add-on Terminal & SSH anmelden: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Meine Repositories", "Privat", "Fork", "Archiviert", "Letzter Push",
    "{n} weitere auf GitHub",
    "Aus", "Laden im Hintergrund", "Lädt Ihre Repositories in diesem Intervall im Hintergrund (Aus: nur beim Öffnen des Tabs). Für die Benachrichtigungen unten nötig.", "Eine Benachrichtigung für jedes neue Issue, jeden Pull Request oder jedes Release Ihrer Repositories, beim Laden im Hintergrund.",
    "Repository hinzufügen", "Besitzer/Repository oder GitHub-Adresse", "Kein Repository-Name: Besitzer/Repository oder eine github.com-Adresse.", "Repository nicht gefunden (oder privat und mit dem Konto der GitHub-Integration nicht lesbar).", "{repo} wird bereits verfolgt.", "{repo} wird verfolgt.",
    "Archivierte Repositorys ausblenden", "Archivierte Repositorys erscheinen nicht mehr unter Meine Repositories und in deren Summen.",
    "Nichts zu erledigen in deinen Repositorys",
    "Noch kein Repository eines anderen Kontos verfolgt: wähle einen Vorschlag oder füge unten eines hinzu.",
    "Meine Issues", "Keine offenen Issues in deinen Repositories.",
  ],
  es: [
    "GitHub", "Repositorios", "Actividad", "Ajustes", "Integración GitHub", "Cargando…",
    "La integración GitHub aún no está configurada. Añádela con tu cuenta de GitHub: este panel sigue tus repositorios a través de ella.",
    "Añadir la integración GitHub",
    "La integración GitHub no está cargada ({state}): se listan los repositorios seguidos, seguir otros nuevos requiere que esté cargada.",
    "La integración GitHub no pudo listar tus repositorios (conexión o límite de la API de GitHub). Inténtalo más tarde.",
    "Seguidos: {followed} · No seguidos: {offered}", "Buscar un repositorio", "Seguir todos ({n})", "Seguir", "Dejar de seguir", "Seguido",
    "¿Dejar de seguir {repo}? Sus sensores y su historial se eliminan de Home Assistant.", "Cancelar",
    "Actualizando la integración GitHub…", "Seguidos: {added} · Ya no seguidos: {removed}",
    "No ofrecidos por la integración GitHub: {names}", "Error: {error}", "Ningún repositorio coincide.", "Abrir en GitHub",
    "Repositorios sugeridos", "Patrones de nombre separados por comas, p. ej. home-assistant/*. Vacío: todos.",
    "Sugerir repositorios destacados", "Los repositorios de otras cuentas que marcó con estrella, para seguirlos en la pestaña Repositorios. Los suyos están en Mis repositorios.",
    "Ignorar los repositorios archivados", "Los repositorios archivados no se sugieren. Los seguidos siguen en la lista.",
    "Notificar nuevas issues", "Notificar nuevas pull requests", "Notificar nuevas versiones",
    "Una notificación de Home Assistant por cada nueva issue o pull request de los repositorios seguidos.",
    "Guardar", "Guardado.",
    "Issues", "Pull requests", "Actualizar", "Ninguna issue abierta en los repositorios seguidos.", "Ninguna pull request abierta en los repositorios seguidos.", "Siga repositorios en la pestaña Repositorios o Mis repositorios para ver aquí sus issues y pull requests.", "No se pudo consultar GitHub ({error}). Inténtalo más tarde.", "Borrador", "Aprobada", "Cambios solicitados", "Revisión requerida", "por {author}", "actualizada {when}", "Comentarios: {n}", "Todos los repositorios", "Abiertas: {n}",
    "Estrellas", "Última versión", "Mostrar u ocultar el detalle",
    "Orden", "Seguidos primero", "Nombre", "Estrellas", "Issues abiertas", "Pull requests abiertas",
    "Reintentar",
    "Seguir la selección ({n})", "Seleccionar {repo}",
    "Intervalo de actualización (minutos)", "Con qué frecuencia se obtienen de GitHub las issues y pull requests abiertas.",
    // My pull requests
    "Mis pull requests", "No tienes ninguna pull request abierta.", "Comprobaciones correctas", "Comprobaciones fallidas", "Comprobaciones en curso",
    // Downloads: row counter + page total
    "Descargas", "Descargas totales: {n}",
    "Ocultar la barra superior", "La barra de título desaparece, las pestañas se quedan; el botón de menú sigue donde Home Assistant lo muestra.",
    "Seguidos", "Por seguir", "Cambios sin guardar", "Al día", "Notificaciones", "Actualización", "Panel", "Patrones de nombre", "Otro",
    "Por atender", "Nada por atender en los repositorios seguidos", "+ {n} más",
    "No", "Para todos", "Para no administradores",
    "Estrellas", "Forks", "Observadores", "Issues", "Pull requests", "PR fusionadas", "Discusiones", "Descargas", "Última versión", "Última etiqueta", "Último commit", "Última issue", "Última pull request", "Última discusión", "Cuenta", "Seguidores", "Siguiendo", "Repositorios públicos", "Gists públicos",
    "Copiar los enlaces", "Enlaces copiados",
    "Nuevo repositorio", "Nombre", "Propietario", "Vacío: tu cuenta ({login}). O una organización a la que perteneces.", "Descripción", "Temas", "Separados por comas o espacios: minúsculas, dígitos y «-», 20 como máximo.", "Visibilidad", "Público", "Privado", "Crear el repositorio", "Creando…", "{repo} creado.", "GitHub CLI conectado", "Nombre no válido: letras, dígitos, «-», «_» y «.», hasta 100 caracteres.", "Propietario no válido: un nombre de usuario u organización de GitHub.", "Descripción: 350 caracteres como máximo, en una línea.", "Temas: minúsculas, dígitos y «-», hasta 50 caracteres cada uno, 20 como máximo.", "Visibilidad no válida.", "GitHub CLI (gh) no está instalado en el host de Home Assistant.", "GitHub CLI (gh) no ha iniciado sesión: ejecuta gh auth login en el host de Home Assistant.", "gh no pudo crear el repositorio: {error}",
    "Sitio web", "Opcional: la página principal del repositorio (https://…).", "Sitio web: una dirección http(s) de hasta 255 caracteres.",
    "Repositorios nuevos", "Valores predeterminados de la pestaña Nuevo repositorio; cada uno se cambia allí para un repositorio.", "{name} y {owner} se sustituyen por el nombre y el propietario del repositorio.", "Temas para cada repositorio nuevo (comas o espacios).", "Protecciones", "Valores predeterminados de Ajustes.", "Commit inicial vacío en main", "Para que la rama exista antes de protegerla (requiere git en el host).", "Solo squash merge", "Commit de squash: título y descripción de la pull request", "Eliminar las ramas una vez fusionadas", "Permitir auto-merge", "Sin wiki ni proyectos", "Proteger la rama predeterminada", "Ruleset: solo pull requests, sin force push ni eliminación; solo squash e historial lineal con «Solo squash merge».", "Proteger las etiquetas v*", "Ruleset: las etiquetas v* no se pueden eliminar ni mover.", "Copiar los rulesets de", "propietario/repositorio: sus rulesets sustituyen a los dos anteriores. Vacío: los dos anteriores.", "Creado, pero algunos pasos fallaron:", "{step}: {error}", "Commit inicial vacío", "Ajustes de fusión", "Temas", "Ruleset", "Copiar los rulesets de: propietario/repositorio.",
    "Ramas", "{n} de más de {days} d", "{n} repositorios", "Ninguna rama de más de {days} días, aparte de las ramas predeterminadas.", "Seleccionar todas", "Eliminar ({n})", "¿Eliminar {n} ramas? No se puede deshacer.", "{n} ramas eliminadas.", "{n} no se pudieron eliminar:", "Pull request abierta #{number}", "{n} d", "rama predeterminada", "nombre no válido", "Ramas", "Antigüedad mínima de las ramas (días)", "La pestaña Ramas lista las ramas de tus repositorios, aparte de las predeterminadas, cuyo último commit es más antiguo. 0: todas.",
    "GitHub CLI", "Sesión iniciada como {login}.", "No se encuentra gh en el host de Home Assistant.", "gh no ha iniciado sesión: {error}", "Necesario para la pestaña Nuevo repositorio y para eliminar ramas. En Home Assistant OS, coloca gh en /config/.gh/bin e inicia sesión desde el complemento Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Mis repositorios", "Privado", "Fork", "Archivado", "Último push",
    "{n} más en GitHub",
    "Desactivado", "Carga en segundo plano", "Carga sus repositorios en segundo plano con este intervalo (Desactivado: solo al abrir la pestaña). Necesario para las notificaciones de abajo.", "Una notificación por cada nueva issue, pull request o versión de sus repositorios, en la carga en segundo plano.",
    "Añadir un repositorio", "propietario/repositorio o dirección de GitHub", "No es un nombre de repositorio: propietario/repositorio o una dirección github.com.", "Repositorio no encontrado (o privado e ilegible con la cuenta de la integración GitHub).", "{repo} ya se sigue.", "{repo} seguido.",
    "Ocultar los repositorios archivados", "Los repositorios archivados no aparecen en Mis repositorios ni en sus totales.",
    "Nada pendiente en sus repositorios",
    "Aún no se sigue ningún repositorio de otra cuenta: elija una sugerencia o añada uno abajo.",
    "Mis issues", "No hay issues abiertas en tus repositorios.",
  ],
  sr: [
    "GitHub", "Репозиторијуми", "Активност", "Подешавања", "Интеграција GitHub", "Учитавање…",
    "Интеграција GitHub још није подешена. Додајте је са својим GitHub налогом: овај панел прати ваше репозиторијуме преко ње.",
    "Додај интеграцију GitHub",
    "Интеграција GitHub није учитана ({state}): праћени репозиторијуми су наведени, за праћење нових мора бити учитана.",
    "Интеграција GitHub није могла да наведе ваше репозиторијуме (веза или ограничење GitHub API-ја). Покушајте касније.",
    "Праћени: {followed} · Непраћени: {offered}", "Претражи репозиторијум", "Прати све ({n})", "Прати", "Престани да пратиш", "Праћен",
    "Престати да пратите {repo}? Његови сензори и њихова историја се уклањају из Home Assistant-а.", "Откажи",
    "Ажурирање интеграције GitHub…", "Праћени: {added} · Више се не прате: {removed}",
    "Интеграција GitHub их не нуди: {names}", "Грешка: {error}", "Ниједан репозиторијум не одговара.", "Отвори на GitHub-у",
    "Предложена спремишта", "Шаблони имена раздвојени зарезима, нпр. home-assistant/*. Празно: сва.",
    "Предлажи спремишта са звездицом", "Спремишта других налога која сте означили звездицом, за праћење у картици Спремишта. Ваша су у Моја спремишта.",
    "Занемари архивиране репозиторијуме", "Архивирана спремишта се не предлажу. Праћена остају на списку.",
    "Обавести о новим проблемима", "Обавести о новим pull захтевима", "Обавести о новим издањима",
    "Обавештење у Home Assistant-у за сваки нови проблем или pull захтев праћених репозиторијума.",
    "Сачувај", "Сачувано.",
    "Проблеми", "Pull захтеви", "Освежи", "Нема отворених проблема у праћеним репозиторијумима.", "Нема отворених pull захтева у праћеним репозиторијумима.", "Пратите спремишта у картици Спремишта или Моја спремишта да бисте овде видели њихове проблеме и pull захтеве.", "GitHub није могао да се упита ({error}). Покушајте касније.", "Нацрт", "Одобрен", "Тражене измене", "Потребан преглед", "аутор {author}", "ажурирано {when}", "Коментари: {n}", "Сви репозиторијуми", "Отворено: {n}",
    "Звездице", "Најновије издање", "Прикажи или сакриј детаље",
    "Редослед", "Прво праћени", "Име", "Звездице", "Отворени проблеми", "Отворени pull захтеви",
    "Покушај поново",
    "Прати изабране ({n})", "Изабери {repo}",
    "Интервал освежавања (минути)", "Колико често се отворени проблеми и pull захтеви преузимају са GitHub-а.",
    // My pull requests
    "Моји pull захтеви", "Немате отворених pull захтева.", "Провере успешне", "Провере неуспешне", "Провере у току",
    // Downloads: row counter + page total
    "Преузимања", "Укупно преузимања: {n}",
    "Сакриј горњу траку", "Трака наслова нестаје, картице остају; дугме менија остаје где га Home Assistant приказује.",
    "Праћени", "За праћење", "Несачуване измене", "Ажурно", "Обавештења", "Освежавање", "Панел", "Обрасци имена", "Друго",
    "За обраду", "Ништа за обраду у праћеним репозиторијумима", "+ још {n}",
    "Не", "За све", "За кориснике који нису администратори",
    "Звездице", "Форкови", "Посматрачи", "Проблеми", "Pull захтеви", "Спојени PR", "Дискусије", "Преузимања", "Најновије издање", "Најновија ознака", "Последњи комит", "Последњи проблем", "Последњи pull захтев", "Последња дискусија", "Налог", "Пратиоци", "Прати", "Јавни репозиторијуми", "Јавни гистови",
    "Копирај везе", "Везе су копиране",
    "Нови репозиторијум", "Назив", "Власник", "Празно: ваш налог ({login}). Или организација којој припадате.", "Опис", "Теме", "Одвојене зарезима или размацима: мала слова, цифре и „-”, највише 20.", "Видљивост", "Јавно", "Приватно", "Направи репозиторијум", "Прављење…", "{repo} је направљен.", "GitHub CLI је пријављен", "Неважећи назив: слова, цифре, „-”, „_” и „.”, до 100 знакова.", "Неважећи власник: име GitHub корисника или организације.", "Опис: највише 350 знакова, у једном реду.", "Теме: мала слова, цифре и „-”, до 50 знакова свака, највише 20.", "Неважећа видљивост.", "GitHub CLI (gh) није инсталиран на Home Assistant хосту.", "GitHub CLI (gh) није пријављен: покрените gh auth login на Home Assistant хосту.", "gh није могао да направи репозиторијум: {error}",
    "Веб-сајт", "Опционо: почетна страница репозиторијума (https://…).", "Веб-сајт: http(s) адреса до 255 знакова.",
    "Нови репозиторијуми", "Подразумеване вредности картице Нови репозиторијум; свака се тамо мења за репозиторијум.", "{name} и {owner} се замењују називом и власником репозиторијума.", "Теме за сваки нови репозиторијум (зарези или размаци).", "Заштите", "Подразумеване вредности из Подешавања.", "Почетни празан commit на main", "Да грана постоји пре заштите (потребан git на хосту).", "Само squash merge", "Squash commit: наслов и опис pull request-а", "Брисање грана након спајања", "Дозволи auto-merge", "Без викија и пројеката", "Заштити подразумевану грану", "Ruleset: само pull request-ови, без force push-а и брисања; само squash и линеарна историја уз „Само squash merge”.", "Заштити v* ознаке", "Ruleset: v* ознаке не могу да се бришу ни померају.", "Копирај rulesets из", "власник/репозиторијум: његови rulesets замењују два горња. Празно: два горња.", "Направљен, али неки кораци нису успели:", "{step}: {error}", "Почетни празан commit", "Подешавања спајања", "Теме", "Ruleset", "Копирај rulesets из: власник/репозиторијум.",
    "Гране", "{n} старијих од {days} д", "{n} репозиторијума", "Нема грана старијих од {days} дана, осим подразумеваних.", "Изабери све", "Обриши ({n})", "Обрисати {n} грана? Ово се не може поништити.", "Обрисано грана: {n}.", "Није могло да се обрише: {n}:", "Отворен pull request #{number}", "{n} д", "подразумевана грана", "неважећи назив", "Гране", "Минимална старост грана (дани)", "Картица Гране приказује гране ваших репозиторијума, осим подразумеваних, чији је последњи commit старији. 0: све.",
    "GitHub CLI", "Пријављен као {login}.", "gh није пронађен на Home Assistant хосту.", "gh није пријављен: {error}", "Потребан за картицу Нови репозиторијум и брисање грана. На Home Assistant OS ставите gh у /config/.gh/bin и пријавите га из додатка Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Моја спремишта", "Приватно", "Форк", "Архивирано", "Последњи push",
    "Још {n} на GitHub-у",
    "Искључено", "Учитавање у позадини", "Учитава ваша спремишта у позадини у овом интервалу (Искључено: само при отварању картице). Потребно за обавештења испод.", "Обавештење за сваки нови проблем, pull захтев или издање ваших спремишта, при учитавању у позадини.",
    "Додај спремиште", "власник/спремиште или GitHub адреса", "Није име спремишта: власник/спремиште или github.com адреса.", "Спремиште није пронађено (или је приватно и нечитљиво налогом GitHub интеграције).", "{repo} се већ прати.", "{repo} се прати.",
    "Сакриј архивирана спремишта", "Архивирана спремишта се не приказују у Моја спремишта ни у збировима.",
    "Ништа за решавање у вашим спремиштима",
    "Још не пратите ниједно спремиште другог налога: изаберите предлог или додајте једно испод.",
    "Моји проблеми", "Нема отворених проблема у вашим репозиторијумима.",
  ],
  "sr-Latn": [
    "GitHub", "Repozitorijumi", "Aktivnost", "Podešavanja", "Integracija GitHub", "Učitavanje…",
    "Integracija GitHub još nije podešena. Dodajte je sa svojim GitHub nalogom: ovaj panel prati vaše repozitorijume preko nje.",
    "Dodaj integraciju GitHub",
    "Integracija GitHub nije učitana ({state}): praćeni repozitorijumi su navedeni, za praćenje novih mora biti učitana.",
    "Integracija GitHub nije mogla da navede vaše repozitorijume (veza ili ograničenje GitHub API-ja). Pokušajte kasnije.",
    "Praćeni: {followed} · Nepraćeni: {offered}", "Pretraži repozitorijum", "Prati sve ({n})", "Prati", "Prestani da pratiš", "Praćen",
    "Prestati da pratite {repo}? Njegovi senzori i njihova istorija se uklanjaju iz Home Assistant-a.", "Otkaži",
    "Ažuriranje integracije GitHub…", "Praćeni: {added} · Više se ne prate: {removed}",
    "Integracija GitHub ih ne nudi: {names}", "Greška: {error}", "Nijedan repozitorijum ne odgovara.", "Otvori na GitHub-u",
    "Predložena spremišta", "Šabloni imena razdvojeni zarezima, npr. home-assistant/*. Prazno: sva.",
    "Predlaži spremišta sa zvezdicom", "Spremišta drugih naloga koja ste označili zvezdicom, za praćenje u kartici Spremišta. Vaša su u Moja spremišta.",
    "Zanemari arhivirane repozitorijume", "Arhivirana spremišta se ne predlažu. Praćena ostaju na spisku.",
    "Obavesti o novim problemima", "Obavesti o novim pull zahtevima", "Obavesti o novim izdanjima",
    "Obaveštenje u Home Assistant-u za svaki novi problem ili pull zahtev praćenih repozitorijuma.",
    "Sačuvaj", "Sačuvano.",
    "Problemi", "Pull zahtevi", "Osveži", "Nema otvorenih problema u praćenim repozitorijumima.", "Nema otvorenih pull zahteva u praćenim repozitorijumima.", "Pratite spremišta u kartici Spremišta ili Moja spremišta da biste ovde videli njihove probleme i pull zahteve.", "GitHub nije mogao da se upita ({error}). Pokušajte kasnije.", "Nacrt", "Odobren", "Tražene izmene", "Potreban pregled", "autor {author}", "ažurirano {when}", "Komentari: {n}", "Svi repozitorijumi", "Otvoreno: {n}",
    "Zvezdice", "Najnovije izdanje", "Prikaži ili sakrij detalje",
    "Redosled", "Prvo praćeni", "Ime", "Zvezdice", "Otvoreni problemi", "Otvoreni pull zahtevi",
    "Pokušaj ponovo",
    "Prati izabrane ({n})", "Izaberi {repo}",
    "Interval osvežavanja (minuti)", "Koliko često se otvoreni problemi i pull zahtevi preuzimaju sa GitHub-a.",
    // My pull requests
    "Moji pull zahtevi", "Nemate otvorenih pull zahteva.", "Provere uspešne", "Provere neuspešne", "Provere u toku",
    // Downloads: row counter + page total
    "Preuzimanja", "Ukupno preuzimanja: {n}",
    "Sakrij gornju traku", "Traka naslova nestaje, kartice ostaju; dugme menija ostaje gde ga Home Assistant prikazuje.",
    "Praćeni", "Za praćenje", "Nesačuvane izmene", "Ažurno", "Obaveštenja", "Osvežavanje", "Panel", "Obrasci imena", "Drugo",
    "Za obradu", "Ništa za obradu u praćenim repozitorijumima", "+ još {n}",
    "Ne", "Za sve", "Za korisnike koji nisu administratori",
    "Zvezdice", "Forkovi", "Posmatrači", "Problemi", "Pull zahtevi", "Spojeni PR", "Diskusije", "Preuzimanja", "Najnovije izdanje", "Najnovija oznaka", "Poslednji komit", "Poslednji problem", "Poslednji pull zahtev", "Poslednja diskusija", "Nalog", "Pratioci", "Prati", "Javni repozitorijumi", "Javni gistovi",
    "Kopiraj veze", "Veze su kopirane",
    "Novi repozitorijum", "Naziv", "Vlasnik", "Prazno: vaš nalog ({login}). Ili organizacija kojoj pripadate.", "Opis", "Teme", "Odvojene zarezima ili razmacima: mala slova, cifre i „-”, najviše 20.", "Vidljivost", "Javno", "Privatno", "Napravi repozitorijum", "Pravljenje…", "{repo} je napravljen.", "GitHub CLI je prijavljen", "Nevažeći naziv: slova, cifre, „-”, „_” i „.”, do 100 znakova.", "Nevažeći vlasnik: ime GitHub korisnika ili organizacije.", "Opis: najviše 350 znakova, u jednom redu.", "Teme: mala slova, cifre i „-”, do 50 znakova svaka, najviše 20.", "Nevažeća vidljivost.", "GitHub CLI (gh) nije instaliran na Home Assistant hostu.", "GitHub CLI (gh) nije prijavljen: pokrenite gh auth login na Home Assistant hostu.", "gh nije mogao da napravi repozitorijum: {error}",
    "Veb-sajt", "Opciono: početna stranica repozitorijuma (https://…).", "Veb-sajt: http(s) adresa do 255 znakova.",
    "Novi repozitorijumi", "Podrazumevane vrednosti kartice Novi repozitorijum; svaka se tamo menja za repozitorijum.", "{name} i {owner} se zamenjuju nazivom i vlasnikom repozitorijuma.", "Teme za svaki novi repozitorijum (zarezi ili razmaci).", "Zaštite", "Podrazumevane vrednosti iz Podešavanja.", "Početni prazan commit na main", "Da grana postoji pre zaštite (potreban git na hostu).", "Samo squash merge", "Squash commit: naslov i opis pull request-a", "Brisanje grana nakon spajanja", "Dozvoli auto-merge", "Bez vikija i projekata", "Zaštiti podrazumevanu granu", "Ruleset: samo pull request-ovi, bez force push-a i brisanja; samo squash i linearna istorija uz „Samo squash merge”.", "Zaštiti v* oznake", "Ruleset: v* oznake ne mogu da se brišu ni pomeraju.", "Kopiraj rulesets iz", "vlasnik/repozitorijum: njegovi rulesets zamenjuju dva gornja. Prazno: dva gornja.", "Napravljen, ali neki koraci nisu uspeli:", "{step}: {error}", "Početni prazan commit", "Podešavanja spajanja", "Teme", "Ruleset", "Kopiraj rulesets iz: vlasnik/repozitorijum.",
    "Grane", "{n} starijih od {days} d", "{n} repozitorijuma", "Nema grana starijih od {days} dana, osim podrazumevanih.", "Izaberi sve", "Obriši ({n})", "Obrisati {n} grana? Ovo se ne može poništiti.", "Obrisano grana: {n}.", "Nije moglo da se obriše: {n}:", "Otvoren pull request #{number}", "{n} d", "podrazumevana grana", "nevažeći naziv", "Grane", "Minimalna starost grana (dani)", "Kartica Grane prikazuje grane vaših repozitorijuma, osim podrazumevanih, čiji je poslednji commit stariji. 0: sve.",
    "GitHub CLI", "Prijavljen kao {login}.", "gh nije pronađen na Home Assistant hostu.", "gh nije prijavljen: {error}", "Potreban za karticu Novi repozitorijum i brisanje grana. Na Home Assistant OS stavite gh u /config/.gh/bin i prijavite ga iz dodatka Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Moja spremišta", "Privatno", "Fork", "Arhivirano", "Poslednji push",
    "Još {n} na GitHub-u",
    "Isključeno", "Učitavanje u pozadini", "Učitava vaša spremišta u pozadini u ovom intervalu (Isključeno: samo pri otvaranju kartice). Potrebno za obaveštenja ispod.", "Obaveštenje za svaki novi problem, pull zahtev ili izdanje vaših spremišta, pri učitavanju u pozadini.",
    "Dodaj spremište", "vlasnik/spremište ili GitHub adresa", "Nije ime spremišta: vlasnik/spremište ili github.com adresa.", "Spremište nije pronađeno (ili je privatno i nečitljivo nalogom GitHub integracije).", "{repo} se već prati.", "{repo} se prati.",
    "Sakrij arhivirana spremišta", "Arhivirana spremišta se ne prikazuju u Moja spremišta ni u zbirovima.",
    "Ništa za rešavanje u vašim spremištima",
    "Još ne pratite nijedno spremište drugog naloga: izaberite predlog ili dodajte jedno ispod.",
    "Moji problemi", "Nema otvorenih problema u vašim repozitorijumima.",
  ],
  it: [
    "GitHub", "Repository", "Attività", "Impostazioni", "Integrazione GitHub", "Caricamento…",
    "L’integrazione GitHub non è ancora configurata. Aggiungila con il tuo account GitHub: questo pannello segue i tuoi repository tramite essa.",
    "Aggiungi l’integrazione GitHub",
    "L’integrazione GitHub non è caricata ({state}): i repository seguiti sono elencati, seguirne di nuovi richiede che sia caricata.",
    "L’integrazione GitHub non ha potuto elencare i tuoi repository (connessione o limite dell’API GitHub). Riprova più tardi.",
    "Seguiti: {followed} · Non seguiti: {offered}", "Cerca un repository", "Segui tutti ({n})", "Segui", "Smetti di seguire", "Seguito",
    "Smettere di seguire {repo}? I suoi sensori e la loro cronologia vengono rimossi da Home Assistant.", "Annulla",
    "Aggiornamento dell’integrazione GitHub…", "Seguiti: {added} · Non più seguiti: {removed}",
    "Non offerti dall’integrazione GitHub: {names}", "Errore: {error}", "Nessun repository corrisponde.", "Apri su GitHub",
    "Repository suggeriti", "Modelli di nome separati da virgole, ad es. home-assistant/*. Vuoto: tutti.",
    "Suggerisci i repository preferiti", "I repository di altri account che hai messo tra i preferiti, da seguire nella scheda Repository. I tuoi sono in I miei repository.",
    "Ignora i repository archiviati", "I repository archiviati non vengono suggeriti. Quelli seguiti restano in elenco.",
    "Notifica nuove issue", "Notifica nuove pull request", "Notifica nuove release",
    "Una notifica di Home Assistant per ogni nuova issue o pull request dei repository seguiti.",
    "Salva", "Salvato.",
    "Issue", "Pull request", "Aggiorna", "Nessuna issue aperta nei repository seguiti.", "Nessuna pull request aperta nei repository seguiti.", "Segui dei repository nella scheda Repository o I miei repository per vedere qui le loro issue e pull request.", "Impossibile interrogare GitHub ({error}). Riprova più tardi.", "Bozza", "Approvata", "Modifiche richieste", "Revisione richiesta", "di {author}", "aggiornata {when}", "Commenti: {n}", "Tutti i repository", "Aperte: {n}",
    "Stelle", "Ultima release", "Mostra o nascondi i dettagli",
    "Ordinamento", "Prima i seguiti", "Nome", "Stelle", "Issue aperte", "Pull request aperte",
    "Riprova",
    "Segui la selezione ({n})", "Seleziona {repo}",
    "Intervallo di aggiornamento (minuti)", "Con quale frequenza le issue e le pull request aperte vengono recuperate da GitHub.",
    // My pull requests
    "Le mie pull request", "Non hai nessuna pull request aperta.", "Controlli superati", "Controlli falliti", "Controlli in corso",
    // Downloads: row counter + page total
    "Download", "Download totali: {n}",
    "Nascondi la barra superiore", "La barra del titolo sparisce, le schede restano; il pulsante del menu resta dove Home Assistant lo mostra.",
    "Seguiti", "Da seguire", "Modifiche non salvate", "Aggiornato", "Notifiche", "Aggiornamento", "Pannello", "Modelli di nome", "Altro",
    "Da gestire", "Niente da gestire nei repository seguiti", "+ altri {n}",
    "No", "Per tutti", "Per i non amministratori",
    "Stelle", "Fork", "Osservatori", "Issue", "Pull request", "PR unite", "Discussioni", "Download", "Ultima release", "Ultimo tag", "Ultimo commit", "Ultima issue", "Ultima pull request", "Ultima discussione", "Account", "Follower", "Seguiti", "Repository pubblici", "Gist pubblici",
    "Copia i link", "Link copiati",
    "Nuovo repository", "Nome", "Proprietario", "Vuoto: il tuo account ({login}). Oppure un'organizzazione di cui fai parte.", "Descrizione", "Topic", "Separati da virgole o spazi: minuscole, cifre e «-», al massimo 20.", "Visibilità", "Pubblico", "Privato", "Crea il repository", "Creazione…", "{repo} creato.", "GitHub CLI connessa", "Nome non valido: lettere, cifre, «-», «_» e «.», fino a 100 caratteri.", "Proprietario non valido: un nome utente od organizzazione GitHub.", "Descrizione: al massimo 350 caratteri, su una riga.", "Topic: minuscole, cifre e «-», fino a 50 caratteri ciascuno, al massimo 20.", "Visibilità non valida.", "La GitHub CLI (gh) non è installata sull'host di Home Assistant.", "La GitHub CLI (gh) non ha effettuato l'accesso: esegui gh auth login sull'host di Home Assistant.", "gh non è riuscito a creare il repository: {error}",
    "Sito web", "Facoltativo: la homepage del repository (https://…).", "Sito web: un indirizzo http(s) di massimo 255 caratteri.",
    "Nuovi repository", "Valori predefiniti della scheda Nuovo repository; ognuno si modifica lì per un repository.", "{name} e {owner} sono sostituiti dal nome e dal proprietario del repository.", "Topic dati a ogni nuovo repository (virgole o spazi).", "Protezioni", "Valori predefiniti delle Impostazioni.", "Commit iniziale vuoto su main", "Perché il branch esista prima di essere protetto (richiede git sull'host).", "Solo squash merge", "Commit di squash: titolo e descrizione della pull request", "Elimina i branch dopo il merge", "Consenti l'auto-merge", "Niente wiki né progetti", "Proteggi il branch predefinito", "Ruleset: solo pull request, niente force push né eliminazione; solo squash e cronologia lineare con «Solo squash merge».", "Proteggi i tag v*", "Ruleset: i tag v* non possono essere né eliminati né spostati.", "Copia i ruleset di", "proprietario/repository: i suoi ruleset sostituiscono i due sopra. Vuoto: i due sopra.", "Creato, ma alcuni passaggi non sono riusciti:", "{step}: {error}", "Commit iniziale vuoto", "Impostazioni di merge", "Topic", "Ruleset", "Copia i ruleset di: proprietario/repository.",
    "Branch", "{n} più vecchi di {days} g", "{n} repository", "Nessun branch più vecchio di {days} giorni, a parte i branch predefiniti.", "Seleziona tutti", "Elimina ({n})", "Eliminare {n} branch? Non si può annullare.", "{n} branch eliminati.", "{n} non è stato possibile eliminarli:", "Pull request aperta #{number}", "{n} g", "branch predefinito", "nome non valido", "Branch", "Età minima dei branch (giorni)", "La scheda Branch elenca i branch dei tuoi repository, a parte quelli predefiniti, il cui ultimo commit è più vecchio. 0: tutti.",
    "GitHub CLI", "Accesso come {login}.", "gh non trovato sull'host di Home Assistant.", "gh non ha effettuato l'accesso: {error}", "Serve alla scheda Nuovo repository e per eliminare i branch. Su Home Assistant OS, metti gh in /config/.gh/bin ed effettua l'accesso dall'add-on Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "I miei repository", "Privato", "Fork", "Archiviato", "Ultimo push",
    "Altri {n} su GitHub",
    "Disattivato", "Caricamento in background", "Carica i tuoi repository in background con questo intervallo (Disattivato: solo all’apertura della scheda). Necessario per le notifiche qui sotto.", "Una notifica per ogni nuova issue, pull request o release dei tuoi repository, dal caricamento in background.",
    "Aggiungi un repository", "proprietario/repository o indirizzo GitHub", "Non è un nome di repository: proprietario/repository o un indirizzo github.com.", "Repository non trovato (o privato e non leggibile con l’account dell’integrazione GitHub).", "{repo} è già seguito.", "{repo} seguito.",
    "Nascondi i repository archiviati", "I repository archiviati non compaiono più in I miei repository né nei suoi totali.",
    "Niente da gestire nei tuoi repository",
    "Nessun repository di un altro account seguito: scegli un suggerimento o aggiungine uno qui sotto.",
    "Le mie issue", "Nessuna issue aperta nei tuoi repository.",
  ],
  nl: [
    "GitHub", "Repositories", "Activiteit", "Instellingen", "GitHub-integratie", "Laden…",
    "De GitHub-integratie is nog niet ingesteld. Voeg haar toe met je GitHub-account: dit paneel volgt je repositories via haar.",
    "GitHub-integratie toevoegen",
    "De GitHub-integratie is niet geladen ({state}): de gevolgde repositories worden getoond, nieuwe volgen kan pas als ze geladen is.",
    "De GitHub-integratie kon je repositories niet ophalen (verbinding of GitHub-API-limiet). Probeer het later opnieuw.",
    "Gevolgd: {followed} · Niet gevolgd: {offered}", "Repository zoeken", "Alles volgen ({n})", "Volgen", "Niet meer volgen", "Gevolgd",
    "{repo} niet meer volgen? De sensoren en hun geschiedenis worden uit Home Assistant verwijderd.", "Annuleren",
    "GitHub-integratie bijwerken…", "Gevolgd: {added} · Niet meer gevolgd: {removed}",
    "Niet aangeboden door de GitHub-integratie: {names}", "Fout: {error}", "Geen repository komt overeen.", "Openen op GitHub",
    "Voorgestelde repositories", "Naampatronen gescheiden door komma's, bijv. home-assistant/*. Leeg: alle.",
    "Repositories met ster voorstellen", "De repositories van andere accounts waaraan je een ster gaf, om te volgen in het tabblad Repositories. Die van jou staan in Mijn repositories.",
    "Gearchiveerde repositories negeren", "Gearchiveerde repositories worden niet voorgesteld. Gevolgde blijven in de lijst.",
    "Nieuwe issues melden", "Nieuwe pull requests melden", "Nieuwe releases melden",
    "Een Home Assistant-melding voor elke nieuwe issue of pull request van de gevolgde repositories.",
    "Opslaan", "Opgeslagen.",
    "Issues", "Pull requests", "Vernieuwen", "Geen open issue in de gevolgde repositories.", "Geen open pull request in de gevolgde repositories.", "Volg repositories in het tabblad Repositories of Mijn repositories om hier hun issues en pull requests te zien.", "GitHub kon niet worden bevraagd ({error}). Probeer het later opnieuw.", "Concept", "Goedgekeurd", "Wijzigingen gevraagd", "Review vereist", "door {author}", "bijgewerkt {when}", "Reacties: {n}", "Alle repositories", "Open: {n}",
    "Sterren", "Nieuwste release", "Details tonen of verbergen",
    "Sortering", "Gevolgde eerst", "Naam", "Sterren", "Open issues", "Open pull requests",
    "Opnieuw proberen",
    "Selectie volgen ({n})", "{repo} selecteren",
    "Vernieuwingsinterval (minuten)", "Hoe vaak de open issues en pull requests van GitHub worden opgehaald.",
    // My pull requests
    "Mijn pull requests", "Je hebt geen open pull request.", "Controles geslaagd", "Controles mislukt", "Controles bezig",
    // Downloads: row counter + page total
    "Downloads", "Totaal aantal downloads: {n}",
    "Bovenste balk verbergen", "De titelbalk verdwijnt, de tabbladen blijven; de menuknop blijft waar Home Assistant hem toont.",
    "Gevolgd", "Te volgen", "Niet-opgeslagen wijzigingen", "Bijgewerkt", "Meldingen", "Vernieuwen", "Paneel", "Naampatronen", "Anders",
    "Af te handelen", "Niets af te handelen in de gevolgde repositories", "+ {n} meer",
    "Nee", "Voor iedereen", "Voor niet-beheerders",
    "Sterren", "Forks", "Kijkers", "Issues", "Pull requests", "Samengevoegde PR’s", "Discussies", "Downloads", "Nieuwste release", "Nieuwste tag", "Laatste commit", "Nieuwste issue", "Nieuwste pull request", "Nieuwste discussie", "Account", "Volgers", "Volgend", "Openbare repositories", "Openbare gists",
    "Links kopiëren", "Links gekopieerd",
    "Nieuwe repository", "Naam", "Eigenaar", "Leeg: je account ({login}). Of een organisatie waar je lid van bent.", "Beschrijving", "Topics", "Gescheiden door komma's of spaties: kleine letters, cijfers en '-', maximaal 20.", "Zichtbaarheid", "Openbaar", "Privé", "Repository aanmaken", "Aanmaken…", "{repo} aangemaakt.", "GitHub CLI aangemeld", "Ongeldige naam: letters, cijfers, '-', '_' en '.', tot 100 tekens.", "Ongeldige eigenaar: een GitHub-gebruikers- of organisatienaam.", "Beschrijving: maximaal 350 tekens, op één regel.", "Topics: kleine letters, cijfers en '-', elk tot 50 tekens, maximaal 20.", "Ongeldige zichtbaarheid.", "De GitHub CLI (gh) is niet geïnstalleerd op de Home Assistant-host.", "De GitHub CLI (gh) is niet aangemeld: voer gh auth login uit op de Home Assistant-host.", "gh kon de repository niet aanmaken: {error}",
    "Website", "Optioneel: de homepage van de repository (https://…).", "Website: een http(s)-adres van maximaal 255 tekens.",
    "Nieuwe repository's", "Standaardwaarden van het tabblad Nieuwe repository; elk is daar per repository aan te passen.", "{name} en {owner} worden vervangen door de naam en eigenaar van de repository.", "Topics voor elke nieuwe repository (komma's of spaties).", "Beveiligingen", "Standaardwaarden uit Instellingen.", "Lege eerste commit op main", "Zodat de branch bestaat voordat hij beveiligd wordt (vereist git op de host).", "Alleen squash-merges", "Squash-commit: titel en beschrijving van de pull request", "Branches na de merge verwijderen", "Auto-merge toestaan", "Geen wiki en geen projecten", "Standaardbranch beveiligen", "Ruleset: alleen pull requests, geen force push of verwijderen; alleen squash en lineaire geschiedenis bij 'Alleen squash-merges'.", "v*-tags beveiligen", "Ruleset: v*-tags kunnen niet worden verwijderd of verplaatst.", "Rulesets kopiëren van", "eigenaar/repository: de rulesets ervan vervangen de twee hierboven. Leeg: de twee hierboven.", "Aangemaakt, maar sommige stappen zijn mislukt:", "{step}: {error}", "Lege eerste commit", "Merge-instellingen", "Topics", "Ruleset", "Rulesets kopiëren van: eigenaar/repository.",
    "Branches", "{n} ouder dan {days} d", "{n} repository's", "Geen branch ouder dan {days} dagen, behalve de standaardbranches.", "Alle getoonde selecteren", "Verwijderen ({n})", "{n} branches verwijderen? Dit kan niet ongedaan worden gemaakt.", "{n} branches verwijderd.", "{n} konden niet worden verwijderd:", "Open pull request #{number}", "{n} d", "standaardbranch", "ongeldige naam", "Branches", "Minimale leeftijd van de branches (dagen)", "Het tabblad Branches toont de branches van je repository's, behalve de standaardbranches, waarvan de laatste commit ouder is. 0: alle.",
    "GitHub CLI", "Aangemeld als {login}.", "gh niet gevonden op de Home Assistant-host.", "gh is niet aangemeld: {error}", "Nodig voor het tabblad Nieuwe repository en om branches te verwijderen. Zet op Home Assistant OS gh in /config/.gh/bin en meld het aan vanuit de add-on Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Mijn repositories", "Privé", "Fork", "Gearchiveerd", "Laatste push",
    "Nog {n} op GitHub",
    "Uit", "Laden op de achtergrond", "Laadt je repositories op de achtergrond met dit interval (Uit: alleen bij het openen van het tabblad). Nodig voor de meldingen hieronder.", "Een melding voor elke nieuwe issue, pull request of release van je repositories, bij het laden op de achtergrond.",
    "Repository toevoegen", "eigenaar/repository of GitHub-adres", "Geen repositorynaam: eigenaar/repository of een github.com-adres.", "Repository niet gevonden (of privé en niet leesbaar met het account van de GitHub-integratie).", "{repo} wordt al gevolgd.", "{repo} gevolgd.",
    "Gearchiveerde repositories verbergen", "Gearchiveerde repositories verschijnen niet meer in Mijn repositories en de totalen.",
    "Niets te doen in je repositories",
    "Nog geen repository van een ander account gevolgd: kies een suggestie of voeg er hieronder een toe.",
    "Mijn issues", "Geen open issues in je repositories.",
  ],
  pt: [
    "GitHub", "Repositórios", "Atividade", "Definições", "Integração GitHub", "A carregar…",
    "A integração GitHub ainda não está configurada. Adicione-a com a sua conta GitHub: este painel segue os seus repositórios através dela.",
    "Adicionar a integração GitHub",
    "A integração GitHub não está carregada ({state}): os repositórios seguidos são listados, seguir novos exige que esteja carregada.",
    "A integração GitHub não conseguiu listar os seus repositórios (ligação ou limite da API do GitHub). Tente mais tarde.",
    "Seguidos: {followed} · Não seguidos: {offered}", "Procurar um repositório", "Seguir todos ({n})", "Seguir", "Deixar de seguir", "Seguido",
    "Deixar de seguir {repo}? Os seus sensores e o respetivo histórico são removidos do Home Assistant.", "Cancelar",
    "A atualizar a integração GitHub…", "Seguidos: {added} · Já não seguidos: {removed}",
    "Não propostos pela integração GitHub: {names}", "Erro: {error}", "Nenhum repositório corresponde.", "Abrir no GitHub",
    "Repositórios sugeridos", "Padrões de nome separados por vírgulas, p. ex. home-assistant/*. Vazio: todos.",
    "Sugerir repositórios com estrela", "Os repositórios de outras contas a que deu estrela, para seguir no separador Repositórios. Os seus estão em Os meus repositórios.",
    "Ignorar os repositórios arquivados", "Os repositórios arquivados não são sugeridos. Os seguidos continuam na lista.",
    "Notificar novas issues", "Notificar novos pull requests", "Notificar novas versões",
    "Uma notificação do Home Assistant para cada nova issue ou pull request dos repositórios seguidos.",
    "Guardar", "Guardado.",
    "Issues", "Pull requests", "Atualizar", "Nenhuma issue em aberto nos repositórios seguidos.", "Nenhum pull request em aberto nos repositórios seguidos.", "Siga repositórios no separador Repositórios ou Os meus repositórios para ver aqui as issues e pull requests.", "Não foi possível consultar o GitHub ({error}). Tente mais tarde.", "Rascunho", "Aprovado", "Alterações pedidas", "Revisão necessária", "por {author}", "atualizado {when}", "Comentários: {n}", "Todos os repositórios", "Em aberto: {n}",
    "Estrelas", "Versão mais recente", "Mostrar ou ocultar o detalhe",
    "Ordenação", "Seguidos primeiro", "Nome", "Estrelas", "Issues em aberto", "Pull requests em aberto",
    "Tentar novamente",
    "Seguir a seleção ({n})", "Selecionar {repo}",
    "Intervalo de atualização (minutos)", "Com que frequência as issues e pull requests em aberto são obtidas do GitHub.",
    // My pull requests
    "Os meus pull requests", "Não tem nenhum pull request em aberto.", "Verificações aprovadas", "Verificações falhadas", "Verificações em curso",
    // Downloads: row counter + page total
    "Transferências", "Total de transferências: {n}",
    "Ocultar a barra superior", "A barra de título desaparece, os separadores ficam; o botão de menu fica onde o Home Assistant o mostra.",
    "Seguidos", "Por seguir", "Alterações não guardadas", "Atualizado", "Notificações", "Atualização", "Painel", "Padrões de nome", "Outro",
    "Por tratar", "Nada por tratar nos repositórios seguidos", "+ {n} mais",
    "Não", "Para todos", "Para não administradores",
    "Estrelas", "Forks", "Observadores", "Issues", "Pull requests", "PR integrados", "Discussões", "Transferências", "Versão mais recente", "Etiqueta mais recente", "Último commit", "Issue mais recente", "Pull request mais recente", "Discussão mais recente", "Conta", "Seguidores", "A seguir", "Repositórios públicos", "Gists públicos",
    "Copiar as ligações", "Ligações copiadas",
    "Novo repositório", "Nome", "Proprietário", "Vazio: a sua conta ({login}). Ou uma organização de que é membro.", "Descrição", "Tópicos", "Separados por vírgulas ou espaços: minúsculas, algarismos e «-», no máximo 20.", "Visibilidade", "Público", "Privado", "Criar o repositório", "A criar…", "{repo} criado.", "GitHub CLI com sessão iniciada", "Nome inválido: letras, algarismos, «-», «_» e «.», até 100 caracteres.", "Proprietário inválido: um nome de utilizador ou organização do GitHub.", "Descrição: no máximo 350 caracteres, numa linha.", "Tópicos: minúsculas, algarismos e «-», até 50 caracteres cada, no máximo 20.", "Visibilidade inválida.", "O GitHub CLI (gh) não está instalado no anfitrião do Home Assistant.", "O GitHub CLI (gh) não tem sessão iniciada: execute gh auth login no anfitrião do Home Assistant.", "O gh não conseguiu criar o repositório: {error}",
    "Website", "Opcional: a página inicial do repositório (https://…).", "Website: um endereço http(s) com até 255 caracteres.",
    "Novos repositórios", "Valores predefinidos do separador Novo repositório; cada um altera-se aí para um repositório.", "{name} e {owner} são substituídos pelo nome e proprietário do repositório.", "Tópicos dados a cada novo repositório (vírgulas ou espaços).", "Proteções", "Valores predefinidos das Definições.", "Commit inicial vazio em main", "Para que o ramo exista antes de ser protegido (requer git no anfitrião).", "Apenas squash merge", "Commit de squash: título e descrição do pull request", "Eliminar os ramos após a fusão", "Permitir auto-merge", "Sem wiki nem projetos", "Proteger o ramo predefinido", "Ruleset: apenas pull requests, sem force push nem eliminação; apenas squash e histórico linear com «Apenas squash merge».", "Proteger as etiquetas v*", "Ruleset: as etiquetas v* não podem ser eliminadas nem movidas.", "Copiar os rulesets de", "proprietário/repositório: os seus rulesets substituem os dois acima. Vazio: os dois acima.", "Criado, mas alguns passos falharam:", "{step}: {error}", "Commit inicial vazio", "Definições de fusão", "Tópicos", "Ruleset", "Copiar os rulesets de: proprietário/repositório.",
    "Ramos", "{n} com mais de {days} d", "{n} repositórios", "Nenhum ramo com mais de {days} dias, além dos ramos predefinidos.", "Selecionar todos", "Eliminar ({n})", "Eliminar {n} ramos? Não é possível anular.", "{n} ramos eliminados.", "{n} não puderam ser eliminados:", "Pull request aberto #{number}", "{n} d", "ramo predefinido", "nome inválido", "Ramos", "Idade mínima dos ramos (dias)", "O separador Ramos lista os ramos dos seus repositórios, além dos predefinidos, cujo último commit é mais antigo. 0: todos.",
    "GitHub CLI", "Sessão iniciada como {login}.", "O gh não foi encontrado no anfitrião do Home Assistant.", "O gh não tem sessão iniciada: {error}", "Necessário para o separador Novo repositório e para eliminar ramos. No Home Assistant OS, coloque o gh em /config/.gh/bin e inicie sessão a partir do add-on Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Os meus repositórios", "Privado", "Fork", "Arquivado", "Último push",
    "Mais {n} no GitHub",
    "Desligado", "Carregamento em segundo plano", "Carrega os seus repositórios em segundo plano com este intervalo (Desligado: só ao abrir o separador). Necessário para as notificações abaixo.", "Uma notificação por cada nova issue, pull request ou versão dos seus repositórios, no carregamento em segundo plano.",
    "Adicionar um repositório", "proprietário/repositório ou endereço GitHub", "Não é um nome de repositório: proprietário/repositório ou um endereço github.com.", "Repositório não encontrado (ou privado e ilegível com a conta da integração GitHub).", "{repo} já é seguido.", "{repo} seguido.",
    "Ocultar os repositórios arquivados", "Os repositórios arquivados deixam de aparecer em Os meus repositórios e nos seus totais.",
    "Nada a tratar nos seus repositórios",
    "Ainda não segue nenhum repositório de outra conta: escolha uma sugestão ou adicione um abaixo.",
    "As minhas issues", "Nenhuma issue aberta nos seus repositórios.",
  ],
  pl: [
    "GitHub", "Repozytoria", "Aktywność", "Ustawienia", "Integracja GitHub", "Ładowanie…",
    "Integracja GitHub nie jest jeszcze skonfigurowana. Dodaj ją z kontem GitHub: ten panel śledzi repozytoria za jej pośrednictwem.",
    "Dodaj integrację GitHub",
    "Integracja GitHub nie jest załadowana ({state}): śledzone repozytoria są wyświetlane, śledzenie nowych wymaga jej załadowania.",
    "Integracja GitHub nie mogła pobrać listy repozytoriów (połączenie lub limit API GitHub). Spróbuj później.",
    "Śledzone: {followed} · Nieśledzone: {offered}", "Szukaj repozytorium", "Śledź wszystkie ({n})", "Śledź", "Przestań śledzić", "Śledzone",
    "Przestać śledzić {repo}? Jego czujniki i ich historia zostaną usunięte z Home Assistant.", "Anuluj",
    "Aktualizowanie integracji GitHub…", "Śledzone: {added} · Już nieśledzone: {removed}",
    "Nieoferowane przez integrację GitHub: {names}", "Błąd: {error}", "Brak pasujących repozytoriów.", "Otwórz w GitHub",
    "Sugerowane repozytoria", "Wzorce nazw rozdzielone przecinkami, np. home-assistant/*. Puste: wszystkie.",
    "Sugeruj repozytoria z gwiazdką", "Repozytoria innych kont oznaczone przez Ciebie gwiazdką, do obserwowania w karcie Repozytoria. Twoje są w Moje repozytoria.",
    "Pomijaj zarchiwizowane repozytoria", "Zarchiwizowane repozytoria nie są sugerowane. Obserwowane pozostają na liście.",
    "Powiadamiaj o nowych zgłoszeniach", "Powiadamiaj o nowych pull requestach", "Powiadamiaj o nowych wydaniach",
    "Powiadomienie Home Assistant o każdym nowym zgłoszeniu lub pull requeście śledzonych repozytoriów.",
    "Zapisz", "Zapisano.",
    "Zgłoszenia", "Pull requesty", "Odśwież", "Brak otwartych zgłoszeń w śledzonych repozytoriach.", "Brak otwartych pull requestów w śledzonych repozytoriach.", "Obserwuj repozytoria w karcie Repozytoria lub Moje repozytoria, aby zobaczyć tu ich zgłoszenia i pull requesty.", "Nie udało się odpytać GitHub ({error}). Spróbuj później.", "Szkic", "Zatwierdzony", "Wymagane zmiany", "Wymagana recenzja", "autor: {author}", "zaktualizowano {when}", "Komentarze: {n}", "Wszystkie repozytoria", "Otwarte: {n}",
    "Gwiazdki", "Najnowsze wydanie", "Pokaż lub ukryj szczegóły",
    "Sortowanie", "Najpierw śledzone", "Nazwa", "Gwiazdki", "Otwarte zgłoszenia", "Otwarte pull requesty",
    "Spróbuj ponownie",
    "Obserwuj zaznaczone ({n})", "Zaznacz {repo}",
    "Interwał odświeżania (minuty)", "Jak często otwarte zgłoszenia i pull requesty są pobierane z GitHub.",
    // My pull requests
    "Moje pull requesty", "Nie masz żadnego otwartego pull requesta.", "Testy zaliczone", "Testy nieudane", "Testy w toku",
    // Downloads: row counter + page total
    "Pobrania", "Łączna liczba pobrań: {n}",
    "Ukryj górny pasek", "Pasek tytułu znika, karty zostają; przycisk menu zostaje tam, gdzie pokazuje go Home Assistant.",
    "Obserwowane", "Do obserwowania", "Niezapisane zmiany", "Aktualne", "Powiadomienia", "Odświeżanie", "Panel", "Wzorce nazw", "Inne",
    "Do obsłużenia", "Nic do obsłużenia w obserwowanych repozytoriach", "+ {n} więcej",
    "Nie", "Dla wszystkich", "Dla nie-administratorów",
    "Gwiazdki", "Forki", "Obserwatorzy", "Zgłoszenia", "Pull requesty", "Scalone PR", "Dyskusje", "Pobrania", "Najnowsze wydanie", "Najnowszy tag", "Ostatni commit", "Najnowsze zgłoszenie", "Najnowszy pull request", "Najnowsza dyskusja", "Konto", "Obserwujący", "Obserwowani", "Publiczne repozytoria", "Publiczne gisty",
    "Kopiuj linki", "Skopiowano linki",
    "Nowe repozytorium", "Nazwa", "Właściciel", "Puste: twoje konto ({login}). Lub organizacja, do której należysz.", "Opis", "Tematy", "Oddzielone przecinkami lub spacjami: małe litery, cyfry i „-”, najwyżej 20.", "Widoczność", "Publiczne", "Prywatne", "Utwórz repozytorium", "Tworzenie…", "Utworzono {repo}.", "GitHub CLI zalogowane", "Nieprawidłowa nazwa: litery, cyfry, „-”, „_” i „.”, do 100 znaków.", "Nieprawidłowy właściciel: nazwa użytkownika lub organizacji GitHub.", "Opis: najwyżej 350 znaków, w jednym wierszu.", "Tematy: małe litery, cyfry i „-”, do 50 znaków każdy, najwyżej 20.", "Nieprawidłowa widoczność.", "GitHub CLI (gh) nie jest zainstalowane na hoście Home Assistant.", "GitHub CLI (gh) nie jest zalogowane: uruchom gh auth login na hoście Home Assistant.", "gh nie mógł utworzyć repozytorium: {error}",
    "Strona WWW", "Opcjonalnie: strona główna repozytorium (https://…).", "Strona WWW: adres http(s) do 255 znaków.",
    "Nowe repozytoria", "Wartości domyślne karty Nowe repozytorium; każdą można tam zmienić dla repozytorium.", "{name} i {owner} są zastępowane nazwą i właścicielem repozytorium.", "Tematy nadawane każdemu nowemu repozytorium (przecinki lub spacje).", "Zabezpieczenia", "Wartości domyślne z Ustawień.", "Pusty pierwszy commit na main", "Aby gałąź istniała przed zabezpieczeniem (wymaga git na hoście).", "Tylko squash merge", "Commit squash: tytuł i opis pull requesta", "Usuwaj gałęzie po scaleniu", "Zezwól na auto-merge", "Bez wiki i projektów", "Chroń gałąź domyślną", "Ruleset: tylko pull requesty, bez force push i usuwania; tylko squash i liniowa historia przy „Tylko squash merge”.", "Chroń tagi v*", "Ruleset: tagów v* nie można usuwać ani przesuwać.", "Kopiuj rulesety z", "właściciel/repozytorium: jego rulesety zastępują dwa powyższe. Puste: dwa powyższe.", "Utworzono, ale niektóre kroki się nie powiodły:", "{step}: {error}", "Pusty pierwszy commit", "Ustawienia scalania", "Tematy", "Ruleset", "Kopiuj rulesety z: właściciel/repozytorium.",
    "Gałęzie", "{n} starszych niż {days} d.", "{n} repozytoriów", "Brak gałęzi starszych niż {days} dni, poza domyślnymi.", "Zaznacz wszystkie", "Usuń ({n})", "Usunąć {n} gałęzi? Tego nie można cofnąć.", "Usunięto gałęzie: {n}.", "Nie udało się usunąć: {n}:", "Otwarty pull request #{number}", "{n} d.", "gałąź domyślna", "nieprawidłowa nazwa", "Gałęzie", "Minimalny wiek gałęzi (dni)", "Karta Gałęzie pokazuje gałęzie twoich repozytoriów, poza domyślnymi, których ostatni commit jest starszy. 0: wszystkie.",
    "GitHub CLI", "Zalogowano jako {login}.", "Nie znaleziono gh na hoście Home Assistant.", "gh nie jest zalogowane: {error}", "Potrzebne dla karty Nowe repozytorium i do usuwania gałęzi. W Home Assistant OS umieść gh w /config/.gh/bin i zaloguj z dodatku Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Moje repozytoria", "Prywatne", "Fork", "Zarchiwizowane", "Ostatni push",
    "{n} więcej na GitHubie",
    "Wyłączone", "Pobieranie w tle", "Pobiera Twoje repozytoria w tle w tym odstępie (Wyłączone: tylko po otwarciu karty). Potrzebne do powiadomień poniżej.", "Powiadomienie o każdym nowym zgłoszeniu, pull requeście lub wydaniu Twoich repozytoriów, z pobierania w tle.",
    "Dodaj repozytorium", "właściciel/repozytorium lub adres GitHub", "To nie jest nazwa repozytorium: właściciel/repozytorium lub adres github.com.", "Nie znaleziono repozytorium (lub jest prywatne i nieczytelne dla konta integracji GitHub).", "{repo} jest już obserwowane.", "{repo} obserwowane.",
    "Ukryj zarchiwizowane repozytoria", "Zarchiwizowane repozytoria nie pojawiają się w Moje repozytoria ani w sumach.",
    "Nic do zrobienia w Twoich repozytoriach",
    "Nie obserwujesz jeszcze repozytorium innego konta: wybierz sugestię lub dodaj je poniżej.",
    "Moje zgłoszenia", "Brak otwartych zgłoszeń w Twoich repozytoriach.",
  ],
  ro: [
    "GitHub", "Depozite", "Activitate", "Setări", "Integrarea GitHub", "Se încarcă…",
    "Integrarea GitHub nu este încă configurată. Adaug-o cu contul tău GitHub: acest panou urmărește depozitele tale prin ea.",
    "Adaugă integrarea GitHub",
    "Integrarea GitHub nu este încărcată ({state}): depozitele urmărite sunt listate, urmărirea altora noi necesită să fie încărcată.",
    "Integrarea GitHub nu a putut lista depozitele tale (conexiune sau limita API GitHub). Încearcă mai târziu.",
    "Urmărite: {followed} · Neurmărite: {offered}", "Caută un depozit", "Urmărește tot ({n})", "Urmărește", "Nu mai urmări", "Urmărit",
    "Nu mai urmărești {repo}? Senzorii lui și istoricul lor sunt eliminați din Home Assistant.", "Anulează",
    "Se actualizează integrarea GitHub…", "Urmărite: {added} · Nu mai sunt urmărite: {removed}",
    "Neoferite de integrarea GitHub: {names}", "Eroare: {error}", "Niciun depozit nu corespunde.", "Deschide pe GitHub",
    "Depozite sugerate", "Modele de nume separate prin virgulă, de ex. home-assistant/*. Gol: toate.",
    "Sugerează depozitele cu stea", "Depozitele altor conturi marcate de dvs. cu stea, de urmărit în fila Depozite. Ale dvs. sunt în Depozitele mele.",
    "Ignoră depozitele arhivate", "Depozitele arhivate nu sunt sugerate. Cele urmărite rămân în listă.",
    "Notifică issue-urile noi", "Notifică pull request-urile noi", "Notifică versiunile noi",
    "O notificare Home Assistant pentru fiecare issue sau pull request nou al depozitelor urmărite.",
    "Salvează", "Salvat.",
    "Issue-uri", "Pull request-uri", "Reîmprospătează", "Niciun issue deschis în depozitele urmărite.", "Niciun pull request deschis în depozitele urmărite.", "Urmăriți depozite în fila Depozite sau Depozitele mele pentru a vedea aici issue-urile și pull request-urile lor.", "GitHub nu a putut fi interogat ({error}). Încearcă mai târziu.", "Ciornă", "Aprobat", "Modificări solicitate", "Revizuire necesară", "de {author}", "actualizat {when}", "Comentarii: {n}", "Toate depozitele", "Deschise: {n}",
    "Stele", "Cea mai recentă versiune", "Afișează sau ascunde detaliile",
    "Sortare", "Mai întâi cele urmărite", "Nume", "Stele", "Issue-uri deschise", "Pull request-uri deschise",
    "Reîncearcă",
    "Urmărește selecția ({n})", "Selectează {repo}",
    "Interval de actualizare (minute)", "Cât de des sunt preluate de la GitHub issue-urile și pull request-urile deschise.",
    // My pull requests
    "Pull request-urile mele", "Nu ai niciun pull request deschis.", "Verificări reușite", "Verificări eșuate", "Verificări în curs",
    // Downloads: row counter + page total
    "Descărcări", "Total descărcări: {n}",
    "Ascunde bara de sus", "Bara de titlu dispare, filele rămân; butonul de meniu rămâne acolo unde îl afișează Home Assistant.",
    "Urmărite", "De urmărit", "Modificări nesalvate", "La zi", "Notificări", "Reîmprospătare", "Panou", "Modele de nume", "Altul",
    "De rezolvat", "Nimic de rezolvat în depozitele urmărite", "+ încă {n}",
    "Nu", "Pentru toți", "Pentru non-administratori",
    "Stele", "Fork-uri", "Observatori", "Issue-uri", "Pull request-uri", "PR-uri îmbinate", "Discuții", "Descărcări", "Cea mai recentă versiune", "Cea mai recentă etichetă", "Ultimul commit", "Cel mai recent issue", "Cel mai recent pull request", "Cea mai recentă discuție", "Cont", "Urmăritori", "Urmăriți", "Depozite publice", "Gist-uri publice",
    "Copiază linkurile", "Linkuri copiate",
    "Depozit nou", "Nume", "Proprietar", "Gol: contul dvs. ({login}). Sau o organizație din care faceți parte.", "Descriere", "Subiecte", "Separate prin virgule sau spații: litere mici, cifre și „-”, cel mult 20.", "Vizibilitate", "Public", "Privat", "Creează depozitul", "Se creează…", "{repo} a fost creat.", "GitHub CLI conectat", "Nume nevalid: litere, cifre, „-”, „_” și „.”, până la 100 de caractere.", "Proprietar nevalid: un nume de utilizator sau de organizație GitHub.", "Descriere: cel mult 350 de caractere, pe un rând.", "Subiecte: litere mici, cifre și „-”, până la 50 de caractere fiecare, cel mult 20.", "Vizibilitate nevalidă.", "GitHub CLI (gh) nu este instalat pe gazda Home Assistant.", "GitHub CLI (gh) nu este conectat: rulați gh auth login pe gazda Home Assistant.", "gh nu a putut crea depozitul: {error}",
    "Site web", "Opțional: pagina principală a depozitului (https://…).", "Site web: o adresă http(s) de până la 255 de caractere.",
    "Depozite noi", "Valorile implicite ale filei Depozit nou; fiecare se poate schimba acolo pentru un depozit.", "{name} și {owner} sunt înlocuite cu numele și proprietarul depozitului.", "Subiecte date fiecărui depozit nou (virgule sau spații).", "Protecții", "Valori implicite din Setări.", "Commit inițial gol pe main", "Ca ramura să existe înainte de a fi protejată (necesită git pe gazdă).", "Doar squash merge", "Commit de squash: titlul și descrierea pull request-ului", "Șterge ramurile după îmbinare", "Permite auto-merge", "Fără wiki și fără proiecte", "Protejează ramura implicită", "Ruleset: doar pull request-uri, fără force push sau ștergere; doar squash și istoric liniar cu „Doar squash merge”.", "Protejează etichetele v*", "Ruleset: etichetele v* nu pot fi nici șterse, nici mutate.", "Copiază rulesets din", "proprietar/depozit: rulesets-urile lui le înlocuiesc pe cele două de mai sus. Gol: cele două de mai sus.", "Creat, dar unii pași au eșuat:", "{step}: {error}", "Commit inițial gol", "Setări de îmbinare", "Subiecte", "Ruleset", "Copiază rulesets din: proprietar/depozit.",
    "Ramuri", "{n} mai vechi de {days} z", "{n} depozite", "Nicio ramură mai veche de {days} zile, în afara celor implicite.", "Selectează tot", "Șterge ({n})", "Ștergi {n} ramuri? Acțiunea este ireversibilă.", "{n} ramuri șterse.", "{n} nu au putut fi șterse:", "Pull request deschis #{number}", "{n} z", "ramură implicită", "nume nevalid", "Ramuri", "Vechimea minimă a ramurilor (zile)", "Fila Ramuri listează ramurile depozitelor dvs., în afara celor implicite, al căror ultim commit este mai vechi. 0: toate.",
    "GitHub CLI", "Conectat ca {login}.", "gh nu a fost găsit pe gazda Home Assistant.", "gh nu este conectat: {error}", "Necesar pentru fila Depozit nou și pentru ștergerea ramurilor. Pe Home Assistant OS, puneți gh în /config/.gh/bin și conectați-l din add-on-ul Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Depozitele mele", "Privat", "Fork", "Arhivat", "Ultimul push",
    "Încă {n} pe GitHub",
    "Dezactivat", "Încărcare în fundal", "Încarcă depozitele dvs. în fundal la acest interval (Dezactivat: doar la deschiderea filei). Necesar pentru notificările de mai jos.", "O notificare pentru fiecare issue, pull request sau versiune nouă a depozitelor dvs., la încărcarea în fundal.",
    "Adaugă un depozit", "proprietar/depozit sau adresă GitHub", "Nu este un nume de depozit: proprietar/depozit sau o adresă github.com.", "Depozit negăsit (sau privat și ilizibil cu contul integrării GitHub).", "{repo} este deja urmărit.", "{repo} urmărit.",
    "Ascunde depozitele arhivate", "Depozitele arhivate nu mai apar în Depozitele mele și nici în totaluri.",
    "Nimic de rezolvat în depozitele dvs.",
    "Niciun depozit al altui cont urmărit încă: alegeți o sugestie sau adăugați unul mai jos.",
    "Issue-urile mele", "Niciun issue deschis în depozitele tale.",
  ],
  da: [
    "GitHub", "Repositories", "Aktivitet", "Indstillinger", "GitHub-integration", "Indlæser…",
    "GitHub-integrationen er endnu ikke sat op. Tilføj den med din GitHub-konto: dette panel følger dine repositories gennem den.",
    "Tilføj GitHub-integrationen",
    "GitHub-integrationen er ikke indlæst ({state}): de fulgte repositories vises, at følge nye kræver at den er indlæst.",
    "GitHub-integrationen kunne ikke vise dine repositories (forbindelse eller GitHub API-grænse). Prøv igen senere.",
    "Fulgt: {followed} · Ikke fulgt: {offered}", "Søg efter et repository", "Følg alle ({n})", "Følg", "Stop med at følge", "Fulgt",
    "Stop med at følge {repo}? Dets sensorer og deres historik fjernes fra Home Assistant.", "Annuller",
    "Opdaterer GitHub-integrationen…", "Fulgt: {added} · Ikke længere fulgt: {removed}",
    "Ikke tilbudt af GitHub-integrationen: {names}", "Fejl: {error}", "Intet repository matcher.", "Åbn på GitHub",
    "Foreslåede repositories", "Navnemønstre adskilt af kommaer, f.eks. home-assistant/*. Tom: alle.",
    "Foreslå repositories med stjerne", "Andre kontoers repositories, som du har givet en stjerne, til at følge under fanen Repositories. Dine egne er under Mine repositories.",
    "Ignorer arkiverede repositories", "Arkiverede repositories foreslås ikke. Fulgte forbliver på listen.",
    "Giv besked om nye issues", "Giv besked om nye pull requests", "Giv besked om nye udgivelser",
    "En Home Assistant-meddelelse for hver ny issue eller pull request i de fulgte repositories.",
    "Gem", "Gemt.",
    "Issues", "Pull requests", "Opdater", "Ingen åbne issues i de fulgte repositories.", "Ingen åbne pull requests i de fulgte repositories.", "Følg repositories under fanen Repositories eller Mine repositories for at se deres issues og pull requests her.", "GitHub kunne ikke forespørges ({error}). Prøv igen senere.", "Kladde", "Godkendt", "Ændringer ønsket", "Gennemgang påkrævet", "af {author}", "opdateret {when}", "Kommentarer: {n}", "Alle repositories", "Åbne: {n}",
    "Stjerner", "Seneste udgivelse", "Vis eller skjul detaljer",
    "Sortering", "Fulgte først", "Navn", "Stjerner", "Åbne issues", "Åbne pull requests",
    "Prøv igen",
    "Følg valgte ({n})", "Vælg {repo}",
    "Opdateringsinterval (minutter)", "Hvor ofte de åbne issues og pull requests hentes fra GitHub.",
    // My pull requests
    "Mine pull requests", "Du har ingen åbne pull requests.", "Tjek bestået", "Tjek mislykkedes", "Tjek i gang",
    // Downloads: row counter + page total
    "Downloads", "Downloads i alt: {n}",
    "Skjul den øverste bjælke", "Titellinjen forsvinder, fanerne bliver; menuknappen bliver, hvor Home Assistant viser den.",
    "Fulgt", "At følge", "Ikke-gemte ændringer", "Opdateret", "Notifikationer", "Opdatering", "Panel", "Navnemønstre", "Andet",
    "Skal håndteres", "Intet at håndtere i de fulgte repositories", "+ {n} mere",
    "Nej", "For alle", "For ikke-administratorer",
    "Stjerner", "Forks", "Overvågere", "Issues", "Pull requests", "Flettede PR’er", "Diskussioner", "Downloads", "Seneste udgivelse", "Seneste tag", "Seneste commit", "Seneste issue", "Seneste pull request", "Seneste diskussion", "Konto", "Følgere", "Følger", "Offentlige repositories", "Offentlige gists",
    "Kopiér links", "Links kopieret",
    "Nyt repository", "Navn", "Ejer", "Tom: din konto ({login}). Eller en organisation, du er medlem af.", "Beskrivelse", "Emner", "Adskilt af kommaer eller mellemrum: små bogstaver, cifre og '-', højst 20.", "Synlighed", "Offentlig", "Privat", "Opret repository", "Opretter…", "{repo} oprettet.", "GitHub CLI logget ind", "Ugyldigt navn: bogstaver, cifre, '-', '_' og '.', op til 100 tegn.", "Ugyldig ejer: et GitHub-bruger- eller organisationsnavn.", "Beskrivelse: højst 350 tegn, på én linje.", "Emner: små bogstaver, cifre og '-', op til 50 tegn hver, højst 20.", "Ugyldig synlighed.", "GitHub CLI (gh) er ikke installeret på Home Assistant-værten.", "GitHub CLI (gh) er ikke logget ind: kør gh auth login på Home Assistant-værten.", "gh kunne ikke oprette repository: {error}",
    "Websted", "Valgfrit: repositoryets hjemmeside (https://…).", "Websted: en http(s)-adresse på op til 255 tegn.",
    "Nye repositories", "Standardværdier for fanen Nyt repository; hver kan ændres der for et repository.", "{name} og {owner} erstattes af repositoryets navn og ejer.", "Emner til hvert nyt repository (kommaer eller mellemrum).", "Beskyttelser", "Standardværdier fra Indstillinger.", "Tomt første commit på main", "Så grenen findes, før den beskyttes (kræver git på værten).", "Kun squash-merges", "Squash-commit: pull requestens titel og beskrivelse", "Slet grene efter merge", "Tillad auto-merge", "Ingen wiki og ingen projekter", "Beskyt standardgrenen", "Ruleset: kun pull requests, ingen force push eller sletning; kun squash og lineær historik med »Kun squash-merges«.", "Beskyt v*-tags", "Ruleset: v*-tags kan hverken slettes eller flyttes.", "Kopiér rulesets fra", "ejer/repository: dets rulesets erstatter de to ovenfor. Tom: de to ovenfor.", "Oprettet, men nogle trin mislykkedes:", "{step}: {error}", "Tomt første commit", "Merge-indstillinger", "Emner", "Ruleset", "Kopiér rulesets fra: ejer/repository.",
    "Grene", "{n} ældre end {days} d", "{n} repositories", "Ingen gren ældre end {days} dage, bortset fra standardgrenene.", "Vælg alle viste", "Slet ({n})", "Slet {n} grene? Det kan ikke fortrydes.", "{n} grene slettet.", "{n} kunne ikke slettes:", "Åben pull request #{number}", "{n} d", "standardgren", "ugyldigt navn", "Grene", "Mindste alder for grene (dage)", "Fanen Grene viser grenene i dine repositories, bortset fra standardgrenene, hvis seneste commit er ældre. 0: alle.",
    "GitHub CLI", "Logget ind som {login}.", "gh blev ikke fundet på Home Assistant-værten.", "gh er ikke logget ind: {error}", "Kræves af fanen Nyt repository og til at slette grene. På Home Assistant OS: læg gh i /config/.gh/bin og log ind fra tilføjelsen Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Mine repositories", "Privat", "Fork", "Arkiveret", "Seneste push",
    "{n} mere på GitHub",
    "Fra", "Hentning i baggrunden", "Henter dine repositories i baggrunden med dette interval (Fra: kun når fanen åbnes). Kræves af notifikationerne nedenfor.", "En notifikation for hver ny issue, pull request eller udgivelse i dine repositories, fra hentningen i baggrunden.",
    "Tilføj et repository", "ejer/repository eller GitHub-adresse", "Ikke et repository-navn: ejer/repository eller en github.com-adresse.", "Repository ikke fundet (eller privat og ulæseligt med GitHub-integrationens konto).", "{repo} følges allerede.", "{repo} følges.",
    "Skjul arkiverede repositories", "Arkiverede repositories vises ikke længere under Mine repositories og i totalerne.",
    "Intet at håndtere i dine repositories",
    "Intet repository fra en anden konto følges endnu: vælg et forslag, eller tilføj et nedenfor.",
    "Mine issues", "Ingen åbne issues i dine repositories.",
  ],
  sv: [
    "GitHub", "Repon", "Aktivitet", "Inställningar", "GitHub-integration", "Laddar…",
    "GitHub-integrationen är inte konfigurerad än. Lägg till den med ditt GitHub-konto: den här panelen följer dina repon genom den.",
    "Lägg till GitHub-integrationen",
    "GitHub-integrationen är inte laddad ({state}): följda repon visas, att följa nya kräver att den är laddad.",
    "GitHub-integrationen kunde inte lista dina repon (anslutning eller GitHub API-gräns). Försök igen senare.",
    "Följda: {followed} · Inte följda: {offered}", "Sök ett repo", "Följ alla ({n})", "Följ", "Sluta följa", "Följs",
    "Sluta följa {repo}? Dess sensorer och deras historik tas bort från Home Assistant.", "Avbryt",
    "Uppdaterar GitHub-integrationen…", "Följda: {added} · Följs inte längre: {removed}",
    "Erbjuds inte av GitHub-integrationen: {names}", "Fel: {error}", "Inget repo matchar.", "Öppna på GitHub",
    "Föreslagna repositorier", "Namnmönster åtskilda med kommatecken, t.ex. home-assistant/*. Tomt: alla.",
    "Föreslå stjärnmärkta repositorier", "Andra kontons repositorier som du stjärnmärkt, att följa under fliken Repositorier. Dina egna finns under Mina repositorier.",
    "Ignorera arkiverade repon", "Arkiverade repositorier föreslås inte. Följda ligger kvar i listan.",
    "Meddela nya ärenden", "Meddela nya pull requests", "Meddela nya versioner",
    "En Home Assistant-avisering för varje nytt ärende eller ny pull request i de följda repona.",
    "Spara", "Sparat.",
    "Ärenden", "Pull requests", "Uppdatera", "Inga öppna ärenden i de följda repona.", "Inga öppna pull requests i de följda repona.", "Följ repositorier under fliken Repositorier eller Mina repositorier för att se deras ärenden och pull requests här.", "GitHub kunde inte frågas ({error}). Försök igen senare.", "Utkast", "Godkänd", "Ändringar begärda", "Granskning krävs", "av {author}", "uppdaterad {when}", "Kommentarer: {n}", "Alla repon", "Öppna: {n}",
    "Stjärnor", "Senaste release", "Visa eller dölj detaljer",
    "Sortering", "Följda först", "Namn", "Stjärnor", "Öppna ärenden", "Öppna pull requests",
    "Försök igen",
    "Följ valda ({n})", "Välj {repo}",
    "Uppdateringsintervall (minuter)", "Hur ofta öppna ärenden och pull requests hämtas från GitHub.",
    // My pull requests
    "Mina pull requests", "Du har inga öppna pull requests.", "Kontroller godkända", "Kontroller misslyckades", "Kontroller pågår",
    // Downloads: row counter + page total
    "Nedladdningar", "Totalt antal nedladdningar: {n}",
    "Dölj det övre fältet", "Namnlisten försvinner, flikarna stannar; menyknappen stannar där Home Assistant visar den.",
    "Följda", "Att följa", "Osparade ändringar", "Uppdaterad", "Aviseringar", "Uppdatering", "Panel", "Namnmönster", "Annat",
    "Att hantera", "Inget att hantera i de följda förråden", "+ {n} till",
    "Nej", "För alla", "För icke-administratörer",
    "Stjärnor", "Forks", "Bevakare", "Ärenden", "Pull requests", "Sammanfogade PR", "Diskussioner", "Nedladdningar", "Senaste release", "Senaste tagg", "Senaste commit", "Senaste ärende", "Senaste pull request", "Senaste diskussion", "Konto", "Följare", "Följer", "Publika repon", "Publika gists",
    "Kopiera länkarna", "Länkarna kopierade",
    "Nytt repository", "Namn", "Ägare", "Tomt: ditt konto ({login}). Eller en organisation du tillhör.", "Beskrivning", "Ämnen", "Separerade med kommatecken eller mellanslag: små bokstäver, siffror och '-', högst 20.", "Synlighet", "Offentlig", "Privat", "Skapa repository", "Skapar…", "{repo} skapat.", "GitHub CLI inloggad", "Ogiltigt namn: bokstäver, siffror, '-', '_' och '.', upp till 100 tecken.", "Ogiltig ägare: ett GitHub-användar- eller organisationsnamn.", "Beskrivning: högst 350 tecken, på en rad.", "Ämnen: små bokstäver, siffror och '-', upp till 50 tecken vardera, högst 20.", "Ogiltig synlighet.", "GitHub CLI (gh) är inte installerat på Home Assistant-värden.", "GitHub CLI (gh) är inte inloggat: kör gh auth login på Home Assistant-värden.", "gh kunde inte skapa repository: {error}",
    "Webbplats", "Valfritt: repositoryts startsida (https://…).", "Webbplats: en http(s)-adress på upp till 255 tecken.",
    "Nya repositoryn", "Standardvärden för fliken Nytt repository; vart och ett kan ändras där för ett repository.", "{name} och {owner} ersätts med repositoryts namn och ägare.", "Ämnen för varje nytt repository (kommatecken eller mellanslag).", "Skydd", "Standardvärden från Inställningar.", "Tom första commit på main", "Så att grenen finns innan den skyddas (kräver git på värden).", "Endast squash-merges", "Squash-commit: pull requestens titel och beskrivning", "Ta bort grenar efter merge", "Tillåt auto-merge", "Ingen wiki och inga projekt", "Skydda standardgrenen", "Ruleset: endast pull requests, ingen force push eller borttagning; endast squash och linjär historik med ”Endast squash-merges”.", "Skydda v*-taggar", "Ruleset: v*-taggar kan varken tas bort eller flyttas.", "Kopiera rulesets från", "ägare/repository: dess rulesets ersätter de två ovan. Tomt: de två ovan.", "Skapat, men några steg misslyckades:", "{step}: {error}", "Tom första commit", "Merge-inställningar", "Ämnen", "Ruleset", "Kopiera rulesets från: ägare/repository.",
    "Grenar", "{n} äldre än {days} d", "{n} repositoryn", "Ingen gren äldre än {days} dagar, förutom standardgrenarna.", "Markera alla visade", "Ta bort ({n})", "Ta bort {n} grenar? Det går inte att ångra.", "{n} grenar borttagna.", "{n} kunde inte tas bort:", "Öppen pull request #{number}", "{n} d", "standardgren", "ogiltigt namn", "Grenar", "Minsta ålder för grenar (dagar)", "Fliken Grenar visar grenarna i dina repositoryn, förutom standardgrenarna, vars senaste commit är äldre. 0: alla.",
    "GitHub CLI", "Inloggad som {login}.", "gh hittades inte på Home Assistant-värden.", "gh är inte inloggat: {error}", "Behövs för fliken Nytt repository och för att ta bort grenar. På Home Assistant OS: lägg gh i /config/.gh/bin och logga in från tillägget Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Mina repositorier", "Privat", "Fork", "Arkiverad", "Senaste push",
    "{n} till på GitHub",
    "Av", "Hämtning i bakgrunden", "Hämtar dina repositorier i bakgrunden med detta intervall (Av: bara när fliken öppnas). Krävs för aviseringarna nedan.", "En avisering för varje nytt ärende, pull request eller version i dina repositorier, från hämtningen i bakgrunden.",
    "Lägg till ett repositorium", "ägare/repositorium eller GitHub-adress", "Inte ett repositorienamn: ägare/repositorium eller en github.com-adress.", "Repositoriet hittades inte (eller är privat och oläsbart med GitHub-integrationens konto).", "{repo} följs redan.", "{repo} följs.",
    "Dölj arkiverade repositorier", "Arkiverade repositorier visas inte längre under Mina repositorier och i summorna.",
    "Inget att hantera i dina repositorier",
    "Inget repositorium från ett annat konto följs ännu: välj ett förslag eller lägg till ett nedan.",
    "Mina ärenden", "Inga öppna ärenden i dina repon.",
  ],
  bg: [
    "GitHub", "Хранилища", "Активност", "Настройки", "Интеграция GitHub", "Зареждане…",
    "Интеграцията GitHub все още не е настроена. Добавете я с акаунта си в GitHub: този панел следи хранилищата ви чрез нея.",
    "Добави интеграцията GitHub",
    "Интеграцията GitHub не е заредена ({state}): следените хранилища са показани, следенето на нови изисква тя да е заредена.",
    "Интеграцията GitHub не успя да покаже хранилищата ви (връзка или ограничение на GitHub API). Опитайте по-късно.",
    "Следени: {followed} · Неследени: {offered}", "Търсене на хранилище", "Следи всички ({n})", "Следи", "Спри да следиш", "Следено",
    "Да спрете ли да следите {repo}? Сензорите му и историята им се премахват от Home Assistant.", "Отказ",
    "Обновяване на интеграцията GitHub…", "Следени: {added} · Вече не се следят: {removed}",
    "Не се предлагат от интеграцията GitHub: {names}", "Грешка: {error}", "Няма съвпадащо хранилище.", "Отвори в GitHub",
    "Предложени хранилища", "Шаблони за имена, разделени със запетаи, напр. home-assistant/*. Празно: всички.",
    "Предлагай хранилищата със звезда", "Хранилищата на други акаунти, отбелязани от вас със звезда, за следване в раздела Хранилища. Вашите са в Моите хранилища.",
    "Пропускай архивираните хранилища", "Архивираните хранилища не се предлагат. Следваните остават в списъка.",
    "Известявай за нови проблеми", "Известявай за нови pull заявки", "Известявай за нови версии",
    "Известие в Home Assistant за всеки нов проблем или pull заявка на следените хранилища.",
    "Запази", "Запазено.",
    "Проблеми", "Pull заявки", "Опресни", "Няма отворени проблеми в следените хранилища.", "Няма отворени pull заявки в следените хранилища.", "Следвайте хранилища в раздела Хранилища или Моите хранилища, за да виждате тук техните проблеми и pull заявки.", "GitHub не можа да бъде запитан ({error}). Опитайте по-късно.", "Чернова", "Одобрена", "Поискани промени", "Нужен преглед", "от {author}", "обновено {when}", "Коментари: {n}", "Всички хранилища", "Отворени: {n}",
    "Звезди", "Последна версия", "Покажи или скрий подробностите",
    "Подреждане", "Първо следените", "Име", "Звезди", "Отворени проблеми", "Отворени pull заявки",
    "Опитай отново",
    "Следи избраните ({n})", "Избери {repo}",
    "Интервал на опресняване (минути)", "Колко често отворените проблеми и pull заявки се извличат от GitHub.",
    // My pull requests
    "Моите pull заявки", "Нямате отворени pull заявки.", "Проверките успешни", "Проверките неуспешни", "Проверките текат",
    // Downloads: row counter + page total
    "Изтегляния", "Общо изтегляния: {n}",
    "Скриване на горната лента", "Лентата със заглавие изчезва, разделите остават; бутонът на менюто остава там, където Home Assistant го показва.",
    "Следвани", "За следване", "Незапазени промени", "Актуално", "Известия", "Опресняване", "Панел", "Шаблони за имена", "Друго",
    "За обработка", "Нищо за обработка в следваните хранилища", "+ още {n}",
    "Не", "За всички", "За неадминистратори",
    "Звезди", "Форкове", "Наблюдаващи", "Проблеми", "Pull заявки", "Слети PR", "Дискусии", "Изтегляния", "Последна версия", "Последен таг", "Последен commit", "Последен проблем", "Последна pull заявка", "Последна дискусия", "Акаунт", "Последователи", "Следвани", "Публични хранилища", "Публични gist-ове",
    "Копиране на връзките", "Връзките са копирани",
    "Ново хранилище", "Име", "Собственик", "Празно: вашият акаунт ({login}). Или организация, в която членувате.", "Описание", "Теми", "Разделени със запетаи или интервали: малки букви, цифри и „-“, най-много 20.", "Видимост", "Публично", "Частно", "Създай хранилището", "Създаване…", "{repo} е създадено.", "GitHub CLI е влязъл", "Невалидно име: букви, цифри, „-“, „_“ и „.“, до 100 знака.", "Невалиден собственик: име на потребител или организация в GitHub.", "Описание: най-много 350 знака, на един ред.", "Теми: малки букви, цифри и „-“, до 50 знака всяка, най-много 20.", "Невалидна видимост.", "GitHub CLI (gh) не е инсталиран на хоста на Home Assistant.", "GitHub CLI (gh) не е влязъл: изпълнете gh auth login на хоста на Home Assistant.", "gh не успя да създаде хранилището: {error}",
    "Уебсайт", "По избор: началната страница на хранилището (https://…).", "Уебсайт: http(s) адрес до 255 знака.",
    "Нови хранилища", "Стойности по подразбиране на раздела Ново хранилище; всяка се променя там за хранилище.", "{name} и {owner} се заменят с името и собственика на хранилището.", "Теми за всяко ново хранилище (запетаи или интервали).", "Защити", "Стойности по подразбиране от Настройки.", "Начален празен commit в main", "За да съществува клонът преди защитата (изисква git на хоста).", "Само squash merge", "Squash commit: заглавие и описание на pull request", "Изтриване на клоновете след сливане", "Разрешаване на auto-merge", "Без уики и проекти", "Защита на клона по подразбиране", "Ruleset: само pull request-и, без force push и изтриване; само squash и линейна история при „Само squash merge“.", "Защита на таговете v*", "Ruleset: таговете v* не могат да се изтриват или местят.", "Копиране на rulesets от", "собственик/хранилище: неговите rulesets заменят двата по-горе. Празно: двата по-горе.", "Създадено, но някои стъпки не успяха:", "{step}: {error}", "Начален празен commit", "Настройки за сливане", "Теми", "Ruleset", "Копиране на rulesets от: собственик/хранилище.",
    "Клонове", "{n} по-стари от {days} д", "{n} хранилища", "Няма клонове по-стари от {days} дни, освен тези по подразбиране.", "Избор на всички", "Изтриване ({n})", "Да се изтрият ли {n} клона? Действието е необратимо.", "Изтрити клонове: {n}.", "Неуспешно изтриване: {n}:", "Отворен pull request #{number}", "{n} д", "клон по подразбиране", "невалидно име", "Клонове", "Минимална възраст на клоновете (дни)", "Разделът Клонове показва клоновете на хранилищата ви, освен тези по подразбиране, чийто последен commit е по-стар. 0: всички.",
    "GitHub CLI", "Влезли сте като {login}.", "gh не е намерен на хоста на Home Assistant.", "gh не е влязъл: {error}", "Нужен за раздела Ново хранилище и за изтриване на клонове. В Home Assistant OS сложете gh в /config/.gh/bin и влезте от добавката Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Моите хранилища", "Частно", "Форк", "Архивирано", "Последен push",
    "Още {n} в GitHub",
    "Изключено", "Зареждане във фонов режим", "Зарежда хранилищата ви във фонов режим на този интервал (Изключено: само при отваряне на раздела). Нужно за известията по-долу.", "Известие за всеки нов проблем, pull заявка или версия на хранилищата ви, при зареждането във фонов режим.",
    "Добавяне на хранилище", "собственик/хранилище или адрес в GitHub", "Не е име на хранилище: собственик/хранилище или адрес в github.com.", "Хранилището не е намерено (или е частно и не се чете с акаунта на интеграцията GitHub).", "{repo} вече се следва.", "{repo} се следва.",
    "Скриване на архивираните хранилища", "Архивираните хранилища не се показват в Моите хранилища и в сборовете.",
    "Нищо за обработка във вашите хранилища",
    "Все още не следвате хранилище на друг акаунт: изберете предложение или добавете едно по-долу.",
    "Моите проблеми", "Няма отворени проблеми във вашите хранилища.",
  ],
  ru: [
    "GitHub", "Репозитории", "Активность", "Настройки", "Интеграция GitHub", "Загрузка…",
    "Интеграция GitHub ещё не настроена. Добавьте её с вашим аккаунтом GitHub: эта панель отслеживает ваши репозитории через неё.",
    "Добавить интеграцию GitHub",
    "Интеграция GitHub не загружена ({state}): отслеживаемые репозитории показаны, для отслеживания новых она должна быть загружена.",
    "Интеграция GitHub не смогла получить список ваших репозиториев (соединение или лимит API GitHub). Повторите позже.",
    "Отслеживаются: {followed} · Не отслеживаются: {offered}", "Поиск репозитория", "Отслеживать все ({n})", "Отслеживать", "Не отслеживать", "Отслеживается",
    "Перестать отслеживать {repo}? Его датчики и их история будут удалены из Home Assistant.", "Отмена",
    "Обновление интеграции GitHub…", "Отслеживаются: {added} · Больше не отслеживаются: {removed}",
    "Не предлагаются интеграцией GitHub: {names}", "Ошибка: {error}", "Нет подходящих репозиториев.", "Открыть на GitHub",
    "Предлагаемые репозитории", "Шаблоны имён через запятую, например home-assistant/*. Пусто: все.",
    "Предлагать репозитории со звездой", "Репозитории других аккаунтов, отмеченные вами звездой, для отслеживания на вкладке Репозитории. Ваши — в «Мои репозитории».",
    "Игнорировать архивные репозитории", "Архивные репозитории не предлагаются. Отслеживаемые остаются в списке.",
    "Уведомлять о новых задачах", "Уведомлять о новых pull-запросах", "Уведомлять о новых релизах",
    "Уведомление Home Assistant о каждой новой задаче или pull-запросе отслеживаемых репозиториев.",
    "Сохранить", "Сохранено.",
    "Задачи", "Pull-запросы", "Обновить", "Нет открытых задач в отслеживаемых репозиториях.", "Нет открытых pull-запросов в отслеживаемых репозиториях.", "Отслеживайте репозитории на вкладке Репозитории или Мои репозитории, чтобы видеть здесь их задачи и pull-запросы.", "Не удалось запросить GitHub ({error}). Повторите позже.", "Черновик", "Одобрен", "Запрошены изменения", "Требуется ревью", "автор {author}", "обновлено {when}", "Комментарии: {n}", "Все репозитории", "Открыто: {n}",
    "Звёзды", "Последний релиз", "Показать или скрыть подробности",
    "Сортировка", "Сначала отслеживаемые", "Имя", "Звёзды", "Открытые задачи", "Открытые pull-запросы",
    "Повторить",
    "Отслеживать выбранные ({n})", "Выбрать {repo}",
    "Интервал обновления (минуты)", "Как часто открытые задачи и pull-запросы запрашиваются с GitHub.",
    // My pull requests
    "Мои pull-запросы", "У вас нет открытых pull-запросов.", "Проверки пройдены", "Проверки не пройдены", "Проверки выполняются",
    // Downloads: row counter + page total
    "Загрузки", "Всего загрузок: {n}",
    "Скрыть верхнюю панель", "Строка заголовка исчезает, вкладки остаются; кнопка меню остаётся там, где её показывает Home Assistant.",
    "Отслеживаемые", "Для отслеживания", "Несохранённые изменения", "Актуально", "Уведомления", "Обновление", "Панель", "Шаблоны имён", "Другое",
    "К обработке", "Нечего обрабатывать в отслеживаемых репозиториях", "+ ещё {n}",
    "Нет", "Для всех", "Для не-администраторов",
    "Звёзды", "Форки", "Наблюдатели", "Задачи", "Pull-запросы", "Слитые PR", "Обсуждения", "Загрузки", "Последний релиз", "Последний тег", "Последний коммит", "Последняя задача", "Последний pull-запрос", "Последнее обсуждение", "Аккаунт", "Подписчики", "Подписки", "Публичные репозитории", "Публичные gist",
    "Копировать ссылки", "Ссылки скопированы",
    "Новый репозиторий", "Имя", "Владелец", "Пусто: ваш аккаунт ({login}). Или организация, в которой вы состоите.", "Описание", "Темы", "Через запятую или пробел: строчные буквы, цифры и «-», не более 20.", "Видимость", "Публичный", "Приватный", "Создать репозиторий", "Создание…", "{repo} создан.", "GitHub CLI авторизован", "Недопустимое имя: буквы, цифры, «-», «_» и «.», до 100 символов.", "Недопустимый владелец: имя пользователя или организации GitHub.", "Описание: не более 350 символов, в одну строку.", "Темы: строчные буквы, цифры и «-», до 50 символов каждая, не более 20.", "Недопустимая видимость.", "GitHub CLI (gh) не установлен на хосте Home Assistant.", "GitHub CLI (gh) не авторизован: выполните gh auth login на хосте Home Assistant.", "gh не смог создать репозиторий: {error}",
    "Веб-сайт", "Необязательно: домашняя страница репозитория (https://…).", "Веб-сайт: адрес http(s) длиной до 255 символов.",
    "Новые репозитории", "Значения по умолчанию вкладки «Новый репозиторий»; каждое можно изменить там для репозитория.", "{name} и {owner} заменяются именем и владельцем репозитория.", "Темы для каждого нового репозитория (через запятую или пробел).", "Защита", "Значения по умолчанию из настроек.", "Пустой первый коммит в main", "Чтобы ветка существовала до защиты (нужен git на хосте).", "Только squash merge", "Коммит squash: заголовок и описание pull request", "Удалять ветки после слияния", "Разрешить auto-merge", "Без вики и проектов", "Защитить ветку по умолчанию", "Ruleset: только pull request, без force push и удаления; только squash и линейная история при «Только squash merge».", "Защитить теги v*", "Ruleset: теги v* нельзя удалить или переместить.", "Копировать rulesets из", "владелец/репозиторий: его rulesets заменяют два выше. Пусто: два выше.", "Создан, но некоторые шаги не удались:", "{step}: {error}", "Пустой первый коммит", "Настройки слияния", "Темы", "Ruleset", "Копировать rulesets из: владелец/репозиторий.",
    "Ветки", "{n} старше {days} дн.", "{n} репозиториев", "Нет веток старше {days} дн., кроме веток по умолчанию.", "Выбрать все", "Удалить ({n})", "Удалить веток: {n}? Это необратимо.", "Удалено веток: {n}.", "Не удалось удалить: {n}:", "Открытый pull request #{number}", "{n} дн.", "ветка по умолчанию", "недопустимое имя", "Ветки", "Минимальный возраст веток (дни)", "Вкладка «Ветки» показывает ветки ваших репозиториев, кроме веток по умолчанию, чей последний коммит старше. 0: все.",
    "GitHub CLI", "Вход выполнен как {login}.", "gh не найден на хосте Home Assistant.", "gh не авторизован: {error}", "Нужен для вкладки «Новый репозиторий» и удаления веток. В Home Assistant OS поместите gh в /config/.gh/bin и авторизуйте его из дополнения Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Мои репозитории", "Приватный", "Форк", "В архиве", "Последний push",
    "Ещё {n} на GitHub",
    "Выкл.", "Загрузка в фоне", "Загружает ваши репозитории в фоне с этим интервалом (Выкл.: только при открытии вкладки). Нужно для уведомлений ниже.", "Уведомление о каждой новой задаче, pull-запросе или релизе ваших репозиториев при фоновой загрузке.",
    "Добавить репозиторий", "владелец/репозиторий или адрес GitHub", "Это не имя репозитория: владелец/репозиторий или адрес github.com.", "Репозиторий не найден (или он приватный и недоступен аккаунту интеграции GitHub).", "{repo} уже отслеживается.", "{repo} отслеживается.",
    "Скрывать архивные репозитории", "Архивные репозитории не показываются в «Мои репозитории» и в итогах.",
    "В ваших репозиториях ничего не требует внимания",
    "Вы ещё не отслеживаете репозитории других аккаунтов: выберите предложение или добавьте репозиторий ниже.",
    "Мои задачи", "Нет открытых задач в ваших репозиториях.",
  ],
  uk: [
    "GitHub", "Репозиторії", "Активність", "Налаштування", "Інтеграція GitHub", "Завантаження…",
    "Інтеграцію GitHub ще не налаштовано. Додайте її з вашим обліковим записом GitHub: ця панель відстежує ваші репозиторії через неї.",
    "Додати інтеграцію GitHub",
    "Інтеграцію GitHub не завантажено ({state}): відстежувані репозиторії показано, для відстеження нових вона має бути завантажена.",
    "Інтеграція GitHub не змогла отримати список ваших репозиторіїв (з’єднання або ліміт API GitHub). Спробуйте пізніше.",
    "Відстежуються: {followed} · Не відстежуються: {offered}", "Пошук репозиторію", "Відстежувати всі ({n})", "Відстежувати", "Не відстежувати", "Відстежується",
    "Припинити відстеження {repo}? Його датчики та їхню історію буде видалено з Home Assistant.", "Скасувати",
    "Оновлення інтеграції GitHub…", "Відстежуються: {added} · Більше не відстежуються: {removed}",
    "Не пропонуються інтеграцією GitHub: {names}", "Помилка: {error}", "Немає відповідних репозиторіїв.", "Відкрити на GitHub",
    "Запропоновані репозиторії", "Шаблони імен через кому, напр. home-assistant/*. Порожньо: усі.",
    "Пропонувати репозиторії із зіркою", "Репозиторії інших акаунтів, які ви позначили зіркою, для стеження на вкладці Репозиторії. Ваші — у «Мої репозиторії».",
    "Ігнорувати архівні репозиторії", "Архівні репозиторії не пропонуються. Відстежувані лишаються в списку.",
    "Сповіщати про нові задачі", "Сповіщати про нові pull-запити", "Сповіщати про нові релізи",
    "Сповіщення Home Assistant про кожну нову задачу або pull-запит відстежуваних репозиторіїв.",
    "Зберегти", "Збережено.",
    "Задачі", "Pull-запити", "Оновити", "Немає відкритих задач у відстежуваних репозиторіях.", "Немає відкритих pull-запитів у відстежуваних репозиторіях.", "Відстежуйте репозиторії на вкладці Репозиторії або Мої репозиторії, щоб бачити тут їхні задачі й pull-запити.", "Не вдалося запитати GitHub ({error}). Спробуйте пізніше.", "Чернетка", "Схвалено", "Запитано зміни", "Потрібне рев’ю", "автор {author}", "оновлено {when}", "Коментарі: {n}", "Усі репозиторії", "Відкрито: {n}",
    "Зірки", "Останній реліз", "Показати або приховати подробиці",
    "Сортування", "Спершу відстежувані", "Назва", "Зірки", "Відкриті задачі", "Відкриті pull-запити",
    "Повторити",
    "Відстежувати вибрані ({n})", "Вибрати {repo}",
    "Інтервал оновлення (хвилини)", "Як часто відкриті задачі та pull-запити отримуються з GitHub.",
    // My pull requests
    "Мої pull-запити", "У вас немає відкритих pull-запитів.", "Перевірки пройдено", "Перевірки не пройдено", "Перевірки виконуються",
    // Downloads: row counter + page total
    "Завантаження", "Усього завантажень: {n}",
    "Приховати верхню панель", "Рядок заголовка зникає, вкладки лишаються; кнопка меню лишається там, де її показує Home Assistant.",
    "Відстежувані", "Для відстеження", "Незбережені зміни", "Актуально", "Сповіщення", "Оновлення", "Панель", "Шаблони імен", "Інше",
    "До опрацювання", "Нічого опрацьовувати у відстежуваних репозиторіях", "+ ще {n}",
    "Ні", "Для всіх", "Для не-адміністраторів",
    "Зірки", "Форки", "Спостерігачі", "Задачі", "Pull-запити", "Злиті PR", "Обговорення", "Завантаження", "Останній реліз", "Останній тег", "Останній коміт", "Остання задача", "Останній pull-запит", "Останнє обговорення", "Обліковий запис", "Підписники", "Стежить", "Публічні репозиторії", "Публічні gist",
    "Копіювати посилання", "Посилання скопійовано",
    "Новий репозиторій", "Назва", "Власник", "Порожньо: ваш обліковий запис ({login}). Або організація, до якої ви належите.", "Опис", "Теми", "Через кому або пробіл: малі літери, цифри та «-», не більше 20.", "Видимість", "Публічний", "Приватний", "Створити репозиторій", "Створення…", "{repo} створено.", "GitHub CLI авторизовано", "Неприпустима назва: літери, цифри, «-», «_» і «.», до 100 символів.", "Неприпустимий власник: ім'я користувача або організації GitHub.", "Опис: не більше 350 символів, в один рядок.", "Теми: малі літери, цифри та «-», до 50 символів кожна, не більше 20.", "Неприпустима видимість.", "GitHub CLI (gh) не встановлено на хості Home Assistant.", "GitHub CLI (gh) не авторизовано: виконайте gh auth login на хості Home Assistant.", "gh не зміг створити репозиторій: {error}",
    "Вебсайт", "Необов'язково: домашня сторінка репозиторію (https://…).", "Вебсайт: адреса http(s) довжиною до 255 символів.",
    "Нові репозиторії", "Типові значення вкладки «Новий репозиторій»; кожне можна змінити там для репозиторію.", "{name} і {owner} замінюються назвою і власником репозиторію.", "Теми для кожного нового репозиторію (через кому або пробіл).", "Захист", "Типові значення з налаштувань.", "Порожній перший коміт у main", "Щоб гілка існувала до захисту (потрібен git на хості).", "Лише squash merge", "Коміт squash: заголовок і опис pull request", "Видаляти гілки після злиття", "Дозволити auto-merge", "Без вікі та проєктів", "Захистити типову гілку", "Ruleset: лише pull request, без force push і видалення; лише squash та лінійна історія з «Лише squash merge».", "Захистити теги v*", "Ruleset: теги v* не можна видалити чи перемістити.", "Копіювати rulesets з", "власник/репозиторій: його rulesets замінюють два вище. Порожньо: два вище.", "Створено, але деякі кроки не вдалися:", "{step}: {error}", "Порожній перший коміт", "Налаштування злиття", "Теми", "Ruleset", "Копіювати rulesets з: власник/репозиторій.",
    "Гілки", "{n} старших за {days} дн.", "{n} репозиторіїв", "Немає гілок, старших за {days} дн., крім типових.", "Вибрати всі", "Видалити ({n})", "Видалити гілок: {n}? Це незворотно.", "Видалено гілок: {n}.", "Не вдалося видалити: {n}:", "Відкритий pull request #{number}", "{n} дн.", "типова гілка", "неприпустима назва", "Гілки", "Мінімальний вік гілок (дні)", "Вкладка «Гілки» показує гілки ваших репозиторіїв, крім типових, чий останній коміт старший. 0: усі.",
    "GitHub CLI", "Вхід виконано як {login}.", "gh не знайдено на хості Home Assistant.", "gh не авторизовано: {error}", "Потрібен для вкладки «Новий репозиторій» і видалення гілок. У Home Assistant OS покладіть gh у /config/.gh/bin і авторизуйте його з доповнення Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Мої репозиторії", "Приватний", "Форк", "В архіві", "Останній push",
    "Ще {n} на GitHub",
    "Вимк.", "Завантаження у фоні", "Завантажує ваші репозиторії у фоні з цим інтервалом (Вимк.: лише при відкритті вкладки). Потрібно для сповіщень нижче.", "Сповіщення про кожну нову задачу, pull-запит чи реліз ваших репозиторіїв під час фонового завантаження.",
    "Додати репозиторій", "власник/репозиторій або адреса GitHub", "Це не назва репозиторію: власник/репозиторій або адреса github.com.", "Репозиторій не знайдено (або він приватний і недоступний акаунту інтеграції GitHub).", "{repo} уже відстежується.", "{repo} відстежується.",
    "Приховувати архівні репозиторії", "Архівні репозиторії не показуються в «Мої репозиторії» та в підсумках.",
    "У ваших репозиторіях нічого не потребує уваги",
    "Ви ще не відстежуєте репозиторіїв інших акаунтів: оберіть пропозицію або додайте репозиторій нижче.",
    "Мої задачі", "Немає відкритих задач у ваших репозиторіях.",
  ],
  hu: [
    "GitHub", "Tárolók", "Tevékenység", "Beállítások", "GitHub integráció", "Betöltés…",
    "A GitHub integráció még nincs beállítva. Add hozzá a GitHub-fiókoddal: ez a panel rajta keresztül követi a tárolóidat.",
    "GitHub integráció hozzáadása",
    "A GitHub integráció nincs betöltve ({state}): a követett tárolók listázva vannak, újak követéséhez be kell töltődnie.",
    "A GitHub integráció nem tudta listázni a tárolóidat (kapcsolat vagy GitHub API-korlát). Próbáld újra később.",
    "Követett: {followed} · Nem követett: {offered}", "Tároló keresése", "Összes követése ({n})", "Követés", "Követés leállítása", "Követve",
    "Leállítod a(z) {repo} követését? Az érzékelői és azok előzményei törlődnek a Home Assistantből.", "Mégse",
    "A GitHub integráció frissítése…", "Követett: {added} · Már nem követett: {removed}",
    "A GitHub integráció nem kínálja: {names}", "Hiba: {error}", "Nincs egyező tároló.", "Megnyitás a GitHubon",
    "Javasolt tárolók", "Vesszővel elválasztott névminták, pl. home-assistant/*. Üres: mind.",
    "Csillagozott tárolók javaslása", "Más fiókok általad csillagozott tárolói, követésre a Tárolók lapon. A sajátjaid a Saját tárolók lapon vannak.",
    "Archivált tárolók kihagyása", "Az archivált tárolók nem kerülnek javaslatra. A követettek a listán maradnak.",
    "Új hibajegyek értesítése", "Új pull requestek értesítése", "Új kiadások értesítése",
    "Home Assistant értesítés a követett tárolók minden új hibajegyéről vagy pull requestjéről.",
    "Mentés", "Mentve.",
    "Hibajegyek", "Pull requestek", "Frissítés", "Nincs nyitott hibajegy a követett tárolókban.", "Nincs nyitott pull request a követett tárolókban.", "Kövess tárolókat a Tárolók vagy a Saját tárolók lapon, hogy itt lásd a hibajegyeiket és pull requestjeiket.", "A GitHub nem volt lekérdezhető ({error}). Próbáld újra később.", "Piszkozat", "Jóváhagyva", "Módosítás kérve", "Felülvizsgálat szükséges", "szerző: {author}", "frissítve {when}", "Hozzászólások: {n}", "Minden tároló", "Nyitott: {n}",
    "Csillagok", "Legújabb kiadás", "Részletek megjelenítése vagy elrejtése",
    "Rendezés", "Követettek elöl", "Név", "Csillagok", "Nyitott hibajegyek", "Nyitott pull requestek",
    "Újra",
    "Kijelöltek követése ({n})", "{repo} kijelölése",
    "Frissítési időköz (perc)", "Milyen gyakran töltődnek le a nyitott hibajegyek és pull requestek a GitHubról.",
    // My pull requests
    "Saját pull requestjeim", "Nincs nyitott pull requested.", "Ellenőrzések rendben", "Ellenőrzések sikertelenek", "Ellenőrzések folyamatban",
    // Downloads: row counter + page total
    "Letöltések", "Letöltések összesen: {n}",
    "Felső sáv elrejtése", "A címsor eltűnik, a lapok maradnak; a menügomb ott marad, ahol a Home Assistant mutatja.",
    "Követett", "Követendő", "Nem mentett módosítások", "Naprakész", "Értesítések", "Frissítés", "Panel", "Névminták", "Egyéb",
    "Teendő", "Nincs teendő a követett tárolókban", "+ még {n}",
    "Nem", "Mindenkinek", "Nem rendszergazdáknak",
    "Csillagok", "Forkok", "Figyelők", "Hibajegyek", "Pull requestek", "Egyesített PR-ek", "Beszélgetések", "Letöltések", "Legújabb kiadás", "Legújabb címke", "Legutóbbi commit", "Legújabb hibajegy", "Legújabb pull request", "Legújabb beszélgetés", "Fiók", "Követők", "Követettek", "Nyilvános tárolók", "Nyilvános gistek",
    "Hivatkozások másolása", "Hivatkozások másolva",
    "Új tároló", "Név", "Tulajdonos", "Üres: a fiókod ({login}). Vagy egy szervezet, amelynek tagja vagy.", "Leírás", "Témák", "Vesszővel vagy szóközzel elválasztva: kisbetűk, számjegyek és „-”, legfeljebb 20.", "Láthatóság", "Nyilvános", "Privát", "Tároló létrehozása", "Létrehozás…", "{repo} létrehozva.", "GitHub CLI bejelentkezve", "Érvénytelen név: betűk, számjegyek, „-”, „_” és „.”, legfeljebb 100 karakter.", "Érvénytelen tulajdonos: GitHub-felhasználó vagy -szervezet neve.", "Leírás: legfeljebb 350 karakter, egy sorban.", "Témák: kisbetűk, számjegyek és „-”, egyenként legfeljebb 50 karakter, legfeljebb 20.", "Érvénytelen láthatóság.", "A GitHub CLI (gh) nincs telepítve a Home Assistant gazdagépen.", "A GitHub CLI (gh) nincs bejelentkezve: futtasd a gh auth login parancsot a Home Assistant gazdagépen.", "A gh nem tudta létrehozni a tárolót: {error}",
    "Weboldal", "Nem kötelező: a tároló kezdőlapja (https://…).", "Weboldal: legfeljebb 255 karakteres http(s) cím.",
    "Új tárolók", "Az Új tároló lap alapértékei; mindegyik ott módosítható egy tárolóhoz.", "A {name} és az {owner} helyére a tároló neve és tulajdonosa kerül.", "Minden új tároló témái (vessző vagy szóköz).", "Védelmek", "A Beállítások alapértékei.", "Üres első commit a main ágon", "Hogy az ág létezzen a védelem előtt (git kell a gazdagépen).", "Csak squash merge", "Squash commit: a pull request címe és leírása", "Ágak törlése egyesítés után", "Auto-merge engedélyezése", "Se wiki, se projektek", "Az alapértelmezett ág védelme", "Ruleset: csak pull requestek, se force push, se törlés; csak squash és lineáris előzmények a „Csak squash merge” mellett.", "A v* címkék védelme", "Ruleset: a v* címkék nem törölhetők és nem mozgathatók.", "Rulesetek másolása innen", "tulajdonos/tároló: a rulesetjei a fenti kettőt váltják. Üres: a fenti kettő.", "Létrehozva, de néhány lépés sikertelen:", "{step}: {error}", "Üres első commit", "Egyesítési beállítások", "Témák", "Ruleset", "Rulesetek másolása innen: tulajdonos/tároló.",
    "Ágak", "{n} régebbi, mint {days} nap", "{n} tároló", "Nincs {days} napnál régebbi ág, az alapértelmezetteken kívül.", "Az összes kijelölése", "Törlés ({n})", "Törlöd a(z) {n} ágat? Nem vonható vissza.", "{n} ág törölve.", "{n} nem törölhető:", "Nyitott pull request #{number}", "{n} nap", "alapértelmezett ág", "érvénytelen név", "Ágak", "Az ágak minimális kora (nap)", "Az Ágak lap a tárolóid ágait mutatja, az alapértelmezetteken kívül, amelyek utolsó commitja régebbi. 0: mind.",
    "GitHub CLI", "Bejelentkezve: {login}.", "A gh nem található a Home Assistant gazdagépen.", "A gh nincs bejelentkezve: {error}", "Az Új tároló laphoz és az ágak törléséhez kell. Home Assistant OS alatt tedd a gh-t a /config/.gh/bin mappába, és jelentkezz be a Terminal & SSH bővítményből: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Saját tárolók", "Privát", "Fork", "Archivált", "Utolsó push",
    "Még {n} a GitHubon",
    "Ki", "Háttérbetöltés", "Ilyen időközönként a háttérben betölti a tárolóit (Ki: csak a lap megnyitásakor). Az alábbi értesítésekhez szükséges.", "Értesítés a tárolói minden új hibajegyéről, pull requestjéről vagy kiadásáról, a háttérbetöltéskor.",
    "Tároló hozzáadása", "tulajdonos/tároló vagy GitHub-cím", "Nem tárolónév: tulajdonos/tároló vagy egy github.com-cím.", "A tároló nem található (vagy privát, és a GitHub-integráció fiókjával nem olvasható).", "A(z) {repo} már követve van.", "{repo} követve.",
    "Archivált tárolók elrejtése", "Az archivált tárolók nem jelennek meg a Saját tárolók között és az összesítésekben.",
    "Nincs teendő a tárolóidban",
    "Még nem követsz más fiókhoz tartozó tárolót: válassz egy javaslatot, vagy adj hozzá egyet lent.",
    "Saját hibajegyeim", "Nincs nyitott hibajegy a tárolóidban.",
  ],
  sk: [
    "GitHub", "Repozitáre", "Aktivita", "Nastavenia", "Integrácia GitHub", "Načítava sa…",
    "Integrácia GitHub ešte nie je nastavená. Pridajte ju so svojím účtom GitHub: tento panel cez ňu sleduje vaše repozitáre.",
    "Pridať integráciu GitHub",
    "Integrácia GitHub nie je načítaná ({state}): sledované repozitáre sú uvedené, sledovanie nových vyžaduje, aby bola načítaná.",
    "Integrácia GitHub nemohla zobraziť vaše repozitáre (pripojenie alebo limit API GitHub). Skúste to neskôr.",
    "Sledované: {followed} · Nesledované: {offered}", "Hľadať repozitár", "Sledovať všetky ({n})", "Sledovať", "Prestať sledovať", "Sledované",
    "Prestať sledovať {repo}? Jeho senzory a ich história sa odstránia z Home Assistant.", "Zrušiť",
    "Aktualizuje sa integrácia GitHub…", "Sledované: {added} · Už nesledované: {removed}",
    "Integrácia GitHub ich neponúka: {names}", "Chyba: {error}", "Žiadny repozitár nevyhovuje.", "Otvoriť na GitHube",
    "Navrhované repozitáre", "Vzory názvov oddelené čiarkami, napr. home-assistant/*. Prázdne: všetky.",
    "Navrhovať repozitáre s hviezdičkou", "Repozitáre iných účtov, ktoré ste označili hviezdičkou, na sledovanie na karte Repozitáre. Vaše sú v Moje repozitáre.",
    "Ignorovať archivované repozitáre", "Archivované repozitáre sa nenavrhujú. Sledované zostávajú v zozname.",
    "Upozorniť na nové problémy", "Upozorniť na nové pull requesty", "Upozorniť na nové vydania",
    "Upozornenie Home Assistant na každý nový problém alebo pull request sledovaných repozitárov.",
    "Uložiť", "Uložené.",
    "Problémy", "Pull requesty", "Obnoviť", "Žiadny otvorený problém v sledovaných repozitároch.", "Žiadny otvorený pull request v sledovaných repozitároch.", "Sledujte repozitáre na karte Repozitáre alebo Moje repozitáre, aby ste tu videli ich problémy a pull requesty.", "GitHub sa nepodarilo opýtať ({error}). Skúste to neskôr.", "Koncept", "Schválené", "Požadované zmeny", "Vyžaduje sa kontrola", "autor {author}", "aktualizované {when}", "Komentáre: {n}", "Všetky repozitáre", "Otvorené: {n}",
    "Hviezdičky", "Najnovšie vydanie", "Zobraziť alebo skryť podrobnosti",
    "Zoradenie", "Najprv sledované", "Názov", "Hviezdičky", "Otvorené problémy", "Otvorené pull requesty",
    "Skúsiť znova",
    "Sledovať vybrané ({n})", "Vybrať {repo}",
    "Interval obnovenia (minúty)", "Ako často sa otvorené problémy a pull requesty načítavajú z GitHubu.",
    // My pull requests
    "Moje pull requesty", "Nemáte žiadny otvorený pull request.", "Kontroly prešli", "Kontroly zlyhali", "Kontroly prebiehajú",
    // Downloads: row counter + page total
    "Stiahnutia", "Stiahnutí spolu: {n}",
    "Skryť horný panel", "Lišta s názvom zmizne, karty zostanú; tlačidlo ponuky zostane tam, kde ho Home Assistant zobrazuje.",
    "Sledované", "Na sledovanie", "Neuložené zmeny", "Aktuálne", "Upozornenia", "Obnovovanie", "Panel", "Vzory názvov", "Iné",
    "Na vybavenie", "Nič na vybavenie v sledovaných repozitároch", "+ ďalších {n}",
    "Nie", "Pre všetkých", "Pre neadministrátorov",
    "Hviezdičky", "Forky", "Pozorovatelia", "Problémy", "Pull requesty", "Zlúčené PR", "Diskusie", "Stiahnutia", "Najnovšie vydanie", "Najnovší tag", "Posledný commit", "Najnovší problém", "Najnovší pull request", "Najnovšia diskusia", "Účet", "Sledovatelia", "Sleduje", "Verejné repozitáre", "Verejné gisty",
    "Kopírovať odkazy", "Odkazy skopírované",
    "Nový repozitár", "Názov", "Vlastník", "Prázdne: váš účet ({login}). Alebo organizácia, do ktorej patríte.", "Popis", "Témy", "Oddelené čiarkami alebo medzerami: malé písmená, číslice a „-“, najviac 20.", "Viditeľnosť", "Verejný", "Súkromný", "Vytvoriť repozitár", "Vytvára sa…", "{repo} vytvorený.", "GitHub CLI prihlásené", "Neplatný názov: písmená, číslice, „-“, „_“ a „.“, do 100 znakov.", "Neplatný vlastník: meno používateľa alebo organizácie GitHub.", "Popis: najviac 350 znakov, na jednom riadku.", "Témy: malé písmená, číslice a „-“, každá do 50 znakov, najviac 20.", "Neplatná viditeľnosť.", "GitHub CLI (gh) nie je nainštalované na hostiteľovi Home Assistant.", "GitHub CLI (gh) nie je prihlásené: spustite gh auth login na hostiteľovi Home Assistant.", "gh nedokázal vytvoriť repozitár: {error}",
    "Webová stránka", "Voliteľné: domovská stránka repozitára (https://…).", "Webová stránka: adresa http(s) do 255 znakov.",
    "Nové repozitáre", "Predvolené hodnoty karty Nový repozitár; každú tam možno zmeniť pre repozitár.", "{name} a {owner} sa nahradia názvom a vlastníkom repozitára.", "Témy pre každý nový repozitár (čiarky alebo medzery).", "Ochrany", "Predvolené hodnoty z Nastavení.", "Prázdny prvý commit na main", "Aby vetva existovala pred ochranou (vyžaduje git na hostiteľovi).", "Iba squash merge", "Squash commit: názov a popis pull requestu", "Mazať vetvy po zlúčení", "Povoliť auto-merge", "Bez wiki a projektov", "Chrániť predvolenú vetvu", "Ruleset: iba pull requesty, bez force push a mazania; iba squash a lineárna história pri „Iba squash merge“.", "Chrániť tagy v*", "Ruleset: tagy v* nemožno zmazať ani presunúť.", "Kopírovať rulesety z", "vlastník/repozitár: jeho rulesety nahradia dva vyššie. Prázdne: dva vyššie.", "Vytvorený, ale niektoré kroky zlyhali:", "{step}: {error}", "Prázdny prvý commit", "Nastavenia zlučovania", "Témy", "Ruleset", "Kopírovať rulesety z: vlastník/repozitár.",
    "Vetvy", "{n} starších ako {days} d", "{n} repozitárov", "Žiadna vetva staršia ako {days} dní, okrem predvolených.", "Vybrať všetky", "Zmazať ({n})", "Zmazať {n} vetiev? Nedá sa to vrátiť.", "Zmazané vetvy: {n}.", "Nepodarilo sa zmazať: {n}:", "Otvorený pull request #{number}", "{n} d", "predvolená vetva", "neplatný názov", "Vetvy", "Minimálny vek vetiev (dni)", "Karta Vetvy zobrazuje vetvy vašich repozitárov, okrem predvolených, ktorých posledný commit je starší. 0: všetky.",
    "GitHub CLI", "Prihlásený ako {login}.", "gh sa nenašlo na hostiteľovi Home Assistant.", "gh nie je prihlásené: {error}", "Potrebné pre kartu Nový repozitár a mazanie vetiev. V Home Assistant OS vložte gh do /config/.gh/bin a prihláste ho z doplnku Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Moje repozitáre", "Súkromné", "Fork", "Archivované", "Posledný push",
    "Ďalších {n} na GitHube",
    "Vypnuté", "Načítanie na pozadí", "Načítava vaše repozitáre na pozadí v tomto intervale (Vypnuté: len pri otvorení karty). Potrebné pre upozornenia nižšie.", "Upozornenie na každý nový problém, pull request alebo vydanie vašich repozitárov, pri načítaní na pozadí.",
    "Pridať repozitár", "vlastník/repozitár alebo adresa GitHub", "Nie je to názov repozitára: vlastník/repozitár alebo adresa github.com.", "Repozitár sa nenašiel (alebo je súkromný a s účtom integrácie GitHub nečitateľný).", "{repo} sa už sleduje.", "{repo} sa sleduje.",
    "Skryť archivované repozitáre", "Archivované repozitáre sa nezobrazujú v Moje repozitáre ani v súčtoch.",
    "Vo vašich repozitároch nie je čo riešiť",
    "Zatiaľ nesledujete žiadny repozitár iného účtu: vyberte návrh alebo ho pridajte nižšie.",
    "Moje problémy", "Vo vašich repozitároch nie je žiadny otvorený problém.",
  ],
  cs: [
    "GitHub", "Repozitáře", "Aktivita", "Nastavení", "Integrace GitHub", "Načítání…",
    "Integrace GitHub zatím není nastavena. Přidejte ji se svým účtem GitHub: tento panel přes ni sleduje vaše repozitáře.",
    "Přidat integraci GitHub",
    "Integrace GitHub není načtena ({state}): sledované repozitáře jsou uvedeny, sledování nových vyžaduje, aby byla načtena.",
    "Integrace GitHub nemohla vypsat vaše repozitáře (připojení nebo limit API GitHub). Zkuste to později.",
    "Sledované: {followed} · Nesledované: {offered}", "Hledat repozitář", "Sledovat vše ({n})", "Sledovat", "Přestat sledovat", "Sledováno",
    "Přestat sledovat {repo}? Jeho senzory a jejich historie budou odebrány z Home Assistant.", "Zrušit",
    "Aktualizace integrace GitHub…", "Sledované: {added} · Již nesledované: {removed}",
    "Integrace GitHub je nenabízí: {names}", "Chyba: {error}", "Žádný repozitář neodpovídá.", "Otevřít na GitHubu",
    "Navrhované repozitáře", "Vzory názvů oddělené čárkami, např. home-assistant/*. Prázdné: všechny.",
    "Navrhovat repozitáře s hvězdičkou", "Repozitáře jiných účtů, které jste označili hvězdičkou, ke sledování na kartě Repozitáře. Vaše jsou v Moje repozitáře.",
    "Ignorovat archivované repozitáře", "Archivované repozitáře se nenavrhují. Sledované zůstávají v seznamu.",
    "Upozornit na nové problémy", "Upozornit na nové pull requesty", "Upozornit na nová vydání",
    "Oznámení Home Assistant pro každý nový problém nebo pull request sledovaných repozitářů.",
    "Uložit", "Uloženo.",
    "Problémy", "Pull requesty", "Obnovit", "Žádný otevřený problém ve sledovaných repozitářích.", "Žádný otevřený pull request ve sledovaných repozitářích.", "Sledujte repozitáře na kartě Repozitáře nebo Moje repozitáře, abyste zde viděli jejich problémy a pull requesty.", "GitHub se nepodařilo dotázat ({error}). Zkuste to později.", "Koncept", "Schváleno", "Požadovány změny", "Vyžadována kontrola", "autor {author}", "aktualizováno {when}", "Komentáře: {n}", "Všechny repozitáře", "Otevřeno: {n}",
    "Hvězdičky", "Nejnovější vydání", "Zobrazit nebo skrýt podrobnosti",
    "Řazení", "Nejdřív sledované", "Název", "Hvězdičky", "Otevřené problémy", "Otevřené pull requesty",
    "Zkusit znovu",
    "Sledovat vybrané ({n})", "Vybrat {repo}",
    "Interval obnovení (minuty)", "Jak často se otevřené problémy a pull requesty načítají z GitHubu.",
    // My pull requests
    "Moje pull requesty", "Nemáte žádný otevřený pull request.", "Kontroly prošly", "Kontroly selhaly", "Kontroly probíhají",
    // Downloads: row counter + page total
    "Stažení", "Stažení celkem: {n}",
    "Skrýt horní lištu", "Lišta s názvem zmizí, karty zůstanou; tlačítko nabídky zůstane tam, kde ho Home Assistant zobrazuje.",
    "Sledované", "Ke sledování", "Neuložené změny", "Aktuální", "Oznámení", "Obnovování", "Panel", "Vzory názvů", "Jiné",
    "K vyřízení", "Nic k vyřízení ve sledovaných repozitářích", "+ dalších {n}",
    "Ne", "Pro všechny", "Pro neadministrátory",
    "Hvězdičky", "Forky", "Pozorovatelé", "Problémy", "Pull requesty", "Sloučené PR", "Diskuze", "Stažení", "Nejnovější vydání", "Nejnovější tag", "Poslední commit", "Nejnovější problém", "Nejnovější pull request", "Nejnovější diskuze", "Účet", "Sledující", "Sleduje", "Veřejné repozitáře", "Veřejné gisty",
    "Kopírovat odkazy", "Odkazy zkopírovány",
    "Nový repozitář", "Název", "Vlastník", "Prázdné: váš účet ({login}). Nebo organizace, do které patříte.", "Popis", "Témata", "Oddělená čárkami nebo mezerami: malá písmena, číslice a „-“, nejvýše 20.", "Viditelnost", "Veřejný", "Soukromý", "Vytvořit repozitář", "Vytváření…", "{repo} vytvořen.", "GitHub CLI přihlášeno", "Neplatný název: písmena, číslice, „-“, „_“ a „.“, až 100 znaků.", "Neplatný vlastník: jméno uživatele nebo organizace GitHub.", "Popis: nejvýše 350 znaků, na jednom řádku.", "Témata: malá písmena, číslice a „-“, každé až 50 znaků, nejvýše 20.", "Neplatná viditelnost.", "GitHub CLI (gh) není nainstalováno na hostiteli Home Assistant.", "GitHub CLI (gh) není přihlášeno: spusťte gh auth login na hostiteli Home Assistant.", "gh nedokázal vytvořit repozitář: {error}",
    "Webová stránka", "Volitelné: domovská stránka repozitáře (https://…).", "Webová stránka: adresa http(s) do 255 znaků.",
    "Nové repozitáře", "Výchozí hodnoty karty Nový repozitář; každou lze tam změnit pro repozitář.", "{name} a {owner} se nahradí názvem a vlastníkem repozitáře.", "Témata pro každý nový repozitář (čárky nebo mezery).", "Ochrany", "Výchozí hodnoty z Nastavení.", "Prázdný první commit na main", "Aby větev existovala před ochranou (vyžaduje git na hostiteli).", "Pouze squash merge", "Squash commit: název a popis pull requestu", "Mazat větve po sloučení", "Povolit auto-merge", "Bez wiki a projektů", "Chránit výchozí větev", "Ruleset: pouze pull requesty, bez force push a mazání; pouze squash a lineární historie s „Pouze squash merge“.", "Chránit tagy v*", "Ruleset: tagy v* nelze smazat ani přesunout.", "Kopírovat rulesety z", "vlastník/repozitář: jeho rulesety nahradí dva výše. Prázdné: dva výše.", "Vytvořen, ale některé kroky selhaly:", "{step}: {error}", "Prázdný první commit", "Nastavení slučování", "Témata", "Ruleset", "Kopírovat rulesety z: vlastník/repozitář.",
    "Větve", "{n} starších než {days} d", "{n} repozitářů", "Žádná větev starší než {days} dní, kromě výchozích.", "Vybrat vše", "Smazat ({n})", "Smazat {n} větví? Nelze to vrátit.", "Smazané větve: {n}.", "Nepodařilo se smazat: {n}:", "Otevřený pull request #{number}", "{n} d", "výchozí větev", "neplatný název", "Větve", "Minimální stáří větví (dny)", "Karta Větve zobrazuje větve vašich repozitářů, kromě výchozích, jejichž poslední commit je starší. 0: všechny.",
    "GitHub CLI", "Přihlášen jako {login}.", "gh nebylo na hostiteli Home Assistant nalezeno.", "gh není přihlášeno: {error}", "Potřebné pro kartu Nový repozitář a mazání větví. V Home Assistant OS vložte gh do /config/.gh/bin a přihlaste ho z doplňku Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Moje repozitáře", "Soukromé", "Fork", "Archivováno", "Poslední push",
    "Dalších {n} na GitHubu",
    "Vypnuto", "Načítání na pozadí", "Načítá vaše repozitáře na pozadí v tomto intervalu (Vypnuto: jen při otevření karty). Nutné pro oznámení níže.", "Oznámení o každém novém problému, pull requestu nebo vydání vašich repozitářů, při načítání na pozadí.",
    "Přidat repozitář", "vlastník/repozitář nebo adresa GitHub", "Není to název repozitáře: vlastník/repozitář nebo adresa github.com.", "Repozitář nenalezen (nebo je soukromý a s účtem integrace GitHub nečitelný).", "{repo} se už sleduje.", "{repo} se sleduje.",
    "Skrýt archivované repozitáře", "Archivované repozitáře se nezobrazují v Moje repozitáře ani v součtech.",
    "Ve vašich repozitářích není co řešit",
    "Zatím nesledujete žádný repozitář jiného účtu: vyberte návrh nebo jej přidejte níže.",
    "Moje problémy", "Ve vašich repozitářích není žádný otevřený problém.",
  ],
  sl: [
    "GitHub", "Repozitoriji", "Dejavnost", "Nastavitve", "Integracija GitHub", "Nalaganje…",
    "Integracija GitHub še ni nastavljena. Dodajte jo s svojim računom GitHub: ta plošča prek nje spremlja vaše repozitorije.",
    "Dodaj integracijo GitHub",
    "Integracija GitHub ni naložena ({state}): spremljani repozitoriji so navedeni, za spremljanje novih mora biti naložena.",
    "Integracija GitHub ni mogla izpisati vaših repozitorijev (povezava ali omejitev API-ja GitHub). Poskusite pozneje.",
    "Spremljani: {followed} · Nespremljani: {offered}", "Iskanje repozitorija", "Spremljaj vse ({n})", "Spremljaj", "Ne spremljaj več", "Spremljan",
    "Ne spremljati več {repo}? Njegovi senzorji in njihova zgodovina bodo odstranjeni iz Home Assistanta.", "Prekliči",
    "Posodabljanje integracije GitHub…", "Spremljani: {added} · Ne spremljajo se več: {removed}",
    "Integracija GitHub jih ne ponuja: {names}", "Napaka: {error}", "Noben repozitorij se ne ujema.", "Odpri na GitHubu",
    "Predlagani repozitoriji", "Vzorci imen, ločeni z vejicami, npr. home-assistant/*. Prazno: vsi.",
    "Predlagaj repozitorije z zvezdico", "Repozitoriji drugih računov, ki ste jih označili z zvezdico, za spremljanje na zavihku Repozitoriji. Vaši so v Moji repozitoriji.",
    "Prezri arhivirane repozitorije", "Arhivirani repozitoriji niso predlagani. Spremljani ostanejo na seznamu.",
    "Obvesti o novih težavah", "Obvesti o novih pull requestih", "Obvesti o novih izdajah",
    "Obvestilo Home Assistant za vsako novo težavo ali pull request spremljanih repozitorijev.",
    "Shrani", "Shranjeno.",
    "Težave", "Pull requesti", "Osveži", "V spremljanih repozitorijih ni odprtih težav.", "V spremljanih repozitorijih ni odprtih pull requestov.", "Spremljajte repozitorije na zavihku Repozitoriji ali Moji repozitoriji, da tukaj vidite njihove težave in pull requeste.", "GitHuba ni bilo mogoče poizvedeti ({error}). Poskusite pozneje.", "Osnutek", "Odobreno", "Zahtevane spremembe", "Potreben pregled", "avtor {author}", "posodobljeno {when}", "Komentarji: {n}", "Vsi repozitoriji", "Odprto: {n}",
    "Zvezdice", "Najnovejša izdaja", "Prikaži ali skrij podrobnosti",
    "Razvrščanje", "Najprej spremljani", "Ime", "Zvezdice", "Odprte težave", "Odprti pull requesti",
    "Poskusi znova",
    "Spremljaj izbrane ({n})", "Izberi {repo}",
    "Interval osveževanja (minute)", "Kako pogosto se odprte težave in pull requesti pridobijo z GitHuba.",
    // My pull requests
    "Moji pull requesti", "Nimate odprtega pull requesta.", "Preverjanja uspešna", "Preverjanja neuspešna", "Preverjanja potekajo",
    // Downloads: row counter + page total
    "Prenosi", "Skupaj prenosov: {n}",
    "Skrij zgornjo vrstico", "Naslovna vrstica izgine, zavihki ostanejo; gumb menija ostane tam, kjer ga prikaže Home Assistant.",
    "Spremljani", "Za spremljanje", "Neshranjene spremembe", "Posodobljeno", "Obvestila", "Osveževanje", "Plošča", "Vzorci imen", "Drugo",
    "Za obravnavo", "Nič za obravnavo v spremljanih repozitorijih", "+ še {n}",
    "Ne", "Za vse", "Za neskrbnike",
    "Zvezdice", "Forki", "Opazovalci", "Težave", "Pull requesti", "Združeni PR", "Razprave", "Prenosi", "Najnovejša izdaja", "Najnovejša oznaka", "Zadnji commit", "Najnovejša težava", "Najnovejši pull request", "Najnovejša razprava", "Račun", "Sledilci", "Sledi", "Javni repozitoriji", "Javni gisti",
    "Kopiraj povezave", "Povezave kopirane",
    "Nov repozitorij", "Ime", "Lastnik", "Prazno: vaš račun ({login}). Ali organizacija, katere član ste.", "Opis", "Teme", "Ločene z vejicami ali presledki: male črke, števke in »-«, največ 20.", "Vidnost", "Javno", "Zasebno", "Ustvari repozitorij", "Ustvarjanje…", "{repo} ustvarjen.", "GitHub CLI prijavljen", "Neveljavno ime: črke, števke, »-«, »_« in ».«, do 100 znakov.", "Neveljaven lastnik: ime uporabnika ali organizacije GitHub.", "Opis: največ 350 znakov, v eni vrstici.", "Teme: male črke, števke in »-«, vsaka do 50 znakov, največ 20.", "Neveljavna vidnost.", "GitHub CLI (gh) ni nameščen na gostitelju Home Assistant.", "GitHub CLI (gh) ni prijavljen: zaženite gh auth login na gostitelju Home Assistant.", "gh ni mogel ustvariti repozitorija: {error}",
    "Spletna stran", "Neobvezno: domača stran repozitorija (https://…).", "Spletna stran: naslov http(s) do 255 znakov.",
    "Novi repozitoriji", "Privzete vrednosti zavihka Nov repozitorij; vsako je tam mogoče spremeniti za repozitorij.", "{name} in {owner} se nadomestita z imenom in lastnikom repozitorija.", "Teme za vsak nov repozitorij (vejice ali presledki).", "Zaščite", "Privzete vrednosti iz Nastavitev.", "Prazen prvi commit na main", "Da veja obstaja pred zaščito (potreben git na gostitelju).", "Samo squash merge", "Squash commit: naslov in opis pull requesta", "Izbriši veje po združitvi", "Dovoli auto-merge", "Brez wikija in projektov", "Zaščiti privzeto vejo", "Ruleset: samo pull requesti, brez force pusha in brisanja; samo squash in linearna zgodovina s »Samo squash merge«.", "Zaščiti oznake v*", "Ruleset: oznak v* ni mogoče izbrisati ali premakniti.", "Kopiraj rulesete iz", "lastnik/repozitorij: njegovi ruleseti nadomestijo zgornja dva. Prazno: zgornja dva.", "Ustvarjen, a nekateri koraki niso uspeli:", "{step}: {error}", "Prazen prvi commit", "Nastavitve združevanja", "Teme", "Ruleset", "Kopiraj rulesete iz: lastnik/repozitorij.",
    "Veje", "{n} starejših od {days} d", "{n} repozitorijev", "Ni vej, starejših od {days} dni, razen privzetih.", "Izberi vse", "Izbriši ({n})", "Izbrišem {n} vej? Tega ni mogoče razveljaviti.", "Izbrisanih vej: {n}.", "Ni bilo mogoče izbrisati: {n}:", "Odprt pull request #{number}", "{n} d", "privzeta veja", "neveljavno ime", "Veje", "Najmanjša starost vej (dnevi)", "Zavihek Veje prikaže veje vaših repozitorijev, razen privzetih, katerih zadnji commit je starejši. 0: vse.",
    "GitHub CLI", "Prijavljen kot {login}.", "gh ni bil najden na gostitelju Home Assistant.", "gh ni prijavljen: {error}", "Potreben za zavihek Nov repozitorij in brisanje vej. V Home Assistant OS postavite gh v /config/.gh/bin in ga prijavite iz dodatka Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Moji repozitoriji", "Zasebno", "Fork", "Arhivirano", "Zadnji push",
    "Še {n} na GitHubu",
    "Izklopljeno", "Nalaganje v ozadju", "Nalaga vaše repozitorije v ozadju v tem intervalu (Izklopljeno: le ob odprtju zavihka). Potrebno za spodnja obvestila.", "Obvestilo za vsako novo težavo, pull request ali izdajo vaših repozitorijev, ob nalaganju v ozadju.",
    "Dodaj repozitorij", "lastnik/repozitorij ali naslov GitHub", "To ni ime repozitorija: lastnik/repozitorij ali naslov github.com.", "Repozitorija ni mogoče najti (ali je zaseben in neberljiv z računom integracije GitHub).", "{repo} se že spremlja.", "{repo} se spremlja.",
    "Skrij arhivirane repozitorije", "Arhivirani repozitoriji se ne prikazujejo v Moji repozitoriji niti v seštevkih.",
    "V vaših repozitorijih ni ničesar za obravnavo",
    "Še ne spremljate nobenega repozitorija drugega računa: izberite predlog ali ga dodajte spodaj.",
    "Moje težave", "V vaših repozitorijih ni odprtih težav.",
  ],
  lv: [
    "GitHub", "Krātuves", "Aktivitāte", "Iestatījumi", "GitHub integrācija", "Ielādē…",
    "GitHub integrācija vēl nav iestatīta. Pievienojiet to ar savu GitHub kontu: šis panelis caur to seko jūsu krātuvēm.",
    "Pievienot GitHub integrāciju",
    "GitHub integrācija nav ielādēta ({state}): sekotās krātuves ir uzskaitītas, lai sekotu jaunām, tai jābūt ielādētai.",
    "GitHub integrācija nevarēja uzskaitīt jūsu krātuves (savienojums vai GitHub API ierobežojums). Mēģiniet vēlāk.",
    "Sekotas: {followed} · Nesekotas: {offered}", "Meklēt krātuvi", "Sekot visām ({n})", "Sekot", "Pārtraukt sekot", "Sekota",
    "Pārtraukt sekot {repo}? Tās sensori un to vēsture tiek noņemti no Home Assistant.", "Atcelt",
    "Atjaunina GitHub integrāciju…", "Sekotas: {added} · Vairs netiek sekotas: {removed}",
    "GitHub integrācija tās nepiedāvā: {names}", "Kļūda: {error}", "Neviena krātuve neatbilst.", "Atvērt GitHub",
    "Ieteiktie repozitoriji", "Nosaukumu paraugi, atdalīti ar komatiem, piem., home-assistant/*. Tukšs: visi.",
    "Ieteikt repozitorijus ar zvaigzni", "Citu kontu repozitoriji, kurus atzīmējāt ar zvaigzni, sekošanai cilnē Repozitoriji. Jūsējie ir sadaļā Mani repozitoriji.",
    "Ignorēt arhivētās krātuves", "Arhivētie repozitoriji netiek ieteikti. Sekotie paliek sarakstā.",
    "Paziņot par jaunām problēmām", "Paziņot par jauniem pull pieprasījumiem", "Paziņot par jauniem laidieniem",
    "Home Assistant paziņojums par katru jaunu sekoto krātuvju problēmu vai pull pieprasījumu.",
    "Saglabāt", "Saglabāts.",
    "Problēmas", "Pull pieprasījumi", "Atsvaidzināt", "Sekotajās krātuvēs nav atvērtu problēmu.", "Sekotajās krātuvēs nav atvērtu pull pieprasījumu.", "Sekojiet repozitorijiem cilnē Repozitoriji vai Mani repozitoriji, lai šeit redzētu to problēmas un pull pieprasījumus.", "GitHub nevarēja vaicāt ({error}). Mēģiniet vēlāk.", "Melnraksts", "Apstiprināts", "Pieprasītas izmaiņas", "Nepieciešama pārskatīšana", "autors {author}", "atjaunināts {when}", "Komentāri: {n}", "Visas krātuves", "Atvērti: {n}",
    "Zvaigznes", "Jaunākais laidiens", "Rādīt vai paslēpt informāciju",
    "Kārtošana", "Vispirms sekotās", "Nosaukums", "Zvaigznes", "Atvērtās problēmas", "Atvērtie pull pieprasījumi",
    "Mēģināt vēlreiz",
    "Sekot atlasītajām ({n})", "Atlasīt {repo}",
    "Atsvaidzināšanas intervāls (minūtes)", "Cik bieži atvērtās problēmas un pull pieprasījumi tiek iegūti no GitHub.",
    // My pull requests
    "Mani pull pieprasījumi", "Jums nav neviena atvērta pull pieprasījuma.", "Pārbaudes nokārtotas", "Pārbaudes neizdevās", "Pārbaudes norisinās",
    // Downloads: row counter + page total
    "Lejupielādes", "Lejupielādes kopā: {n}",
    "Paslēpt augšējo joslu", "Virsraksta josla pazūd, cilnes paliek; izvēlnes poga paliek tur, kur to rāda Home Assistant.",
    "Sekotie", "Sekot", "Nesaglabātas izmaiņas", "Aktuāls", "Paziņojumi", "Atsvaidzināšana", "Panelis", "Nosaukumu paraugi", "Cits",
    "Jāapstrādā", "Sekotajos repozitorijos nav nekā, ko apstrādāt", "+ vēl {n}",
    "Nē", "Visiem", "Ne-administratoriem",
    "Zvaigznes", "Forki", "Vērotāji", "Problēmas", "Pull pieprasījumi", "Apvienotie PR", "Diskusijas", "Lejupielādes", "Jaunākais laidiens", "Jaunākā birka", "Pēdējais commit", "Jaunākā problēma", "Jaunākais pull pieprasījums", "Jaunākā diskusija", "Konts", "Sekotāji", "Seko", "Publiskās krātuves", "Publiskie gist",
    "Kopēt saites", "Saites nokopētas",
    "Jauns repozitorijs", "Nosaukums", "Īpašnieks", "Tukšs: jūsu konts ({login}). Vai organizācija, kurai piederat.", "Apraksts", "Tēmas", "Atdalītas ar komatiem vai atstarpēm: mazie burti, cipari un “-”, ne vairāk kā 20.", "Redzamība", "Publisks", "Privāts", "Izveidot repozitoriju", "Izveido…", "{repo} izveidots.", "GitHub CLI pieteicies", "Nederīgs nosaukums: burti, cipari, “-”, “_” un “.”, līdz 100 rakstzīmēm.", "Nederīgs īpašnieks: GitHub lietotāja vai organizācijas nosaukums.", "Apraksts: ne vairāk kā 350 rakstzīmes, vienā rindā.", "Tēmas: mazie burti, cipari un “-”, katra līdz 50 rakstzīmēm, ne vairāk kā 20.", "Nederīga redzamība.", "GitHub CLI (gh) nav instalēts Home Assistant resursdatorā.", "GitHub CLI (gh) nav pieteicies: palaidiet gh auth login Home Assistant resursdatorā.", "gh neizdevās izveidot repozitoriju: {error}",
    "Tīmekļa vietne", "Neobligāti: repozitorija mājaslapa (https://…).", "Tīmekļa vietne: http(s) adrese līdz 255 rakstzīmēm.",
    "Jauni repozitoriji", "Cilnes Jauns repozitorijs noklusējuma vērtības; katru tur var mainīt repozitorijam.", "{name} un {owner} tiek aizstāti ar repozitorija nosaukumu un īpašnieku.", "Tēmas katram jaunam repozitorijam (komati vai atstarpes).", "Aizsardzība", "Noklusējuma vērtības no Iestatījumiem.", "Tukšs pirmais commit zarā main", "Lai zars pastāvētu pirms aizsardzības (nepieciešams git resursdatorā).", "Tikai squash merge", "Squash commit: pull request nosaukums un apraksts", "Dzēst zarus pēc apvienošanas", "Atļaut auto-merge", "Bez wiki un projektiem", "Aizsargāt noklusējuma zaru", "Ruleset: tikai pull request, bez force push un dzēšanas; tikai squash un lineāra vēsture ar “Tikai squash merge”.", "Aizsargāt v* tagus", "Ruleset: v* tagus nevar ne dzēst, ne pārvietot.", "Kopēt rulesets no", "īpašnieks/repozitorijs: tā rulesets aizstāj abus iepriekšējos. Tukšs: abi iepriekšējie.", "Izveidots, bet daži soļi neizdevās:", "{step}: {error}", "Tukšs pirmais commit", "Apvienošanas iestatījumi", "Tēmas", "Ruleset", "Kopēt rulesets no: īpašnieks/repozitorijs.",
    "Zari", "{n} vecāki par {days} d", "{n} repozitoriji", "Nav zaru, kas vecāki par {days} dienām, izņemot noklusējuma zarus.", "Atlasīt visus", "Dzēst ({n})", "Dzēst {n} zarus? To nevar atsaukt.", "Izdzēsti zari: {n}.", "Neizdevās izdzēst: {n}:", "Atvērts pull request #{number}", "{n} d", "noklusējuma zars", "nederīgs nosaukums", "Zari", "Zaru minimālais vecums (dienas)", "Cilne Zari parāda jūsu repozitoriju zarus, izņemot noklusējuma zarus, kuru pēdējais commit ir vecāks. 0: visi.",
    "GitHub CLI", "Pieteicies kā {login}.", "gh nav atrasts Home Assistant resursdatorā.", "gh nav pieteicies: {error}", "Nepieciešams cilnei Jauns repozitorijs un zaru dzēšanai. Home Assistant OS ievietojiet gh mapē /config/.gh/bin un piesakieties no papildinājuma Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Mani repozitoriji", "Privāts", "Fork", "Arhivēts", "Pēdējais push",
    "Vēl {n} GitHub",
    "Izslēgts", "Ielāde fonā", "Ielādē jūsu repozitorijus fonā ar šo intervālu (Izslēgts: tikai atverot cilni). Nepieciešams tālāk esošajiem paziņojumiem.", "Paziņojums par katru jaunu problēmu, pull pieprasījumu vai laidienu jūsu repozitorijos, ielādējot fonā.",
    "Pievienot repozitoriju", "īpašnieks/repozitorijs vai GitHub adrese", "Tas nav repozitorija nosaukums: īpašnieks/repozitorijs vai github.com adrese.", "Repozitorijs nav atrasts (vai ir privāts un nav lasāms ar GitHub integrācijas kontu).", "{repo} jau tiek sekots.", "{repo} tiek sekots.",
    "Slēpt arhivētos repozitorijus", "Arhivētie repozitoriji vairs netiek rādīti sadaļā Mani repozitoriji un kopsummās.",
    "Jūsu repozitorijos nav nekā, kas jāapstrādā",
    "Vēl netiek sekots nevienam cita konta repozitorijam: izvēlieties ieteikumu vai pievienojiet to zemāk.",
    "Manas problēmas", "Jūsu repozitorijos nav atvērtu problēmu.",
  ],
  el: [
    "GitHub", "Αποθετήρια", "Δραστηριότητα", "Ρυθμίσεις", "Ενσωμάτωση GitHub", "Φόρτωση…",
    "Η ενσωμάτωση GitHub δεν έχει ρυθμιστεί ακόμη. Προσθέστε τη με τον λογαριασμό σας GitHub: αυτός ο πίνακας παρακολουθεί τα αποθετήριά σας μέσω αυτής.",
    "Προσθήκη της ενσωμάτωσης GitHub",
    "Η ενσωμάτωση GitHub δεν έχει φορτωθεί ({state}): τα παρακολουθούμενα αποθετήρια εμφανίζονται, για νέα πρέπει να είναι φορτωμένη.",
    "Η ενσωμάτωση GitHub δεν μπόρεσε να εμφανίσει τα αποθετήριά σας (σύνδεση ή όριο του API του GitHub). Δοκιμάστε αργότερα.",
    "Παρακολουθούνται: {followed} · Δεν παρακολουθούνται: {offered}", "Αναζήτηση αποθετηρίου", "Παρακολούθηση όλων ({n})", "Παρακολούθηση", "Διακοπή παρακολούθησης", "Παρακολουθείται",
    "Διακοπή παρακολούθησης του {repo}; Οι αισθητήρες του και το ιστορικό τους αφαιρούνται από το Home Assistant.", "Ακύρωση",
    "Ενημέρωση της ενσωμάτωσης GitHub…", "Παρακολουθούνται: {added} · Δεν παρακολουθούνται πλέον: {removed}",
    "Δεν προτείνονται από την ενσωμάτωση GitHub: {names}", "Σφάλμα: {error}", "Κανένα αποθετήριο δεν ταιριάζει.", "Άνοιγμα στο GitHub",
    "Προτεινόμενα αποθετήρια", "Μοτίβα ονομάτων χωρισμένα με κόμματα, π.χ. home-assistant/*. Κενό: όλα.",
    "Πρόταση αποθετηρίων με αστέρι", "Τα αποθετήρια άλλων λογαριασμών που σημειώσατε με αστέρι, για παρακολούθηση στην καρτέλα Αποθετήρια. Τα δικά σας είναι στα Τα αποθετήριά μου.",
    "Παράβλεψη αρχειοθετημένων αποθετηρίων", "Τα αρχειοθετημένα αποθετήρια δεν προτείνονται. Όσα παρακολουθούνται μένουν στη λίστα.",
    "Ειδοποίηση για νέα ζητήματα", "Ειδοποίηση για νέα pull requests", "Ειδοποίηση για νέες εκδόσεις",
    "Μια ειδοποίηση Home Assistant για κάθε νέο ζήτημα ή pull request των παρακολουθούμενων αποθετηρίων.",
    "Αποθήκευση", "Αποθηκεύτηκε.",
    "Ζητήματα", "Pull requests", "Ανανέωση", "Κανένα ανοιχτό ζήτημα στα παρακολουθούμενα αποθετήρια.", "Κανένα ανοιχτό pull request στα παρακολουθούμενα αποθετήρια.", "Παρακολουθήστε αποθετήρια στην καρτέλα Αποθετήρια ή Τα αποθετήριά μου για να βλέπετε εδώ τα ζητήματα και τα pull requests τους.", "Δεν ήταν δυνατή η επικοινωνία με το GitHub ({error}). Δοκιμάστε αργότερα.", "Πρόχειρο", "Εγκρίθηκε", "Ζητήθηκαν αλλαγές", "Απαιτείται έλεγχος", "από {author}", "ενημερώθηκε {when}", "Σχόλια: {n}", "Όλα τα αποθετήρια", "Ανοιχτά: {n}",
    "Αστέρια", "Τελευταία έκδοση", "Εμφάνιση ή απόκρυψη λεπτομερειών",
    "Ταξινόμηση", "Πρώτα τα παρακολουθούμενα", "Όνομα", "Αστέρια", "Ανοιχτά ζητήματα", "Ανοιχτά pull requests",
    "Δοκιμή ξανά",
    "Παρακολούθηση επιλεγμένων ({n})", "Επιλογή {repo}",
    "Διάστημα ανανέωσης (λεπτά)", "Πόσο συχνά ανακτώνται από το GitHub τα ανοιχτά ζητήματα και pull requests.",
    // My pull requests
    "Τα pull requests μου", "Δεν έχετε κανένα ανοιχτό pull request.", "Έλεγχοι επιτυχείς", "Έλεγχοι απέτυχαν", "Έλεγχοι σε εξέλιξη",
    // Downloads: row counter + page total
    "Λήψεις", "Σύνολο λήψεων: {n}",
    "Απόκρυψη της επάνω γραμμής", "Η γραμμή τίτλου φεύγει, οι καρτέλες μένουν· το κουμπί μενού μένει όπου το δείχνει το Home Assistant.",
    "Παρακολουθούμενα", "Προς παρακολούθηση", "Μη αποθηκευμένες αλλαγές", "Ενημερωμένο", "Ειδοποιήσεις", "Ανανέωση", "Πίνακας", "Μοτίβα ονομάτων", "Άλλο",
    "Προς χειρισμό", "Τίποτα προς χειρισμό στα αποθετήρια που ακολουθείτε", "+ {n} ακόμη",
    "Όχι", "Για όλους", "Για μη διαχειριστές",
    "Αστέρια", "Forks", "Παρατηρητές", "Ζητήματα", "Pull requests", "Συγχωνευμένα PR", "Συζητήσεις", "Λήψεις", "Τελευταία έκδοση", "Τελευταία ετικέτα", "Τελευταίο commit", "Τελευταίο ζήτημα", "Τελευταίο pull request", "Τελευταία συζήτηση", "Λογαριασμός", "Ακόλουθοι", "Ακολουθεί", "Δημόσια αποθετήρια", "Δημόσια gists",
    "Αντιγραφή συνδέσμων", "Οι σύνδεσμοι αντιγράφηκαν",
    "Νέο αποθετήριο", "Όνομα", "Κάτοχος", "Κενό: ο λογαριασμός σας ({login}). Ή ένας οργανισμός στον οποίο ανήκετε.", "Περιγραφή", "Θέματα", "Χωρισμένα με κόμματα ή κενά: πεζά γράμματα, ψηφία και «-», έως 20.", "Ορατότητα", "Δημόσιο", "Ιδιωτικό", "Δημιουργία αποθετηρίου", "Δημιουργία…", "Το {repo} δημιουργήθηκε.", "GitHub CLI συνδεδεμένο", "Μη έγκυρο όνομα: γράμματα, ψηφία, «-», «_» και «.», έως 100 χαρακτήρες.", "Μη έγκυρος κάτοχος: όνομα χρήστη ή οργανισμού GitHub.", "Περιγραφή: έως 350 χαρακτήρες, σε μία γραμμή.", "Θέματα: πεζά γράμματα, ψηφία και «-», έως 50 χαρακτήρες το καθένα, έως 20.", "Μη έγκυρη ορατότητα.", "Το GitHub CLI (gh) δεν είναι εγκατεστημένο στον κεντρικό υπολογιστή του Home Assistant.", "Το GitHub CLI (gh) δεν είναι συνδεδεμένο: εκτελέστε gh auth login στον κεντρικό υπολογιστή του Home Assistant.", "Το gh δεν μπόρεσε να δημιουργήσει το αποθετήριο: {error}",
    "Ιστότοπος", "Προαιρετικό: η αρχική σελίδα του αποθετηρίου (https://…).", "Ιστότοπος: διεύθυνση http(s) έως 255 χαρακτήρες.",
    "Νέα αποθετήρια", "Προεπιλογές της καρτέλας Νέο αποθετήριο· η καθεμία αλλάζει εκεί για ένα αποθετήριο.", "Τα {name} και {owner} αντικαθίστανται από το όνομα και τον κάτοχο του αποθετηρίου.", "Θέματα για κάθε νέο αποθετήριο (κόμματα ή κενά).", "Προστασίες", "Προεπιλογές από τις Ρυθμίσεις.", "Αρχικό κενό commit στο main", "Ώστε ο κλάδος να υπάρχει πριν προστατευτεί (απαιτεί git στον κεντρικό υπολογιστή).", "Μόνο squash merge", "Squash commit: τίτλος και περιγραφή του pull request", "Διαγραφή κλάδων μετά τη συγχώνευση", "Να επιτρέπεται το auto-merge", "Χωρίς wiki και έργα", "Προστασία του προεπιλεγμένου κλάδου", "Ruleset: μόνο pull requests, χωρίς force push ή διαγραφή· μόνο squash και γραμμικό ιστορικό με «Μόνο squash merge».", "Προστασία των ετικετών v*", "Ruleset: οι ετικέτες v* δεν διαγράφονται ούτε μετακινούνται.", "Αντιγραφή rulesets από", "κάτοχος/αποθετήριο: τα rulesets του αντικαθιστούν τα δύο παραπάνω. Κενό: τα δύο παραπάνω.", "Δημιουργήθηκε, αλλά κάποια βήματα απέτυχαν:", "{step}: {error}", "Αρχικό κενό commit", "Ρυθμίσεις συγχώνευσης", "Θέματα", "Ruleset", "Αντιγραφή rulesets από: κάτοχος/αποθετήριο.",
    "Κλάδοι", "{n} παλαιότεροι από {days} ημ.", "{n} αποθετήρια", "Κανένας κλάδος παλαιότερος από {days} ημέρες, εκτός των προεπιλεγμένων.", "Επιλογή όλων", "Διαγραφή ({n})", "Διαγραφή {n} κλάδων; Δεν αναιρείται.", "Διαγράφηκαν {n} κλάδοι.", "{n} δεν διαγράφηκαν:", "Ανοιχτό pull request #{number}", "{n} ημ.", "προεπιλεγμένος κλάδος", "μη έγκυρο όνομα", "Κλάδοι", "Ελάχιστη ηλικία κλάδων (ημέρες)", "Η καρτέλα Κλάδοι δείχνει τους κλάδους των αποθετηρίων σας, εκτός των προεπιλεγμένων, των οποίων το τελευταίο commit είναι παλαιότερο. 0: όλοι.",
    "GitHub CLI", "Συνδεδεμένος ως {login}.", "Το gh δεν βρέθηκε στον κεντρικό υπολογιστή του Home Assistant.", "Το gh δεν είναι συνδεδεμένο: {error}", "Χρειάζεται για την καρτέλα Νέο αποθετήριο και τη διαγραφή κλάδων. Στο Home Assistant OS, βάλτε το gh στο /config/.gh/bin και συνδεθείτε από το πρόσθετο Terminal & SSH: GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login",
    "Τα αποθετήριά μου", "Ιδιωτικό", "Fork", "Αρχειοθετημένο", "Τελευταίο push",
    "{n} ακόμη στο GitHub",
    "Ανενεργό", "Φόρτωση στο παρασκήνιο", "Φορτώνει τα αποθετήριά σας στο παρασκήνιο με αυτό το διάστημα (Ανενεργό: μόνο όταν ανοίγει η καρτέλα). Απαιτείται για τις παρακάτω ειδοποιήσεις.", "Μια ειδοποίηση για κάθε νέο ζήτημα, pull request ή έκδοση των αποθετηρίων σας, από τη φόρτωση στο παρασκήνιο.",
    "Προσθήκη αποθετηρίου", "ιδιοκτήτης/αποθετήριο ή διεύθυνση GitHub", "Δεν είναι όνομα αποθετηρίου: ιδιοκτήτης/αποθετήριο ή διεύθυνση github.com.", "Το αποθετήριο δεν βρέθηκε (ή είναι ιδιωτικό και μη αναγνώσιμο με τον λογαριασμό της ενσωμάτωσης GitHub).", "Το {repo} παρακολουθείται ήδη.", "Το {repo} παρακολουθείται.",
    "Απόκρυψη αρχειοθετημένων αποθετηρίων", "Τα αρχειοθετημένα αποθετήρια δεν εμφανίζονται στα Τα αποθετήριά μου ούτε στα σύνολα.",
    "Τίποτα προς διεκπεραίωση στα αποθετήριά σας",
    "Δεν παρακολουθείτε ακόμη αποθετήριο άλλου λογαριασμού: επιλέξτε μια πρόταση ή προσθέστε ένα παρακάτω.",
    "Τα ζητήματά μου", "Κανένα ανοιχτό ζήτημα στα αποθετήριά σας.",
  ],
};

const GITHUB_PANEL_STRINGS = Object.fromEntries(
  Object.entries(GITHUB_PANEL_TRANSLATIONS).map(([l, list]) => [l, Object.fromEntries(GITHUB_PANEL_KEYS.map((k, i) => [k, list[i]]))]),
);

// The top bar choice: off, all (hidden for everyone) or non_admin; a switch saved by an older version: on, for everyone
const githubPanelHideMode = (value) =>
  value === true ? "all" : value === "all" || value === "non_admin" ? value : "off";

const githubPanelEsc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// A selector finding again, after a redraw, the control that had the focus (its tag, first class and data-*), or null.
const githubPanelFocusKey = (el) => {
  const q = (v) => String(v).replace(/["\\]/g, "\\$&");
  const attrs = [...(el.attributes || [])].filter((a) => a.name.startsWith("data-")).map((a) => `[${a.name}="${q(a.value)}"]`);
  const cls = el.classList?.[0] ? `[class~="${q(el.classList[0])}"]` : "";
  return attrs.length || cls ? `${el.localName}${cls}${attrs.join("")}` : null;
};

// Sets `node`'s markup only when `html` differs from the markup it was last given (the browser's own serialisation
// never matches the string: `<path/>` reads back `<path></path>`), so that a Home Assistant update with nothing new
// leaves the page alone. Returns true when the node was rewritten.
const githubPanelSetHtml = (node, html) => {
  if (!node || node._ghHtml === html) return false;
  node._ghHtml = html;
  node.innerHTML = html;
  return true;
};

// Redraws `host` with `draw` keeping the page where it was scrolled and the focus on the same control: Safari (no
// scroll anchoring) sent the page back to the top when a tab was rebuilt under the pointer. Every scrolled ancestor,
// across the shadow roots up to the document, gets its position back.
const githubPanelKeepView = (host, draw) => {
  const scrolled = [];
  for (let n = host; n; n = n.parentNode || n.host) if (n.nodeType === 1 && n.scrollTop > 0) scrolled.push([n, n.scrollTop]);
  const root = host.getRootNode?.();
  const active = root?.activeElement;
  const key = active && host.contains?.(active) && active.type !== "search" ? githubPanelFocusKey(active) : null;
  draw();
  if (key) host.querySelector?.(key)?.focus?.({ preventScroll: true });
  if (!scrolled.length) return;
  for (const [n, top] of scrolled) if (n.scrollTop !== top) n.scrollTop = top;
  // A jump back to the top after the redraw (the browser settling the layout) is undone too; a scroll by the user is not
  if (typeof requestAnimationFrame === "function")
    requestAnimationFrame(() => {
      for (const [n, top] of scrolled) if (n.scrollTop === 0) n.scrollTop = top;
    });
};

// mdi paths used by the panel (ha-icon is avoided so that the screenshots and tests need no frontend)
const GITHUB_PANEL_ICONS = {
  code: "M8,3A2,2 0 0,0 6,5V9A2,2 0 0,1 4,11H3V13H4A2,2 0 0,1 6,15V19A2,2 0 0,0 8,21H10V19H8V14A2,2 0 0,0 6,12A2,2 0 0,0 8,10V5H10V3M16,3A2,2 0 0,1 18,5V9A2,2 0 0,0 20,11H21V13H20A2,2 0 0,0 18,15V19A2,2 0 0,1 16,21H14V19H16V14A2,2 0 0,1 18,12A2,2 0 0,1 16,10V5H14V3H16Z",
  open: "M14,3V5H17.59L7.76,14.83L9.17,16.24L19,6.41V10H21V3M19,19H5V5H12V3H5C3.89,3 3,3.9 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V12H19V19Z",
  cog: "M12,15.5A3.5,3.5 0 0,1 8.5,12A3.5,3.5 0 0,1 12,8.5A3.5,3.5 0 0,1 15.5,12A3.5,3.5 0 0,1 12,15.5M19.43,12.97C19.47,12.65 19.5,12.33 19.5,12C19.5,11.67 19.47,11.34 19.43,11L21.54,9.37C21.73,9.22 21.78,8.95 21.66,8.73L19.66,5.27C19.54,5.05 19.27,4.96 19.05,5.05L16.56,6.05C16.04,5.66 15.5,5.32 14.87,5.07L14.5,2.42C14.46,2.18 14.25,2 14,2H10C9.75,2 9.54,2.18 9.5,2.42L9.13,5.07C8.5,5.32 7.96,5.66 7.44,6.05L4.95,5.05C4.73,4.96 4.46,5.05 4.34,5.27L2.34,8.73C2.21,8.95 2.27,9.22 2.46,9.37L4.57,11C4.53,11.34 4.5,11.67 4.5,12C4.5,12.33 4.53,12.65 4.57,12.97L2.46,14.63C2.27,14.78 2.21,15.05 2.34,15.27L4.34,18.73C4.46,18.95 4.73,19.03 4.95,18.95L7.44,17.94C7.96,18.34 8.5,18.68 9.13,18.93L9.5,21.58C9.54,21.82 9.75,22 10,22H14C14.25,22 14.46,21.82 14.5,21.58L14.87,18.93C15.5,18.67 16.04,18.34 16.56,17.94L19.05,18.95C19.27,19.03 19.54,18.95 19.66,18.73L21.66,15.27C21.78,15.05 21.73,14.78 21.54,14.63L19.43,12.97Z",
  plus: "M19,13H13V19H11V13H5V11H11V5H13V11H19V13Z",
  branch: "M13,14C9.64,14 8.54,15.35 8.18,16.24C9.25,16.7 10,17.76 10,19A3,3 0 0,1 7,22A3,3 0 0,1 4,19C4,17.69 4.83,16.58 6,16.17V7.83C4.83,7.42 4,6.31 4,5A3,3 0 0,1 7,2A3,3 0 0,1 10,5C10,6.31 9.17,7.42 8,7.83V13.12C8.88,12.47 10.16,12 12,12C14.67,12 15.56,10.66 15.85,9.77C14.77,9.32 14,8.25 14,7A3,3 0 0,1 17,4A3,3 0 0,1 20,7C20,8.34 19.12,9.5 17.91,9.86C17.65,11.29 16.68,14 13,14M7,18A1,1 0 0,0 6,19A1,1 0 0,0 7,20A1,1 0 0,0 8,19A1,1 0 0,0 7,18M7,4A1,1 0 0,0 6,5A1,1 0 0,0 7,6A1,1 0 0,0 8,5A1,1 0 0,0 7,4M17,6A1,1 0 0,0 16,7A1,1 0 0,0 17,8A1,1 0 0,0 18,7A1,1 0 0,0 17,6Z",
  check: "M21,7L9,19L3.5,13.5L4.91,12.09L9,16.17L19.59,5.59L21,7Z",
  copy: "M19,21H8V7H19M19,5H8A2,2 0 0,0 6,7V21A2,2 0 0,0 8,23H19A2,2 0 0,0 21,21V7A2,2 0 0,0 19,5M16,1H4A2,2 0 0,0 2,3V17H4V3H16V1Z",
  issue: "M12,20A8,8 0 0,1 4,12A8,8 0 0,1 12,4A8,8 0 0,1 20,12A8,8 0 0,1 12,20M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2M12,9.5A2.5,2.5 0 0,0 9.5,12A2.5,2.5 0 0,0 12,14.5A2.5,2.5 0 0,0 14.5,12A2.5,2.5 0 0,0 12,9.5Z",
  pr: "M6,3A3,3 0 0,1 9,6C9,7.31 8.17,8.42 7,8.83V15.17C8.17,15.58 9,16.69 9,18A3,3 0 0,1 6,21A3,3 0 0,1 3,18C3,16.69 3.83,15.58 5,15.17V8.83C3.83,8.42 3,7.31 3,6A3,3 0 0,1 6,3M6,5A1,1 0 0,0 5,6A1,1 0 0,0 6,7A1,1 0 0,0 7,6A1,1 0 0,0 6,5M6,17A1,1 0 0,0 5,18A1,1 0 0,0 6,19A1,1 0 0,0 7,18A1,1 0 0,0 6,17M21,18A3,3 0 0,1 18,21A3,3 0 0,1 15,18C15,16.69 15.83,15.58 17,15.17V7H15V10.25L10.75,6L15,1.75V5H17A2,2 0 0,1 19,7V15.17C20.17,15.58 21,16.69 21,18M18,17A1,1 0 0,0 17,18A1,1 0 0,0 18,19A1,1 0 0,0 19,18A1,1 0 0,0 18,17Z",
  chevron: "M8.59,16.58L13.17,12L8.59,7.41L10,6L16,12L10,18L8.59,16.58Z",
  star: "M12,17.27L18.18,21L16.54,13.97L22,9.24L14.81,8.62L12,2L9.19,8.62L2,9.24L7.45,13.97L5.82,21L12,17.27Z",
  tag: "M5.5,7A1.5,1.5 0 0,1 4,5.5A1.5,1.5 0 0,1 5.5,4A1.5,1.5 0 0,1 7,5.5A1.5,1.5 0 0,1 5.5,7M21.41,11.58L12.41,2.58C12.05,2.22 11.55,2 11,2H4C2.89,2 2,2.89 2,4V11C2,11.55 2.22,12.05 2.59,12.41L11.58,21.41C11.95,21.77 12.45,22 13,22C13.55,22 14.05,21.77 14.41,21.41L21.41,14.41C21.78,14.05 22,13.55 22,13C22,12.44 21.77,11.94 21.41,11.58Z",
  comment: "M9,22A1,1 0 0,1 8,21V18H4A2,2 0 0,1 2,16V4C2,2.89 2.9,2 4,2H20A2,2 0 0,1 22,4V16A2,2 0 0,1 20,18H13.9L10.2,21.71C10,21.9 9.75,22 9.5,22V22H9Z",
  refresh: "M17.65,6.35C16.2,4.9 14.21,4 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20C15.73,20 18.84,17.45 19.73,14H17.65C16.83,16.33 14.61,18 12,18A6,6 0 0,1 6,12A6,6 0 0,1 12,6C13.66,6 15.14,6.69 16.22,7.78L13,11H20V4L17.65,6.35Z",
  download: "M5,20H19V18H5M19,9H15V3H9V9H5L12,16L19,9Z",
  search: "M9.5,3A6.5,6.5 0 0,1 16,9.5C16,11.11 15.41,12.59 14.44,13.73L14.71,14H15.5L20.5,19L19,20.5L14,15.5V14.71L13.73,14.44C12.59,15.41 11.11,16 9.5,16A6.5,6.5 0 0,1 3,9.5A6.5,6.5 0 0,1 9.5,3M9.5,5C7,5 5,7 5,9.5C5,12 7,14 9.5,14C12,14 14,12 14,9.5C14,7 12,5 9.5,5Z",
  // The unfolded repository's counters and latest activity, and the account
  fork: "M6,2A3,3 0 0,1 9,5C9,6.28 8.19,7.38 7.06,7.81C7.15,8.27 7.39,8.83 8,9.63C9,10.92 11,12.83 12,14.17C13,12.83 15,10.92 16,9.63C16.61,8.83 16.85,8.27 16.94,7.81C15.81,7.38 15,6.28 15,5A3,3 0 0,1 18,2A3,3 0 0,1 21,5C21,6.32 20.14,7.45 18.95,7.85C18.87,8.37 18.64,9 18,9.83C17,11.17 15,13.08 14,14.38C13.39,15.17 13.15,15.73 13.06,16.19C14.19,16.62 15,17.72 15,19A3,3 0 0,1 12,22A3,3 0 0,1 9,19C9,17.72 9.81,16.62 10.94,16.19C10.85,15.73 10.61,15.17 10,14.38C9,13.08 7,11.17 6,9.83C5.36,9 5.13,8.37 5.05,7.85C3.86,7.45 3,6.32 3,5A3,3 0 0,1 6,2M6,4A1,1 0 0,0 5,5A1,1 0 0,0 6,6A1,1 0 0,0 7,5A1,1 0 0,0 6,4M18,4A1,1 0 0,0 17,5A1,1 0 0,0 18,6A1,1 0 0,0 19,5A1,1 0 0,0 18,4M12,18A1,1 0 0,0 11,19A1,1 0 0,0 12,20A1,1 0 0,0 13,19A1,1 0 0,0 12,18Z",
  eye: "M12,9A3,3 0 0,0 9,12A3,3 0 0,0 12,15A3,3 0 0,0 15,12A3,3 0 0,0 12,9M12,17A5,5 0 0,1 7,12A5,5 0 0,1 12,7A5,5 0 0,1 17,12A5,5 0 0,1 12,17M12,4.5C7,4.5 2.73,7.61 1,12C2.73,16.39 7,19.5 12,19.5C17,19.5 21.27,16.39 23,12C21.27,7.61 17,4.5 12,4.5Z",
  merge: "M7,3A3,3 0 0,1 10,6C10,7.29 9.19,8.39 8.04,8.81C8.58,13.81 13.08,14.77 15.19,14.96C15.61,13.81 16.71,13 18,13A3,3 0 0,1 21,16A3,3 0 0,1 18,19C16.69,19 15.57,18.16 15.16,17C10.91,16.8 9.44,15.19 8,13.39V15.17C9.17,15.58 10,16.69 10,18A3,3 0 0,1 7,21A3,3 0 0,1 4,18C4,16.69 4.83,15.58 6,15.17V8.83C4.83,8.42 4,7.31 4,6A3,3 0 0,1 7,3M7,5A1,1 0 0,0 6,6A1,1 0 0,0 7,7A1,1 0 0,0 8,6A1,1 0 0,0 7,5M7,17A1,1 0 0,0 6,18A1,1 0 0,0 7,19A1,1 0 0,0 8,18A1,1 0 0,0 7,17M18,15A1,1 0 0,0 17,16A1,1 0 0,0 18,17A1,1 0 0,0 19,16A1,1 0 0,0 18,15Z",
  forum: "M17,12V3A1,1 0 0,0 16,2H3A1,1 0 0,0 2,3V17L6,13H16A1,1 0 0,0 17,12M21,6H19V15H6V17A1,1 0 0,0 7,18H18L22,22V7A1,1 0 0,0 21,6Z",
  release: "M12,2L3,7V17L12,22L21,17V7L12,2M12,4.31L18.47,7.9L12,11.5L5.53,7.9L12,4.31M5,9.6L11,12.94V19.6L5,16.27V9.6M13,19.6V12.94L19,9.6V16.27L13,19.6Z",
  commit: "M17,12C17,14.42 15.28,16.44 13,16.9V21H11V16.9C8.72,16.44 7,14.42 7,12C7,9.58 8.72,7.56 11,7.1V3H13V7.1C15.28,7.56 17,9.58 17,12M12,9A3,3 0 0,0 9,12A3,3 0 0,0 12,15A3,3 0 0,0 15,12A3,3 0 0,0 12,9Z",
  group: "M12,5.5A3.5,3.5 0 0,1 15.5,9A3.5,3.5 0 0,1 12,12.5A3.5,3.5 0 0,1 8.5,9A3.5,3.5 0 0,1 12,5.5M5,8C5.56,8 6.08,8.15 6.53,8.42C6.38,9.85 6.8,11.27 7.66,12.38C7.16,13.34 6.16,14 5,14A3,3 0 0,1 2,11A3,3 0 0,1 5,8M19,8A3,3 0 0,1 22,11A3,3 0 0,1 19,14C17.84,14 16.84,13.34 16.34,12.38C17.2,11.27 17.62,9.85 17.47,8.42C17.92,8.15 18.44,8 19,8M5.5,18.25C5.5,16.18 8.41,14.5 12,14.5C15.59,14.5 18.5,16.18 18.5,18.25V20H5.5V18.25M0,20V18.5C0,17.11 1.89,15.94 4.45,15.6C3.86,16.28 3.5,17.22 3.5,18.25V20H0M24,20H20.5V18.25C20.5,17.22 20.14,16.28 19.55,15.6C22.11,15.94 24,17.11 24,18.5V20Z",
  account: "M12,4A4,4 0 0,1 16,8A4,4 0 0,1 12,12A4,4 0 0,1 8,8A4,4 0 0,1 12,4M12,14C16.42,14 20,15.79 20,18V20H4V18C4,15.79 7.58,14 12,14Z",
};
// The tabs' illustrated banner (90 px, as the headers of the ha-* cards): a desk with a screen showing a branch
// graph (the latest commit breathing), a mug and a plant on a parquet strip; night colours with a dark theme.
const GITHUB_PANEL_SCENE = `<svg class="scene" viewBox="0 0 360 80" preserveAspectRatio="xMaxYMax meet" aria-hidden="true" focusable="false">
<rect class="s-desk" x="90" y="56" width="200" height="5" rx="1"/><rect class="s-deskd" x="98" y="61" width="5" height="19"/><rect class="s-deskd" x="277" y="61" width="5" height="19"/>
<rect class="s-mon" x="140" y="8" width="96" height="44" rx="4"/><rect class="s-scr" x="144" y="12" width="88" height="34" rx="2"/><rect class="s-mon" x="183" y="52" width="10" height="4"/>
<path d="M152 29H222" stroke="#8957e5" stroke-width="2.2" fill="none"/><path d="M168 29C174 29 174 20 180 20H200C206 20 206 29 212 29" stroke="#43a047" stroke-width="2.2" fill="none"/>
<circle cx="152" cy="29" r="3.2" fill="#8957e5"/><circle cx="168" cy="29" r="3.2" fill="#8957e5"/><circle cx="186" cy="20" r="3.2" fill="#43a047"/><circle cx="198" cy="20" r="3.2" fill="#43a047"/><circle cx="212" cy="29" r="3.2" fill="#8957e5"/>
<circle class="s-pulse" cx="222" cy="29" r="3.6" fill="none" stroke="#8957e5" stroke-width="2"/>
<rect class="s-mug" x="250" y="44" width="12" height="12" rx="2" stroke-width="1.4"/><path class="s-handle" d="M262 47h3a3 3 0 0 1 0 6h-3" fill="none" stroke-width="1.4"/>
<rect class="s-pot" x="310" y="60" width="16" height="20" rx="2"/><path class="s-leaf" d="M318 60C310 48 307 39 310 30C316 39 318 48 318 60ZM318 60C323 47 329 42 335 40C331 49 326 56 318 60Z"/>
</svg><div class="ground" aria-hidden="true"></div>`;

// The unfolded repository's counters (sensor key, label key, icon, colour) and latest activity (sensor key, icon),
// and the account's counters, as the GitHub Card shows them.
const GITHUB_PANEL_REPO_STATS = [
  ["stargazers_count", "d_stars", "star", "star"],
  ["forks_count", "d_forks", "fork", "blue"],
  ["subscribers_count", "d_watchers", "eye", "blue"],
  ["issues_count", "d_issues", "issue", "green"],
  ["pulls_count", "d_pulls", "pr", "green"],
  ["merged_pulls_count", "d_merged_pulls", "merge", "purple"],
  ["discussions_count", "d_discussions", "forum", "blue"],
  ["latest_release_downloads", "d_downloads", "download", "blue"],
];
const GITHUB_PANEL_LATEST = [
  ["latest_release", "release"],
  ["latest_tag", "tag"],
  ["latest_commit", "commit"],
  ["latest_pull_request", "pr"],
  ["latest_issue", "issue"],
  ["latest_discussion", "forum"],
];
const GITHUB_PANEL_USER_STATS = [
  ["followers", "d_followers", "group", "blue"],
  ["following", "d_following", "account", "blue"],
  ["public_repos", "d_public_repos", "code", "blue"],
  ["public_gists", "d_public_gists", "code", "blue"],
];

const githubPanelIcon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${GITHUB_PANEL_ICONS[name]}"/></svg>`;

/** Adds the methods (and static ones) of `source` to `target`: the panel is one element whose tabs live in their own
 * modules, each a class of methods joined to GitHubPanel. */
const githubPanelMixin = (target, source) => {
  for (const name of Object.getOwnPropertyNames(source.prototype))
    if (name !== "constructor") Object.defineProperty(target.prototype, name, Object.getOwnPropertyDescriptor(source.prototype, name));
  for (const name of Object.getOwnPropertyNames(source))
    if (!["length", "name", "prototype"].includes(name)) Object.defineProperty(target, name, Object.getOwnPropertyDescriptor(source, name));
};

// ── Folded top bar ──
// As on the dashboards' illustrated headers (ha-dashboard-header): past 24 px of scroll the 90 px top bar and the
// text tabs fold into one 64 px bar — the panel's icon, title and line, the tabs as round icon pills, the status pill
// and the round buttons — sticky at the top; back under 8 px they unfold. The content does not move: the folded bar
// keeps the room of the top bar and tabs under it. On a narrow panel the pills get a row of their own under the bar,
// the status pill turns to a dot and only the first round button is kept. The folded bar mirrors the top bar and the
// tabs (their text, counts, active tab and buttons): a click on a pill or a button clicks the original.
const githubPanel_FOLD_CSS = `
  .pf-sense { position:relative; height:0; }
  .pf-sense, .pf-fold, .pf-top, .pf-tabs { overflow-anchor:none; }
  .pf-sense > i { position:absolute; left:0; width:1px; height:1px; pointer-events:none; visibility:hidden; }
  .pf-sense > .pf-s1 { top:24px; } .pf-sense > .pf-s2 { top:8px; }
  .pf-fold { display:none; position:sticky; top:0; z-index:6; container-type:inline-size; color:var(--primary-text-color);
             background:var(--card-background-color, #fff); border-bottom:1px solid var(--divider-color, rgba(0,0,0,.12));
             box-shadow:0 2px 8px rgba(0,0,0,.08); }
  :host([pf-folded]) .pf-fold { display:block; }
  .pf-fold.pf-measure { display:block; position:absolute; visibility:hidden; }
  :host([pf-folded]) .pf-top, :host([pf-folded]) .pf-tabs { display:none !important; }
  .pf-bar { display:flex; flex-wrap:wrap; align-items:center; column-gap:12px; min-height:64px; padding:0 16px; box-sizing:border-box; }
  .pf-menu { flex:none; display:flex; margin-inline:-8px -4px; color:var(--primary-text-color); }
  .pf-menu[hidden] { display:none; }
  .pf-ic { flex:none; width:40px; height:40px; border-radius:50%; display:grid; place-items:center; color:var(--pf-accent);
           background:color-mix(in srgb, currentColor 14%, transparent); }
  .pf-ic svg, .pf-ic img { width:22px; height:22px; fill:currentColor; }
  .pf-ic ha-icon, .pf-ic ha-svg-icon { --mdc-icon-size:22px; }
  .pf-names { display:flex; flex-direction:column; flex:0 1 auto; min-width:0; max-width:260px; }
  .pf-t { font-size:17px; font-weight:700; line-height:1.2; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .pf-s { font-size:12.5px; line-height:1.3; color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .pf-s:empty { display:none; }
  .pf-pills { display:flex; gap:6px; flex:1 1 0; min-width:0; overflow-x:auto; scrollbar-width:none; padding:8px 6px 6px 2px; }
  .pf-pills::-webkit-scrollbar { display:none; }
  .pf-pill { all:unset; position:relative; flex:none; width:48px; height:40px; box-sizing:border-box; border-radius:999px; cursor:pointer;
             display:grid; place-items:center; color:var(--primary-text-color); border:1px solid var(--divider-color, rgba(0,0,0,.12)); }
  .pf-pill:hover { background:color-mix(in srgb, currentColor 6%, transparent); }
  .pf-pill[aria-selected="true"] { color:var(--pf-accent); border:1.5px solid var(--pf-accent); }
  .pf-pill:focus-visible { outline:2px solid var(--pf-accent); outline-offset:2px; }
  .pf-pill svg { width:20px; height:20px; fill:currentColor; flex:none; }
  .pf-pill ha-icon { --mdc-icon-size:20px; display:flex; }
  .pf-pill .pf-l { font-size:14px; font-weight:700; }
  .pf-pill b { position:absolute; top:-5px; right:-5px; min-width:18px; height:18px; padding:0 4px; box-sizing:border-box; border-radius:999px;
               font-size:11px; font-weight:700; line-height:14px; text-align:center; color:#fff; background:var(--pf-accent);
               border:2px solid var(--card-background-color, #fff); }
  .pf-end { display:flex; align-items:center; gap:8px; flex:0 1 auto; min-width:0; margin-inline-start:auto; }
  .pf-end > :not(.pf-stat):not(.pf-acts) { min-width:0; max-width:220px; }
  .pf-stat { display:inline-flex; align-items:center; gap:6px; padding:5px 11px; border-radius:999px; font-size:12px; font-weight:600;
             white-space:nowrap; color:var(--pf-c); background:color-mix(in srgb, var(--pf-c) 14%, transparent); }
  .pf-stat > i { width:8px; height:8px; border-radius:50%; background:currentColor; flex:none; }
  .pf-stat:empty, .pf-stat[hidden] { display:none; }
  .pf-acts { display:flex; gap:8px; }
  .pf-acts > * { all:unset; box-sizing:border-box; cursor:pointer; width:40px; height:40px; border-radius:50%; display:grid; place-items:center;
                 color:var(--primary-text-color); border:1px solid var(--divider-color, rgba(0,0,0,.12)); }
  .pf-acts > *:hover { background:color-mix(in srgb, currentColor 6%, transparent); }
  .pf-acts > *:focus-visible { outline:2px solid var(--pf-accent); outline-offset:2px; }
  .pf-acts > *[disabled] { opacity:.6; cursor:default; }
  .pf-acts svg { width:20px; height:20px; fill:currentColor; }
  .pf-acts > .on { color:var(--pf-on, var(--pf-accent)); border:1.5px solid currentColor; }
  .pf-acts ha-icon { --mdc-icon-size:20px; display:flex; }
  .pf-acts .spin svg, .pf-acts .spinning svg { animation:pf-spin 1s linear infinite; }
  @keyframes pf-spin { to { transform:rotate(360deg); } }
  .pf-extra:empty { display:none; }
  .pf-subs { position:absolute; left:0; right:0; top:100%; display:flex; gap:4px; padding:0 12px; overflow-x:auto; scrollbar-width:none;
             background:var(--card-background-color, #fff); border-bottom:1px solid var(--divider-color, rgba(0,0,0,.12));
             box-shadow:0 2px 8px rgba(0,0,0,.08); }
  .pf-subs[hidden] { display:none; }
  .pf-subs::-webkit-scrollbar { display:none; }
  .pf-sub { all:unset; flex:none; display:inline-flex; align-items:center; gap:6px; padding:9px 10px 7px; cursor:pointer; font-size:13px;
            font-weight:500; color:var(--secondary-text-color); border-bottom:2px solid transparent; white-space:nowrap; --mdc-icon-size:18px; }
  .pf-sub:hover { color:var(--primary-text-color); }
  .pf-sub[aria-selected="true"] { color:var(--primary-text-color); border-bottom-color:var(--pf-accent); }
  .pf-sub[aria-selected="true"] ha-icon { color:var(--pf-accent); }
  .pf-sub:focus-visible { outline:2px solid var(--pf-accent); outline-offset:-2px; }
  @container (max-width: 600px) {
    .pf-bar { min-height:0; padding:12px 12px 0 16px; column-gap:10px; row-gap:2px; }
    .pf-names { flex:1 1 0; max-width:none; }
    .pf-t { font-size:17px; }
    .pf-pills { order:9; flex:1 0 100%; margin:0 -12px 0 -16px; padding:6px 12px 10px; }
    .pf-stat { width:26px; height:26px; padding:0; justify-content:center; }
    .pf-stat > span { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
    .pf-acts > *:not(:first-child) { display:none; }
    .pf-end > :not(.pf-stat):not(.pf-acts) { max-width:120px; }
    .pf-amenu .pf-acts > *, .pf-amenu .pf-acts > *:not(:first-child) { display:none; }
    .pf-amenu .pf-acts > .on { display:grid; position:relative; }
    .pf-amenu .pf-acts > .on::after { content:""; position:absolute; right:-3px; bottom:-3px; width:14px; height:14px; border-radius:50%;
      background:var(--card-background-color, #fff) no-repeat center / 12px
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='%23888' d='M7 10l5 5 5-5z'/%3E%3C/svg%3E");
      box-shadow:0 0 0 1px var(--divider-color, rgba(0,0,0,.12)); }
    .pf-amenu.pf-open .pf-acts { position:absolute; z-index:3; right:8px; top:8px; flex-direction:column; padding:6px; border-radius:26px;
      background:var(--card-background-color, #fff); box-shadow:0 6px 18px rgba(0,0,0,.18); }
    .pf-amenu.pf-open .pf-acts > * { display:grid; }
    .pf-amenu.pf-open .pf-acts > .on::after { display:none; }
  }
`;

/**
 * Folds the panel's top bar on scroll. `o`: `top` and `tabs` (the top bar and the tab row), `tab` (a tab, in the
 * row), `key` (a tab's id, from the button), `icons` (id → SVG path), `badge` (a tab's count, in it), `name`, `sub`,
 * `icon`, `status` (in the top bar), `acts` (its round buttons), `accent` (CSS colour), `extra` (an element shown
 * under the bar when folded, such as a sub-tab row: moved there while folded), `side` (an element moved before the
 * status pill while folded, such as an account picker), `subtab` (the sub-tabs of the tab shown, in the page:
 * mirrored in a row under the folded bar), `mount` (the node the folded bar goes before, when not the top bar), `menu` (() => ({ hass, narrow,
 * show })) for Home Assistant's menu button, `css` (the panel's own rules while folded; the folded bar's height is
 * `--pf-h` on the panel), `actsMenu` (narrow: only the active button `.on`, which opens the others, such as alarm
 * modes), `folded` (start folded: the page was drawn again while folded), `badgeColors` (the counts take the colours of the tabs' own badges), `skip` (() => true while the top bar must not fold). Returns { sync, detach }, or null when the panel has no top bar.
 */

function githubPanelFold(host, o) {
  const root = host.shadowRoot;
  const q = (sel) => (sel ? root?.querySelector?.(sel) : null);
  const top = q(o.top);
  const tabs = q(o.tabs);
  host.removeAttribute?.("pf-folded");
  if (!root || !top || !tabs || typeof root.querySelector !== "function") return null;
  if (!root.getElementById?.("pf-style")) {
    const style = document.createElement("style");
    style.id = "pf-style";
    style.textContent = githubPanel_FOLD_CSS + (o.css || "");
    root.appendChild(style);
  }
  top.classList.add("pf-top");
  tabs.classList.add("pf-tabs");
  const sense = document.createElement("div");
  sense.className = "pf-sense";
  sense.setAttribute("aria-hidden", "true");
  sense.innerHTML = '<i class="pf-s1"></i><i class="pf-s2"></i>';
  const fold = document.createElement("div");
  fold.className = "pf-fold";
  fold.style.setProperty("--pf-accent", o.accent);
  if (o.actsMenu) fold.classList.add("pf-amenu");
  fold.innerHTML = `<div class="pf-bar"><span class="pf-menu" hidden></span><span class="pf-ic" aria-hidden="true"></span>
    <div class="pf-names"><span class="pf-t"></span><span class="pf-s"></span></div>
    <div class="pf-pills" role="tablist"></div>
    <div class="pf-end"><span class="pf-stat" role="status"></span><div class="pf-acts"></div></div></div><div class="pf-extra"></div><div class="pf-subs" role="tablist" hidden></div>`;
  const at = o.mount || top;
  at.parentNode.insertBefore(sense, at);
  at.parentNode.insertBefore(fold, at);
  const el = (c) => fold.querySelector(c);
  // Home Assistant's menu button, in a shadow root of its own: the panel's own look-ups of its menu button never
  // find this one
  const menuBtn = document.createElement("ha-menu-button");
  el(".pf-menu").attachShadow?.({ mode: "open" })?.append(menuBtn);
  // A copy keeps the icons of its ha-icon elements, which panels often set as a property (not copied by cloneNode)
  const copyIcons = (from, to) => {
    const a = from.matches?.("ha-icon") ? [from] : [...from.querySelectorAll("ha-icon")];
    const b = to.matches?.("ha-icon") ? [to] : [...to.querySelectorAll("ha-icon")];
    a.forEach((n, i) => {
      const icon = n.icon || n.getAttribute("icon");
      if (b[i] && icon) b[i].setAttribute("icon", icon);
    });
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
  let folded = false;
  let queued = false;
  let extraHome = null;
  let sideHome = null;
  let shownActive = null;

  const tabButtons = () => [...tabs.querySelectorAll(o.tab)];
  const tabLabel = (b) => {
    const clone = b.cloneNode(true);
    for (const n of clone.querySelectorAll?.(`${o.badge || ".badge"}, ha-menu-button, svg`) || []) n.remove();
    return (b.getAttribute("aria-label") || clone.textContent || "").trim();
  };
  const isActive = (b) => b.classList.contains("active") || b.getAttribute("aria-selected") === "true";

  const sync = () => {
    queued = false;
    if (!folded) return;
    const iconBox = q(o.icon);
    const icon = iconBox?.querySelector("svg, ha-icon, ha-svg-icon, img");
    const iconCopy = icon?.cloneNode(true);
    if (iconCopy) copyIcons(icon, iconCopy);
    el(".pf-ic").replaceChildren(...(iconCopy ? [iconCopy] : []));
    // The icon keeps the colour of its state, as in the top bar
    el(".pf-ic").style.color = iconBox && !o.iconAccent ? getComputedStyle(iconBox).color : "";
    el(".pf-t").textContent = (q(o.name)?.textContent || "").trim();
    el(".pf-s").textContent = (q(o.sub)?.textContent || "").trim();
    const st = q(o.status);
    const stat = el(".pf-stat");
    const text = (st?.textContent || "").trim();
    stat.hidden = !text;
    if (text) {
      stat.style.setProperty("--pf-c", getComputedStyle(st).color || "var(--pf-accent)");
      stat.setAttribute("aria-label", text);
      stat.innerHTML = `<i></i><span>${esc(text)}</span>`;
    }
    const focused = root.activeElement?.closest?.(".pf-pill")?.dataset.i;
    const shown = tabs.hidden ? [] : tabButtons();
    el(".pf-pills").innerHTML = (shown.length > 1 ? shown : [])
      .map((b, i) => {
        const id = o.key(b);
        const label = tabLabel(b);
        const badgeEl = b.querySelector(o.badge || ".badge");
        const count = (badgeEl?.textContent || "").trim();
        // The count in the colour of its tab's own badge (its tone), where the panel colours them
        let tone = "";
        if (count && o.badgeColors) {
          const cs = getComputedStyle(badgeEl);
          tone = ` style="background:${cs.backgroundColor};color:${cs.color}"`;
        }
        const path = o.icons[id];
        const own = path ? null : b.querySelector("svg, ha-icon");
        const ownIcon = own?.localName === "ha-icon" ? own.icon || own.getAttribute("icon") : null;
        const glyph = !path
          ? own
            ? ownIcon
              ? `<ha-icon icon="${esc(ownIcon)}" aria-hidden="true"></ha-icon>`
              : own.outerHTML
            : `<span class="pf-l" aria-hidden="true">${esc(label.slice(0, 1))}</span>`
          : path.startsWith("mdi:")
            ? `<ha-icon icon="${esc(path)}" aria-hidden="true"></ha-icon>`
            : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
        const on = isActive(b);
        return `<button class="pf-pill" role="tab" data-i="${i}" aria-selected="${on}" tabindex="${on ? 0 : -1}" title="${esc(label)}" aria-label="${esc(count ? `${label} (${count})` : label)}">${glyph}${count ? `<b aria-hidden="true"${tone}>${esc(count)}</b>` : ""}</button>`;
      })
      .join("");
    if (focused !== undefined) el(`.pf-pill[data-i="${focused}"]`)?.focus({ preventScroll: true });
    // The active pill in sight in a scrolling row, without scrolling the page; only when the active tab changed, so
    // that a row swiped by hand is not sent back at every update
    const row = el(".pf-pills");
    const act = el(".pf-pill[aria-selected=true]");
    const changed = act?.dataset.i !== shownActive;
    shownActive = act?.dataset.i ?? null;
    if (act && changed && (act.offsetLeft < row.scrollLeft || act.offsetLeft + act.offsetWidth > row.scrollLeft + row.clientWidth)) {
      row.scrollLeft = Math.max(0, act.offsetLeft - 16);
    }
    // The sub-tabs of the tab shown (in the page, under the top bar), mirrored in a row under the folded bar
    const subs = o.subtab ? [...root.querySelectorAll(o.subtab)].filter((b) => !fold.contains(b)) : [];
    const subRow = el(".pf-subs");
    subRow.hidden = subs.length < 2;
    subRow.innerHTML = subs.length < 2 ? "" : subs
      .map((b, i) => {
        const on = isActive(b);
        const hi = b.querySelector("ha-icon");
        const ic = hi && (hi.icon || hi.getAttribute("icon"));
        return `<button class="pf-sub" role="tab" data-s="${i}" aria-selected="${on}" tabindex="${on ? 0 : -1}">${ic ? `<ha-icon icon="${esc(ic)}" aria-hidden="true"></ha-icon>` : ""}${esc(tabLabel(b))}</button>`;
      })
      .join("");
    subRow.onclick = (ev) => {
      const sb = ev.target.closest?.(".pf-sub");
      if (sb) subs[Number(sb.dataset.s)]?.click();
    };
    const acts = el(".pf-acts");
    acts.textContent = "";
    for (const a of o.acts ? root.querySelectorAll(o.acts) : []) {
      if (a.offsetParent === null && !top.contains(a)) continue;
      const c = a.cloneNode(true);
      copyIcons(a, c);
      c.removeAttribute("id");
      // An active button (`.on`) keeps the colour of its state
      if (c.classList.contains("on")) c.style.setProperty("--pf-on", getComputedStyle(a).color);
      if (c.tagName !== "A") {
        // The panel's own click handlers see the original only (its data-* stay off the copy)
        for (const n of [c, ...c.querySelectorAll("*")]) for (const at of [...n.attributes]) if (at.name.startsWith("data-")) n.removeAttribute(at.name);
        c.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          // Narrow, with `actsMenu`: the active button opens the list of the others first
          if (o.actsMenu && fold.clientWidth <= 600 && (!fold.classList.contains("pf-open") || c.classList.contains("on"))) {
            fold.classList.toggle("pf-open");
            return;
          }
          fold.classList.remove("pf-open");
          a.click();
        });
      }
      acts.appendChild(c);
    }
    const m = o.menu?.();
    el(".pf-menu").hidden = !m?.show;
    if (m) {
      menuBtn.hass = m.hass;
      menuBtn.narrow = m.narrow;
    }
  };
  const queue = () => {
    if (queued || !folded) return;
    queued = true;
    requestAnimationFrame(sync);
  };

  const setFolded = (v) => {
    if (v === folded) return;
    if (v) {
      const t = top.getBoundingClientRect();
      const b = tabs.getBoundingClientRect();
      if (!t.height || o.skip?.()) return; // top bar hidden (Settings): the tabs alone stay sticky
      const extra = q(o.extra);
      // The room of the top bar and the tabs (and an extra row), by their heights: the tabs may be stuck at the top
      // already (a jump down the page), where their position says nothing of the room they take in the page
      const room = t.height + b.height + (extra ? extra.getBoundingClientRect().height : 0);
      folded = true;
      sync();
      if (extra) {
        extraHome = [extra.parentNode, extra.nextSibling];
        el(".pf-extra").appendChild(extra);
      }
      const side = q(o.side);
      if (side) {
        sideHome = [side.parentNode, side.nextSibling];
        el(".pf-end").prepend(side);
      }
      // Measured out of the flow first, so that the content never moves (nor the browser's scroll anchoring with it)
      fold.style.width = `${t.width}px`;
      fold.classList.add("pf-measure");
      const h = fold.offsetHeight;
      fold.classList.remove("pf-measure");
      fold.style.width = "";
      fold.style.marginBottom = `${Math.round(room - h)}px`;
      host.style.setProperty("--pf-h", `${h}px`);
      host.setAttribute("pf-folded", "");
    } else {
      folded = false;
      shownActive = null;
      const extra = el(".pf-extra").firstElementChild;
      if (extra && extraHome) extraHome[0].insertBefore(extra, extraHome[1] && extraHome[1].parentNode === extraHome[0] ? extraHome[1] : null);
      extraHome = null;
      const side = sideHome && el(".pf-end").firstElementChild;
      if (side && !side.matches(".pf-stat")) sideHome[0].insertBefore(side, sideHome[1] && sideHome[1].parentNode === sideHome[0] ? sideHome[1] : null);
      sideHome = null;
      host.removeAttribute("pf-folded");
      fold.style.marginBottom = "";
    }
  };

  el(".pf-pills").addEventListener("click", (ev) => {
    const p = ev.target.closest?.(".pf-pill");
    if (p) tabButtons()[Number(p.dataset.i)]?.click();
  });
  el(".pf-pills").addEventListener("keydown", (ev) => {
    const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
    const p = ev.target.closest?.(".pf-pill");
    if (!step || !p) return;
    ev.preventDefault();
    const all = [...el(".pf-pills").children];
    all[(Number(p.dataset.i) + step + all.length) % all.length]?.focus();
  });

  // The list of buttons opened (narrow, `actsMenu`) closes at a click elsewhere
  const closeMenu = (ev) => {
    if (fold.classList.contains("pf-open") && !ev.composedPath().includes(el(".pf-acts"))) fold.classList.remove("pf-open");
  };
  if (o.actsMenu) root.addEventListener("click", closeMenu, true);
  let io = null;
  if (typeof IntersectionObserver === "function") {
    const [s1, s2] = sense.children;
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const above = !e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0);
        if (e.target === s1 && above) setFolded(true);
        if (e.target === s2 && e.isIntersecting) setFolded(false);
      }
    });
    io.observe(s1);
    io.observe(s2);
  }
  const mo = typeof MutationObserver === "function" ? new MutationObserver(queue) : null;
  mo?.observe(top, { subtree: true, childList: true, characterData: true, attributes: true });
  mo?.observe(tabs, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "aria-selected", "hidden"] });
  // Drawn again while folded (a panel that rewrites its page): folded straight away, without a frame unfolded
  if (o.folded) setFolded(true);
  return {
    sync: queue,
    detach() {
      root.removeEventListener?.("click", closeMenu, true);
      io?.disconnect();
      mo?.disconnect();
      setFolded(false);
      sense.remove();
      fold.remove();
      host.removeAttribute("pf-folded");
    },
  };
}

// The panel's stylesheet (the cards' charter: header cards, lists, rows, tiles, pills), set once in its shadow root.
const GITHUB_PANEL_STYLE = `
    :host { display:block; min-height:100%; background:transparent; color:var(--primary-text-color);
            --gh-accent:#8957e5; --tone-good:var(--success-color, #43a047); --tone-warn:var(--warning-color, #ffa600); --tone-bad:var(--error-color, #db4437); }
    .i { width:18px; height:18px; fill:currentColor; flex:none; }
    /* The top bar: the desk banner across the page (title, status, Refresh / GitHub / settings in its corner), as
       on the ENT ONE panel; the tabs under it, on the page background, sticky */
    .topbar .banner { height:90px; }
    .topbar .bhead { padding:0 8px; right:calc(min(360px, 44%) + 150px); }
    .topbar .bname { font-size:20px; }
    .topbar .hmenu { flex:none; color:inherit; }
    .topbar .scene { right:150px; }
    .hacts { position:absolute; z-index:2; top:calc((100% - 10px) / 2 - 17px); right:12px; display:flex; gap:6px; }
    .hacts > * { all:unset; cursor:pointer; box-sizing:border-box; width:34px; height:34px; border-radius:50%; display:grid; place-items:center;
                 color:#33506b; background:rgba(255,255,255,.55); box-shadow:inset 0 0 0 1px rgba(255,255,255,.7); }
    .hacts > *:hover { background:rgba(255,255,255,.82); }
    .hacts > *:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    .hacts > *[disabled] { opacity:.6; cursor:default; }
    .night .hacts > * { color:#fff; background:rgba(255,255,255,.12); box-shadow:inset 0 0 0 1px rgba(255,255,255,.2); }
    .hacts .i { width:20px; height:20px; }
    .hacts .spin .i { animation:gh-spin 1s linear infinite; }
    @keyframes gh-spin { to { transform:rotate(360deg); } }
    @media (max-width: 600px) { .topbar .scene { display:none; } .topbar .bhead { right:150px; } }
    .tabs { display:flex; align-items:center; gap:4px; padding:0 12px; overflow-x:auto; background:var(--primary-background-color);
            border-bottom:1px solid var(--divider-color, rgba(0,0,0,.12)); position:sticky; top:0; z-index:2; }
    .tab { background:none; border:none; border-bottom:2px solid transparent; color:var(--secondary-text-color); padding:12px 12px 10px; font:inherit;
           font-size:14px; font-weight:500; cursor:pointer; white-space:nowrap; }
    .tab:hover { color:var(--primary-text-color); }
    .tab:focus-visible { outline:2px solid var(--primary-color); outline-offset:-2px; }
    .tab.active { color:var(--primary-text-color); border-bottom-color:var(--gh-accent); }
    /* Top bar hidden (Settings): the tabs alone at the top; the menu button stays where Home Assistant shows it
       (narrow screen or sidebar hidden), at the start of the tabs */
    :host([bare]) .topbar { display:none; }
    .tabmenu { display:none; color:var(--primary-text-color); align-self:center; margin-inline-end:4px; }
    :host([bare][menu]) .tabmenu { display:flex; }
    /* Count badge on the Issues and Pull requests tabs */
    .tab .badge { display:inline-block; margin-inline-start:6px; min-width:18px; padding:0 5px; border-radius:9px; font-size:11px; box-sizing:border-box;
                  line-height:18px; text-align:center; font-weight:500; vertical-align:middle;
                  color:color-mix(in srgb, var(--gh-accent) 60%, var(--primary-text-color)); background:color-mix(in srgb, var(--gh-accent) 16%, transparent); }
    /* A tab's header in its first card (the illustration is in the top bar now) */
    .thead { display:flex; align-items:center; gap:12px; padding:12px 16px 0; min-width:0; }
    .thead .badge-ic { background:color-mix(in srgb, var(--tone, var(--gh-accent)) 14%, transparent); box-shadow:none; }
    .thead .bsub { color:var(--secondary-text-color); }
    /* Settings: the tab's header inside the first card, over its first group */
    .sethead { padding-bottom:10px; margin-bottom:2px; border-bottom:1px solid var(--divider-color, rgba(127,127,127,.2)); }
    .sethead .thead { padding:0; }
    .thead .stpill { background:color-mix(in srgb, var(--c) 15%, transparent); color:color-mix(in srgb, var(--c) 55%, var(--primary-text-color)); }
    /* Repository filter: the repositories with open items only, the busiest first; the rest behind "+ N more" */
    .more { position:relative; }
    .more > summary { list-style:none; } .more > summary::-webkit-details-marker { display:none; }
    .more > summary.chip { border-style:dashed; border-color:var(--divider-color, rgba(127,127,127,.4)); }
    .more .pop { position:absolute; z-index:3; top:calc(100% + 6px); left:0; width:300px; max-height:320px; overflow:auto; padding:8px; box-sizing:border-box;
                 background:var(--card-background-color, #fff); border:1px solid var(--divider-color, rgba(127,127,127,.3)); border-radius:12px;
                 box-shadow:0 8px 24px rgba(0,0,0,.14); display:flex; flex-direction:column; gap:2px; }
    .more .pop .search { margin-bottom:4px; }
    .more .pop .chip { justify-content:space-between; border-radius:8px; min-height:32px; border-color:transparent; }
    .more .pop .chip[hidden] { display:none; }
    main { max-width:1040px; margin:0 auto; padding:16px; box-sizing:border-box; }
    section[hidden] { display:none; }
    .box { background:var(--card-background-color, #fff); border-radius:var(--ha-card-border-radius, 12px);
           border:1px solid var(--divider-color, rgba(127,127,127,.2)); padding:14px 16px; display:flex; flex-direction:column; gap:12px; }
    .note { font-size:14px; color:var(--secondary-text-color); }
    .note.warn { color:color-mix(in srgb, var(--tone-warn) 50%, var(--primary-text-color)); }
    .note.bad { color:color-mix(in srgb, var(--tone-bad) 50%, var(--primary-text-color)); }
    .note.good { color:color-mix(in srgb, var(--tone-good) 50%, var(--primary-text-color)); }
    .head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    .head .sum { flex:1 1 160px; font-size:14px; color:var(--secondary-text-color); }
    .search { flex:1 1 160px; display:flex; align-items:center; border-radius:8px; border:1px solid var(--divider-color, rgba(127,127,127,.3));
              background:var(--secondary-background-color, rgba(127,127,127,.08)); }
    .search:focus-within, .field:focus-within { border-color:var(--gh-accent); }
    .search input, .field input { flex:1; min-width:0; border:0; outline:0; background:none; color:inherit; font:inherit; font-size:14px; padding:8px 10px; }
    /* Buttons: an outline on a see-through face, never filled (ha-* charter; the look is set below) */
    .act { display:inline-flex; align-items:center; gap:6px; cursor:pointer; font:inherit; font-size:13px; font-weight:500; padding:6px 12px;
           border-radius:18px; color:color-mix(in srgb, var(--gh-accent) 40%, var(--primary-text-color, #212121)); background:none; border:1px solid color-mix(in srgb, var(--gh-accent) 60%, transparent); white-space:nowrap; }
    .act .i { width:16px; height:16px; }
    .act:hover:not([disabled]) { background:color-mix(in srgb, var(--gh-accent) 8%, transparent); }
    .act.quiet { color:var(--primary-text-color); border-color:color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent); }
    .act.bad { color:color-mix(in srgb, var(--tone-bad) 40%, var(--primary-text-color, #212121)); border-color:color-mix(in srgb, var(--tone-bad) 60%, transparent); }
    .act[disabled] { opacity:.5; cursor:default; }
    .act:focus-visible, .tab:focus-visible, a:focus-visible, input:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    .list { display:flex; flex-direction:column; }
    .row { display:flex; align-items:center; gap:10px; padding:8px 0; border-top:1px solid var(--divider-color, rgba(127,127,127,.15)); min-height:36px; }
    .row:first-child { border-top:0; }
    .row > .i { color:var(--secondary-text-color); }
    .row .n { flex:1; min-width:0; font-size:14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .row .chip { font-size:11px; font-weight:500; padding:2px 8px; border-radius:12px; flex:none;
                 color:color-mix(in srgb, var(--tone-good) 50%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-good) 15%, transparent); }
    .row .chip { display:inline-flex; align-items:center; gap:3px; }
    /* Same width for Follow and Stop following, so the links line up */
    .row > .act { min-width:9.5em; justify-content:center; }
    .row .chip .i { width:12px; height:12px; }
    .row .pick-repo { appearance:none; width:18px; height:18px; margin:0; flex:none; cursor:pointer; border-radius:4px; display:grid; place-items:center;
           border:2px solid var(--secondary-text-color); background:none; }
    .row .pick-repo:checked { border-color:var(--gh-accent); background:var(--gh-accent); }
    .row .pick-repo:checked::after { content:""; width:5px; height:9px; margin-top:-2px; border:solid var(--card-background-color, #fff); border-width:0 2px 2px 0; transform:rotate(45deg); }
    .row .pick-repo[disabled] { opacity:.5; cursor:default; }
    .row .link { display:grid; place-items:center; width:28px; height:28px; border-radius:50%; color:var(--secondary-text-color); flex:none; }
    .row .link:hover { background:color-mix(in srgb, var(--secondary-text-color) 15%, transparent); }
    .row .link .i { width:16px; height:16px; }
    /* A followed repository: its name folds and unfolds the card's details (chevron right folded, down unfolded) */
    .fold { all:unset; flex:1; min-width:0; display:flex; align-items:center; gap:8px; cursor:pointer; border-radius:6px; }
    .fold:focus-visible { outline:2px solid var(--gh-accent); outline-offset:2px; }
    .fold > .i { color:var(--secondary-text-color); transition:transform .15s; }
    .row.open .fold > .i { transform:rotate(90deg); }
    .totals { display:flex; align-items:center; gap:12px; margin-top:2px; }
    .totals:empty { display:none; }
    .totals > span { display:inline-flex; align-items:center; gap:3px; }
    .totals .i { width:14px; height:14px; color:#e3a008; }
    .account-slot.on { border-top:1px solid var(--divider-color, rgba(127,127,127,.15)); padding-top:8px; }
    .info { display:inline-flex; align-items:center; gap:10px; font-size:12px; color:var(--secondary-text-color); flex:none; }
    .info > span { display:inline-flex; align-items:center; gap:3px; }
    .info .i { width:14px; height:14px; }
    .info .star .i { color:#e3a008; } .info .ok .i { color:var(--tone-good); } .info .tag .i { color:var(--gh-accent); } .info .dl .i { color:#3b82f6; }
    /* Total downloads of the followed repositories, at the foot of the Repositories tab */
    .dl-total { display:flex; align-items:center; gap:6px; font-size:13px; color:var(--secondary-text-color); }
    .dl-total:empty { display:none; }
    .dl-total:not(:empty) { border-top:1px solid var(--divider-color, rgba(127,127,127,.15)); padding-top:10px; margin-top:2px; }
    .dl-total .i { width:16px; height:16px; color:#3b82f6; }
    .detail { padding:4px 0 12px 26px; }
    /* The unfolded repository and the account, drawn by the panel as the GitHub Card draws them: counter tiles,
       latest activity rows (each opens its more-info), links to GitHub as round icon buttons (never filled) */
    .dt { display:flex; flex-direction:column; gap:8px; container:gh-dt / inline-size;
          --dt-blue:#18bcf2; --dt-star:#e3a008; --dt-green:#2da44e; --dt-purple:#8957e5; }
    .dt .c-star { --c:var(--dt-star); } .dt .c-blue { --c:var(--dt-blue); } .dt .c-green { --c:var(--dt-green); } .dt .c-purple { --c:var(--dt-purple); }
    .dt [role="button"] { cursor:pointer; }
    .dt [role="button"]:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:-2px; }
    .dt-tiles { display:grid; grid-template-columns:repeat(auto-fill, minmax(124px, 1fr)); gap:6px; }
    .dt-tile { display:flex; align-items:center; gap:8px; padding:6px 10px; border-radius:10px; min-width:0;
               background:var(--secondary-background-color, rgba(127,127,127,.08)); }
    .dt-tile > .i { color:var(--c, var(--dt-blue)); width:16px; height:16px; }
    .dt-tile > div { min-width:0; }
    .dt-tile .k { font-size:11px; color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dt-tile .v { font-size:14px; font-weight:500; }
    .dt-link { flex:none; display:grid; place-items:center; width:24px; height:24px; border-radius:50%; color:var(--secondary-text-color); }
    .dt-link .i { width:14px; height:14px; }
    .dt-link:hover { background:color-mix(in srgb, var(--secondary-text-color) 16%, transparent); color:var(--primary-text-color); }
    .dt-latest { display:flex; flex-direction:column; gap:2px; }
    .dt-row { display:grid; grid-template-columns:18px minmax(0, max-content) minmax(0, 1fr) auto; align-items:center; gap:8px; font-size:13px; min-height:26px; }
    .dt-row > .i { color:var(--secondary-text-color); }
    .dt-row .k { color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dt-row .v { min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .dt-row .v small { color:var(--secondary-text-color); font-size:11px; margin-left:4px; }
    .dt-sec { display:flex; align-items:center; gap:6px; font-size:12px; font-weight:500; color:var(--secondary-text-color); margin:4px 0 2px; }
    .dt-sec > .i { width:16px; height:16px; }
    .dt-sec .label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    @container gh-dt (max-width: 300px) { .dt-row { grid-template-columns:18px minmax(0, 1fr) auto; } .dt-row .k { display:none; } }
    @media (max-width: 600px) { .info .tag, .info .ok:nth-child(3) { display:none; } .detail { padding-left:0; } }
    /* Confirmation in place of the row, like the card popups (at the top of what they act on) */
    .confirm { flex-direction:column; align-items:stretch; gap:8px; padding:10px 12px; margin:4px 0; border-radius:10px;
               border:1px solid color-mix(in srgb, var(--tone-bad) 45%, transparent); background:color-mix(in srgb, var(--tone-bad) 8%, transparent); }
    .confirm .b { display:flex; justify-content:flex-end; gap:8px; flex-wrap:wrap; }
    /* Narrow (phone): the name keeps the line, the chip goes */
    @media (max-width: 420px) { .row .chip { display:none; } }
    /* Narrow list (phone): the name takes the whole first line; counters, link and button wrap to a second line */
    .list { container-type:inline-size; }
    @container (max-width: 560px) {
      .row:not(.confirm) { flex-wrap:wrap; row-gap:6px; }
      .row .fold { flex:1 1 calc(100% - 38px); }
      .row > .n { flex:1 1 calc(100% - 94px); }
      .row .link { order:1; }
      .row .info { order:2; flex:1 1 0; min-width:0; overflow:hidden; padding-left:26px; }
      .row .info .tag { display:none; }
      .row > .act { order:3; min-width:0; padding:5px 12px; margin-left:auto; }
    }
    .form { display:flex; flex-direction:column; gap:14px; }
    .ctl { display:flex; flex-direction:column; gap:4px; }
    .ctl > span { font-size:12px; color:var(--secondary-text-color); }
    .ctl small, .toggle small { font-size:11px; color:var(--secondary-text-color); }
    .field { display:flex; border-radius:8px; border:1px solid var(--divider-color, rgba(127,127,127,.3)); background:var(--secondary-background-color, rgba(127,127,127,.08)); }
    .toggle { display:flex; align-items:center; gap:12px; cursor:pointer; }
    .toggle > div { flex:1; display:flex; flex-direction:column; gap:2px; font-size:14px; }
    .toggle input { width:18px; height:18px; accent-color:var(--gh-accent); }
    .bar { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
    /* Issues and pull requests: one line per item, its repository, number, author and age under the title */
    .head .pick[data-sort] { flex:0 0 auto; }
    .pick { flex:0 1 240px; min-width:0; border-radius:8px; border:1px solid var(--divider-color, rgba(127,127,127,.3)); padding:7px 8px;
            background:var(--secondary-background-color, rgba(127,127,127,.08)); color:inherit; font:inherit; font-size:14px; }
    .item { display:flex; gap:10px; align-items:flex-start; padding:10px 0; border-top:1px solid var(--divider-color, rgba(127,127,127,.15));
            color:inherit; text-decoration:none; }
    .item:first-child { border-top:0; }
    .item:hover .t { color:var(--gh-accent); }
    .item > .i { margin-top:2px; color:var(--tone-good); }
    .item.draft > .i { color:var(--secondary-text-color); }
    .item .body { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
    .item .t { font-size:14px; font-weight:500; overflow-wrap:anywhere; }
    .item .m { font-size:12px; color:var(--secondary-text-color); display:flex; flex-wrap:wrap; gap:4px 10px; align-items:center; }
    .item .m .i { width:14px; height:14px; }
    .item .m span { display:inline-flex; align-items:center; gap:3px; }
    .lbl { font-size:11px; font-weight:500; padding:1px 8px; border-radius:10px; border:1px solid color-mix(in srgb, var(--c) 60%, transparent);
           color:color-mix(in srgb, var(--c) 55%, var(--primary-text-color)); background:color-mix(in srgb, var(--c) 14%, transparent); }
    .rev { font-size:11px; font-weight:500; padding:1px 8px; border-radius:10px; }
    /* Repositories: a repository of another account added by its name or address */
    .addrepo { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
    .addrepo .ctl-l { font-size:13px; flex-basis:100%; color:var(--secondary-text-color); }
    .addrepo .field { flex:1 1 260px; display:flex; align-items:center; gap:6px; }
    .addrepo .field .i { width:16px; height:16px; color:var(--secondary-text-color); flex:none; }
    .addrepo .note { flex-basis:100%; }
    /* My repositories: a row's flags (followed, private, fork, archived), an archived repository dimmed */
    .row .flag { flex:none; white-space:nowrap; }
    .row.dim .who { opacity:.7; }
    .row[hidden], .detail[hidden], .note[hidden] { display:none; }
    /* An unfolded repository of My repositories: its open pull requests and issues under its details */
    .ritems { display:flex; flex-direction:column; gap:10px; margin-top:10px; }
    .rsec { display:flex; flex-direction:column; gap:6px; }
    .rhead { display:flex; align-items:center; gap:6px; margin:0; font-size:12px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:var(--secondary-text-color); }
    .rhead .i { width:16px; height:16px; }
    .more-gh { align-self:flex-start; font-size:12.5px; color:var(--gh-accent); text-decoration:none; }
    .more-gh:hover { text-decoration:underline; }
    @media (max-width: 600px) { .row .flag.muted { display:none; } }
    .rev.good { color:color-mix(in srgb, var(--tone-good) 50%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-good) 15%, transparent); }
    .rev.warn { color:color-mix(in srgb, var(--tone-warn) 50%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-warn) 15%, transparent); }
    .rev.bad { color:color-mix(in srgb, var(--tone-bad) 50%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-bad) 15%, transparent); }
    .rev.muted { color:var(--secondary-text-color); background:var(--secondary-background-color, rgba(127,127,127,.12)); }
    /* ── The cards' charter (as the ha-* cards and the System Hub / Cameras panels): a header card per tab with its
       illustrated banner, then lists under an uppercase title, their rows filled and rounded with a round tinted icon,
       counters as small pills, pill buttons, the project's purple as accent ── */
    :host { --gh-sec:color-mix(in srgb, var(--primary-text-color) 6%, var(--card-background-color, #fff)); --gh-ink:color-mix(in srgb, var(--gh-accent) 70%, var(--primary-text-color)); }
    main { max-width:1180px; }
    main.issuesboard-wide { max-width:none; width:100%; min-width:0; }
    #projects { min-width:0; }
    .pb-header { margin-bottom:16px; }
    .pb-title { display:flex; flex-wrap:wrap; align-items:center; gap:12px; }
    .pb-title h2 { margin:0; font-size:20px; }
    .pb-filters { display:flex; flex-wrap:wrap; gap:10px; align-items:end; margin:16px 0; }
    .pb-filter { display:grid; gap:4px; min-width:110px; flex:1; font-size:12px; }
    .pb-filter input,.pb-filter select { box-sizing:border-box; width:100%; min-width:0; font:inherit; font-size:14px; color:var(--primary-text-color); background:var(--secondary-background-color); border:1px solid var(--divider-color); border-radius:8px; padding:8px; }
    .pb-modes { display:flex; flex-wrap:wrap; gap:8px; }
    .pb-preferences { margin-top:16px; border-top:1px solid var(--divider-color); padding-top:12px; }
    .pb-preferences summary { cursor:pointer; font-weight:600; }
    .pb-pref-actions { display:flex; flex-wrap:wrap; gap:12px; align-items:center; margin:12px 0; }
    .pb-pref-actions label { display:flex; align-items:center; gap:5px; }
    @media (max-width:600px) { .pb-filter { min-width:140px; } .pb-board { grid-auto-columns:minmax(210px,82vw); scroll-snap-type:x proximity; } .pb-lane { scroll-snap-align:start; } .pb-pref-actions { align-items:flex-start; } }
    .pb-preferences button:focus-visible,.pb-item:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px; }
    .pb-modes [aria-pressed=true] { border-color:var(--gh-accent); color:var(--gh-accent); font-weight:600; }
    .pb-board { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(240px,1fr); gap:12px; overflow-x:auto; padding-bottom:12px; align-items:start; }
    .pb-lane { background:var(--secondary-background-color); border:1px solid var(--divider-color); border-radius:12px; padding:10px; min-width:0; }
    .pb-lane h3 { margin:0 0 12px; display:flex; gap:8px; align-items:center; font-size:15px; }
    .pb-lane h3 span { color:var(--secondary-text-color); font-weight:400; }
    .pb-item { display:grid; gap:6px; background:var(--card-background-color); border:1px solid var(--divider-color); border-radius:8px; padding:11px; margin:0 0 8px; text-decoration:none; color:var(--primary-text-color); overflow-wrap:anywhere; }
    .pb-item:hover { border-color:var(--gh-accent); }
    .pb-item small,.pb-table small { display:block; font-size:11px; color:var(--secondary-text-color); }
    .pb-tags { display:flex; flex-wrap:wrap; gap:4px; }
    .pb-tag { font-size:11px; padding:2px 6px; border:1px solid var(--divider-color); border-radius:10px; overflow-wrap:anywhere; }
    .pb-list { display:grid; gap:8px; min-width:0; }
    .pb-list .pb-item { margin:0; }
    .pb-table { overflow-x:auto; max-width:100%; }
    .pb-table table { width:100%; min-width:var(--issue-table-min,400px); table-layout:fixed; border-collapse:collapse; text-align:left; font-size:13px; }
    .pb-table th,.pb-table td { padding:10px; border-bottom:1px solid var(--divider-color); vertical-align:top; }
    .pb-table td { overflow-wrap:anywhere; }
    .pb-table a { color:var(--primary-text-color); font-weight:600; }
    .pb-table th { color:var(--secondary-text-color); white-space:nowrap; }
    /* dev.12: leave vertical space for the actual issues, not the controls. */
    .pb-header-v12 { padding:12px 16px; }
    .pb-header-v12 .pb-filters { margin:8px 0; gap:8px; }
    .pb-header-v12 .pb-primary .pb-filter:first-child { flex:2; min-width:180px; }
    .pb-header-v12 .pb-filter input,.pb-header-v12 .pb-filter select { padding:6px 8px; min-height:34px; }
    .pb-count { border-radius:12px; background:var(--secondary-background-color); padding:3px 8px; font-variant-numeric:tabular-nums; }
    .pb-last { color:var(--secondary-text-color); font-size:11px; }
    .pb-saved { display:flex; flex-wrap:wrap; align-items:end; gap:8px; margin:8px 0; }
    .pb-saved > .pb-filter { flex:0 1 270px; min-width:160px; }
    .pb-view-editor { flex:1 1 220px; min-width:160px; }
    .pb-view-editor[open] { flex-basis:100%; padding:8px; border:1px solid var(--divider-color); border-radius:8px; }
    .pb-view-editor summary { cursor:pointer; padding:6px; font-size:13px; font-weight:600; }
    .pb-view-editor .pb-filter { max-width:400px; margin-top:8px; }
    .pb-saved p[role=status] { flex-basis:100%; margin:0; }
    @media (max-width:600px) { .pb-saved > .pb-filter { flex:1 1 100%; } .pb-view-editor { flex-basis:100%; } }
    .pb-toolbar,.pb-quick { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
    .pb-toolbar { justify-content:space-between; margin:8px 0; }
    .pb-quick [aria-pressed=true] { border-color:var(--gh-accent); color:var(--primary-text-color); background:var(--secondary-background-color); }
    .pb-advanced,.pb-header-v12 .pb-preferences { margin-top:8px; padding-top:7px; border-top:1px solid var(--divider-color); }
    .pb-advanced summary { cursor:pointer; font-weight:600; }
    .pb-board { --lane-width:248px; --tile-pad:10px; grid-auto-columns:minmax(var(--lane-width),1fr); gap:10px; }
    .pb-density-compact { --lane-width:205px; --tile-pad:7px; gap:8px; }
    .pb-density-wide { --lane-width:315px; --tile-pad:14px; }
    .pb-board .pb-lane { border-top:3px solid var(--lane-color,var(--divider-color)); background:var(--secondary-background-color); padding:8px; }
    .pb-lane h3 { margin:0 0 8px; min-height:26px; flex-wrap:wrap; gap:5px; }
    .pb-lane h3[draggable=true] { cursor:grab; }
    .pb-lane h3 .grow { flex:1; }
    .pb-arrow { background:transparent; color:var(--primary-text-color); border:1px solid var(--divider-color); border-radius:5px; min-width:26px; min-height:26px; font-size:17px; cursor:pointer; }
    .pb-arrow:disabled { opacity:.35; cursor:default; }
    .pb-arrow:focus-visible { outline:2px solid var(--primary-color); outline-offset:2px; }
    .pb-board .pb-item { padding:var(--tile-pad); gap:5px; margin-bottom:6px; line-height:1.35; }
    .pb-board .pb-item strong { font-size:13px; font-weight:600; }
    .pb-board .pb-tags:empty { display:none; }
    .pb-tag,.pb-priority { border-left:3px solid var(--label-color,var(--divider-color)); }
    .pb-priority { justify-self:start; border-radius:4px; background:var(--secondary-background-color); padding:2px 6px; font-size:11px; }
    @media (max-width:600px) {
      .pb-header-v12 { padding:10px; }
      .pb-header-v12 .pb-primary .pb-filter:first-child { flex-basis:100%; }
      .pb-board { grid-auto-columns:minmax(210px,82vw); }
      .pb-density-compact { grid-auto-columns:minmax(180px,68vw); }
      .pb-arrow { min-width:32px; min-height:32px; }
    }
    section > div { display:flex; flex-direction:column; gap:12px; }
    .card { background:var(--ha-card-background, var(--card-background-color, #fff)); border-radius:var(--ha-card-border-radius, 12px); overflow:hidden;
            border:var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, rgba(127,127,127,.2))); box-shadow:var(--ha-card-box-shadow, none); }
    .card[hidden] { display:none; }
    .card.list { padding:12px 16px 14px; display:flex; flex-direction:column; gap:8px; }
    .cbody { padding:12px 16px 16px; display:flex; flex-direction:column; gap:10px; }
    .cbody:empty { display:none; }
    .lhead { display:flex; align-items:center; gap:8px; flex-wrap:wrap; min-height:36px; }
    .pick-acts { display:contents; }
    .lname { flex:1 1 140px; margin:0; font-size:12px; font-weight:500; letter-spacing:.05em; text-transform:uppercase; color:var(--secondary-text-color); }
    .rows { display:flex; flex-direction:column; gap:6px; container-type:inline-size; }
    .grow { flex:1; }
    /* Banner */
    .banner { position:relative; height:90px; overflow:hidden; background:#f2efe9; color:#1f2328; --gh-muted:#5d6670; container-type:inline-size; }
    .banner.night { background:#2a2b33; color:#fff; --gh-muted:rgba(255,255,255,.78); }
    .scene { position:absolute; right:20px; bottom:10px; width:min(360px, 44%); height:80px; }
    .ground { position:absolute; left:0; right:0; bottom:0; height:10px; background:repeating-linear-gradient(90deg, #c99a6b 0 38px, #b98a5c 38px 40px); box-shadow:inset 0 2px 0 #a97c50; }
    .night .ground { background:repeating-linear-gradient(90deg, #4a3a2c 0 38px, #3e3024 38px 40px); box-shadow:inset 0 2px 0 #5a4634; }
    .s-mon { fill:#2d3440; } .night .s-mon { fill:#0f141b; }
    .s-scr { fill:#f8f9fb; } .night .s-scr { fill:#1e2733; }
    .s-desk { fill:#a97c50; } .night .s-desk { fill:#5a4634; }
    .s-deskd { fill:#8f6743; } .night .s-deskd { fill:#46362a; }
    .s-mug { fill:#fff; stroke:#c9ced4; } .night .s-mug { fill:#d8dce2; stroke:#aab1bb; }
    .s-handle { stroke:#c9ced4; } .night .s-handle { stroke:#aab1bb; }
    .s-pot { fill:#d08a5a; } .night .s-pot { fill:#7a4f34; }
    .s-leaf { fill:#6aa56a; transform-box:fill-box; transform-origin:50% 100%; animation:gh-sway 4s ease-in-out infinite; } .night .s-leaf { fill:#3f6e46; }
    .s-pulse { animation:gh-pulse 1.6s ease-in-out infinite; }
    @keyframes gh-sway { 0%, 100% { transform:rotate(-4deg); } 50% { transform:rotate(4deg); } }
    @keyframes gh-pulse { 50% { opacity:.25; } }
    @media (prefers-reduced-motion: reduce) { .scene * { animation:none !important; } }
    .bhead { position:absolute; left:0; top:0; bottom:10px; right:calc(min(360px, 44%) + 28px); padding:0 16px; display:flex; align-items:center; gap:12px; min-width:0; }
    .badge-ic { width:40px; height:40px; flex:none; border-radius:50%; display:grid; place-items:center; color:var(--tone, var(--gh-accent));
                background:rgba(255,255,255,.62); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--tone, var(--gh-accent)) 24%, transparent); }
    .badge-ic .i { width:24px; height:24px; }
    .night .badge-ic { background:rgba(255,255,255,.12); color:color-mix(in srgb, var(--tone, var(--gh-accent)) 72%, #fff); box-shadow:inset 0 0 0 1px rgba(255,255,255,.14); }
    .btitles { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
    .brow { display:flex; align-items:center; flex-wrap:wrap; gap:4px 8px; min-width:0; }
    .bname { font-size:16px; font-weight:500; line-height:1.25; white-space:nowrap; }
    .bsub { font-size:13px; line-height:18px; color:var(--gh-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .stpill { display:inline-flex; align-items:center; gap:4px; padding:1px 8px; border-radius:12px; font-size:11px; font-weight:500; line-height:16px; white-space:nowrap;
              --c:var(--gh-accent); background:color-mix(in srgb, var(--c) 18%, rgba(255,255,255,.78)); color:color-mix(in srgb, var(--c) 45%, #0d2a45); }
    .stpill::before { content:""; width:7px; height:7px; border-radius:50%; background:var(--c); }
    .stpill.good { --c:var(--tone-good); } .stpill.warn { --c:var(--tone-warn); } .stpill.bad { --c:var(--tone-bad); } .stpill.muted { --c:#8a96a6; }
    .night .stpill { background:color-mix(in srgb, var(--c) 30%, rgba(8,18,38,.55)); color:color-mix(in srgb, var(--c) 35%, #fff); }
    @container (max-width:420px) { .scene { display:none; } .bhead { right:0; } }
    /* Tiles and rows */
    .kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:8px; }
    .tile { display:flex; align-items:center; gap:10px; min-height:56px; padding:8px 10px 8px 8px; border-radius: 10px; background:var(--gh-sec); box-sizing:border-box; min-width:0; }
    .kv { display:flex; flex-direction:column; min-width:0; }
    .kv b { font-size:17px; font-weight:500; line-height:1.2; }
    .kv span { font-size:12px; color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .ic { width:40px; height:40px; flex:none; border-radius:50%; display:grid; place-items:center; color:var(--primary-text-color);
          background:color-mix(in srgb, var(--secondary-text-color) 14%, transparent); }
    .ic .i { width:20px; height:20px; }
    .ic.acc { color:var(--gh-ink); background:color-mix(in srgb, var(--gh-accent) 16%, transparent); }
    .ic.good { color:color-mix(in srgb, var(--tone-good) 70%, var(--primary-text-color)); background:color-mix(in srgb, var(--tone-good) 16%, transparent); }
    .ic.gold { color:#9a6b00; background:rgba(232,168,0,.18); }
    .ic.blue { color:color-mix(in srgb, #3b82f6 75%, var(--primary-text-color)); background:color-mix(in srgb, #3b82f6 16%, transparent); }
    .row { border-top:0; padding:8px 10px 8px 8px; min-height:56px; border-radius:10px; background:var(--gh-sec); box-sizing:border-box; border:1px solid transparent; }
    .row.open { border-color:color-mix(in srgb, var(--gh-accent) 40%, transparent); }
    .row.sel { background:color-mix(in srgb, var(--gh-accent) 9%, var(--gh-sec)); border-color:color-mix(in srgb, var(--gh-accent) 26%, transparent); }
    .row.confirm { border-color:color-mix(in srgb, var(--tone-bad) 45%, transparent); background:color-mix(in srgb, var(--tone-bad) 8%, var(--gh-sec)); margin:0; }
    .who { all:unset; flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; cursor:default; }
    button.who { cursor:pointer; border-radius:6px; }
    button.who:focus-visible { outline:2px solid var(--gh-accent); outline-offset:2px; }
    .who .n { font-size:14px; font-weight:500; flex:none; }
    .who .s { font-size:12px; color:var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .chev { all:unset; width:28px; height:36px; flex:none; display:grid; place-items:center; cursor:pointer; color:var(--secondary-text-color); border-radius:6px; }
    .chev .i { transition:transform .15s; }
    .row.open .chev .i { transform:rotate(90deg); }
    .chev:focus-visible { outline:2px solid var(--gh-accent); }
    .info { gap:6px; flex-wrap:wrap; justify-content:flex-end; }
    .info > span { height:24px; padding:0 8px; border-radius:12px; font-size:12px; font-weight:500; color:var(--primary-text-color); background:var(--card-background-color, #fff); }
    .info .star { color:#9a6b00; } .info .ok { color:color-mix(in srgb, var(--tone-good) 70%, var(--primary-text-color)); }
    .info .pr, .info .tag { color:var(--gh-ink); } .info .dl { color:color-mix(in srgb, #3b82f6 75%, var(--primary-text-color)); }
    .info .i, .info .star .i, .info .ok .i, .info .tag .i, .info .dl .i { color:inherit; }
    .row .link { width:36px; height:36px; background:var(--card-background-color, #fff); color:var(--primary-text-color); }
    .row .link:hover { color:var(--gh-ink); background:var(--card-background-color, #fff); }
    .detail { padding:0 0 4px 38px; }
    /* No filled button (ha-* charter): an outline on a see-through face, 36 px high (border-box). The main action of a
       block (save, create, follow) shows by its accent outline, icon and text, a destructive one in red; the others
       are neutral. */
    .act { min-height:36px; box-sizing:border-box; padding:0 13px; border-radius:18px; border:1px solid color-mix(in srgb, var(--gh-accent) 60%, transparent); color:color-mix(in srgb, var(--gh-accent) 40%, var(--primary-text-color, #212121)); background:transparent; }
    .act .i { color:var(--gh-accent); }
    .act:hover:not([disabled]) { background:color-mix(in srgb, var(--gh-accent) 8%, transparent); border-color:color-mix(in srgb, var(--gh-accent) 40%, transparent); }
    .act.quiet { color:var(--primary-text-color); border-color:color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent); background:transparent; }
    .act.quiet .i { color:var(--secondary-text-color); }
    .act.quiet:hover:not([disabled]) { background:color-mix(in srgb, var(--gh-accent) 8%, transparent); border-color:color-mix(in srgb, var(--gh-accent) 40%, transparent); }
    .row .act.quiet { background:transparent; }
    .act.bad { color:color-mix(in srgb, var(--tone-bad) 40%, var(--primary-text-color, #212121)); border-color:color-mix(in srgb, var(--tone-bad) 60%, transparent); background:transparent; }
    .row > .act { min-width:0; }
    .search { flex:0 1 260px; min-width:160px; height:36px; border:0; border-radius:18px; padding:0 4px 0 12px; gap:6px; color:var(--secondary-text-color); background:var(--gh-sec); }
    .search .i { width:16px; height:16px; }
    .search:focus-within { box-shadow:inset 0 0 0 2px var(--gh-accent); }
    .search input { padding:8px 6px; color:var(--primary-text-color); }
    /* Segmented choices: an outlined group on a see-through face, the chosen one ringed in the accent (no fill). */
    .seg { display:inline-flex; flex-wrap:wrap; gap:2px; padding:2px; border-radius:18px; box-sizing:border-box; border:1px solid color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent); background:transparent; }
    .seg button { border:0; background:none; cursor:pointer; font:inherit; font-size:13px; font-weight:500; padding:6px 12px; border-radius:15px; color:var(--secondary-text-color); }
    .seg button:hover { color:var(--primary-text-color); }
    .seg button[aria-pressed="true"] { background:transparent; color:color-mix(in srgb, var(--gh-accent) 40%, var(--primary-text-color, #212121)); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--gh-accent) 60%, transparent); }
    .seg button:focus-visible, .chip:focus-visible { outline:2px solid var(--gh-accent); outline-offset:1px; }
    .chips { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
    /* Branches: the date and age of the last commit, the select-all box */
    .row .bdate { cursor:default; min-height:24px; font-size:12px; font-variant-numeric:tabular-nums; background:var(--gh-sec); border-color:transparent; }
    .row a.rev { text-decoration:none; display:inline-flex; align-items:center; gap:3px; }
    .ball { display:inline-flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; }
    /* New repository: the topics typed as chips (not buttons), the result next to the Create button */
    .ctopics:empty { display:none; }
    .ctopics .chip { cursor:default; min-height:26px; font-size:12px; background:var(--gh-sec); border-color:transparent; }
    .cnote { display:flex; flex-direction:column; gap:2px; min-width:0; }
    .cnote a { color:var(--gh-accent); font-weight:600; }
    .chip { display:inline-flex; align-items:center; gap:6px; min-height:34px; padding:0 12px; border-radius:18px; box-sizing:border-box; border:1px solid color-mix(in srgb, var(--primary-text-color, #212121) 18%, transparent); cursor:pointer;
            font:inherit; font-size:13px; font-weight:500; color:var(--primary-text-color); background:transparent; }
    button.chip:hover { background:color-mix(in srgb, var(--gh-accent) 8%, transparent); border-color:color-mix(in srgb, var(--gh-accent) 40%, transparent); }
    .chip em { font-style:normal; font-size:11.5px; opacity:.7; }
    .chip[aria-pressed="true"] { color:color-mix(in srgb, var(--gh-accent) 40%, var(--primary-text-color, #212121)); background:transparent; border-color:color-mix(in srgb, var(--gh-accent) 60%, transparent); }
    .row .pick-repo { width:20px; height:20px; border-radius:6px; border-color:#9aa3ae; }
    /* Issues and pull requests: a row per item */
    a.row.item { gap:10px; align-items:center; text-decoration:none; color:inherit; }
    a.row.item:hover { background:color-mix(in srgb, var(--gh-accent) 7%, var(--gh-sec)); }
    a.row.item:hover .n { color:var(--gh-ink); }
    .item .who .n { white-space:normal; overflow-wrap:anywhere; }
    .item .who .s { white-space:normal; }
    .item .cnt { display:flex; flex-wrap:wrap; gap:6px; justify-content:flex-end; max-width:45%; flex:none; }
    .item .cnt .com { display:inline-flex; align-items:center; gap:3px; height:22px; padding:0 8px; border-radius:11px; font-size:12px; background:var(--card-background-color, #fff); color:var(--secondary-text-color); }
    .item .cnt .com .i { width:13px; height:13px; }
    .rev, .lbl { display:inline-flex; align-items:center; gap:4px; font-size:11.5px; line-height:16px; padding:3px 9px; border-radius:12px; white-space:nowrap; }
    .rev::before { content:""; width:7px; height:7px; border-radius:50%; background:currentColor; opacity:.85; }
    .rev.muted { background:var(--card-background-color, #fff); }
    @container (max-width:600px) {
      .row:not(.confirm):not(.item) { flex-wrap:wrap; row-gap:6px; }
      .row .who { flex:1 1 calc(100% - 120px); }
      .row .info { order:2; flex:1 1 100%; justify-content:flex-start; padding-left:38px; }
      .row .info .tag { display:none; }
      .item .cnt { max-width:none; flex:1 1 100%; justify-content:flex-start; order:2; padding-left:50px; }
      a.row.item { flex-wrap:wrap; }
      .detail { padding-left:0; }
    }
    /* Settings: switches, the refresh interval as a segmented choice, the save bar */
    .toggle.row { cursor:pointer; gap:12px; }
    .toggle .who { cursor:pointer; }
    .toggle .who small { font-size:12px; color:var(--secondary-text-color); }
    .toggle.row > .seg { flex:none; flex-direction:row; flex-wrap:nowrap; gap:2px; font-size:inherit; background:transparent; }
    input.sw { appearance:none; -webkit-appearance:none; width:40px; height:24px; margin:0; flex:none; border-radius:12px; position:relative; cursor:pointer;
               background:color-mix(in srgb, var(--secondary-text-color) 45%, transparent); transition:background .15s; }
    input.sw::after { content:""; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; background:#fff; box-shadow:0 1px 2px rgba(0,0,0,.25); transition:left .15s; }
    input.sw:checked { background:var(--gh-accent); }
    input.sw:checked::after { left:19px; }
    input.sw:focus-visible { outline:2px solid var(--gh-accent); outline-offset:2px; }
    .interval { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
    .interval .field { width:110px; flex:none; }
    .interval .ctl-l { font-size:13px; flex-basis:100%; }
    /* Notifications of My repositories without the background fetch: shown dimmed and locked */
    .rows.off .row.toggle { opacity:.55; }
    .interval small.note { flex:1 1 220px; font-size:12px; }
    .field { border:0; border-radius:10px; background:var(--gh-sec); min-height:44px; align-items:center; }
    .field:focus-within { box-shadow:inset 0 0 0 2px var(--gh-accent); }
    .savebar { padding:10px 12px; display:flex; align-items:center; gap:8px; flex-wrap:wrap; position:sticky; bottom:12px; z-index:1; }
    .savebar .note { flex:1; text-align:right; font-size:12.5px; }
`;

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

class GitHubPanel extends HTMLElement {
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

// What several tabs draw alike: the header card's banner, counters (compact numbers, tiles, the head's totals), a
// repository's details and To handle (Repositories and My repositories).
// Its methods join GitHubPanel (githubPanelMixin), like each tab's.
class GitHubPanelShared {
  /** "1.8K" in the panel's language. */
  _compact(n) {
    try {
      return this._nf(true).format(n);
    } catch (_err) {
      return String(n);
    }
  }

  /** The header tiles of a list of repositories: `sum(key)` totals a counter over them (null when none is known). */
  _kpiTilesHtml(sum, exactDownloads = false) {
    const esc = githubPanelEsc;
    const tile = (key, icon, tone, label) => {
      const v = sum(key);
      const exact = exactDownloads && key === "latest_release_downloads";
      return `<div class="tile"><span class="ic ${tone}">${githubPanelIcon(icon)}</span><div class="kv"><b>${esc(v === null ? "—" : exact ? this._nf(false).format(v) : this._compact(v))}</b><span>${esc(this._t(label))}</span></div></div>`;
    };
    return [
      tile("stargazers_count", "star", "gold", "stars"),
      tile("issues_count", "issue", "good", "sort_issues"),
      tile("pulls_count", "pr", "acc", "sort_pulls"),
      tile("latest_release_downloads", "download", "blue", "downloads"),
    ].join("");
  }

  /** owner/name as two lines: the name, then the owner. */
  _repoWho(name) {
    const esc = githubPanelEsc;
    const [owner, repo] = String(name).split("/");
    return `<span class="n" title="${esc(name)}">${esc(repo || name)}</span><span class="s">${esc(owner)}</span>`;
  }

  /** Whether `name` is a repository of the GitHub integration's account (followed from My repositories). */
  _isMine(name) {
    const login = this._overview?.login || this._owned?.login;
    return Boolean(login) && String(name).split("/")[0].toLowerCase() === login.toLowerCase();
  }

  /** The latest open pull requests and issues of `items` (at most `limit`), newest first, with the button that copies
   * their links (`action`). */
  _handleCardHtml(items, limit, action, none, allIssues = false) {
    const esc = githubPanelEsc;
    const pending = this._handleItems(items, limit, allIssues);
    const copy = pending.length
      ? `<button class="act quiet" data-action="${action}">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>`
      : "";
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("to_handle"))}${pending.length ? ` · ${pending.length}` : ""}</h2><span class="grow"></span>${copy}</div>
        <div class="rows">${pending.length ? pending.map(([i, kind]) => this._itemHtml(i, kind)).join("") : `<div class="note">${esc(this._t(none))}</div>`}</div>
      </div>`;
  }

  /** `[item, kind]` of the open pull requests and issues of `items`, most recently updated first, at most `limit`
   * (`allIssues`: every issue, and at most `limit` pull requests). */
  _handleItems(items, limit, allIssues = false) {
    const newest = (a, b) => String(b[0].updated || "").localeCompare(String(a[0].updated || ""));
    const pulls = (items?.pulls || []).map((i) => [i, "pulls"]);
    const issues = (items?.issues || []).map((i) => [i, "issues"]);
    if (allIssues) return [...pulls.sort(newest).slice(0, limit), ...issues].sort(newest);
    return [...pulls, ...issues].sort(newest).slice(0, limit);
  }

  /** A row's counters from `value(key)` (a string or a number, null when unknown): stars, open issues, open pull
   * requests, release, downloads. */
  _countsHtml(value) {
    const count = (key, icon, label, cls) => {
      const raw = value(key);
      if (raw === null || raw === undefined || raw === "") return "";
      const v = String(raw);
      const n = Number(v);
      let text = v;
      try {
        text = Number.isFinite(n) ? this._nf(true).format(n) : v;
      } catch (_err) {
        // unknown locale: the raw value
      }
      return `<span class="${cls}" title="${githubPanelEsc(`${this._t(label)}: ${v}`)}">${githubPanelIcon(icon)}${githubPanelEsc(text)}</span>`;
    };
    return [
      count("stargazers_count", "star", "stars", "star"),
      count("issues_count", "issue", "issues", "ok"),
      count("pulls_count", "pr", "pulls", "pr"),
      count("latest_release", "tag", "release", "tag"),
      count("latest_release_downloads", "download", "downloads", "dl"),
    ].join("");
  }

  /** Counter tiles (icon in its colour, label, compact value, exact value in the tooltip): `get(key)` gives the
   * value (null: unknown) and, for a sensor, its entity. */
  _statTilesHtml(stats, get) {
    const esc = githubPanelEsc;
    const tiles = stats.map(([key, label, icon, cls]) => {
      const { v, entity } = get(key);
      let full = v === null ? "—" : String(v);
      try {
        if (v !== null) full = this._nf(false).format(v);
      } catch (_err) {
        // unknown locale: the plain number
      }
      const title = esc(`${this._t(label)}: ${full}`);
      const attrs = entity ? ` data-entity="${esc(entity)}" role="button" tabindex="0"` : "";
      return `<div class="dt-tile c-${cls}"${attrs} title="${title}" aria-label="${title}">${githubPanelIcon(icon)}<div>
          <div class="k">${esc(this._t(label))}</div><div class="v">${v === null ? "—" : esc(this._compact(v))}</div></div></div>`;
    });
    return tiles.length ? `<div class="dt-tiles">${tiles.join("")}</div>` : "";
  }

  /** A link to a GitHub page (web links only: a state attribute never becomes a javascript: URL). */
  _ghLink(url) {
    const u = /^https?:\/\//i.test(String(url || "")) ? String(url) : "";
    const title = githubPanelEsc(this._t("open_github"));
    return u ? `<a class="dt-link" href="${githubPanelEsc(u)}" target="_blank" rel="noopener noreferrer" title="${title}" aria-label="${title}">${githubPanelIcon("open")}</a>` : "";
  }

  /** The details' body: the tiles, then the latest activity — `[key, icon, { state, sha, number, tag, url } | null
   * (unknown), entity?]` (a row with an entity opens its more-info dialog). */
  _detailBodyHtml(tiles, latest) {
    const esc = githubPanelEsc;
    const rows = latest.map(([key, icon, a, entity]) => {
      let value = a ? esc(String(a.state).split("\n")[0]) : "—";
      if (a && key === "latest_commit" && a.sha) value += `<small>${esc(String(a.sha).slice(0, 7))}</small>`;
      if (a && a.number !== undefined && a.number !== null) value += `<small>#${esc(a.number)}</small>`;
      if (a && key === "latest_release" && a.tag && a.tag !== a.state) value += `<small>${esc(a.tag)}</small>`;
      const label = esc(this._t(`d_${key}`));
      const attrs = entity ? ` data-entity="${esc(entity)}" role="button" tabindex="0"` : "";
      return `<div class="dt-row"${attrs} title="${label}">
          ${githubPanelIcon(icon)}<span class="k">${label}</span><span class="v">${value}</span>${a ? this._ghLink(a.url) : ""}</div>`;
    });
    const body = `${tiles}${rows.length ? `<div class="dt-latest">${rows.join("")}</div>` : ""}`;
    return body ? `<div class="dt">${body}</div>` : "";
  }

  /** A tab's header in its first card: its icon, title, status pill and a line under them (the illustration is the
   * panel's top bar). */
  _banner(icon, title, pill, sub, tone) {
    const esc = githubPanelEsc;
    const pillHtml = pill ? `<span class="stpill ${pill.tone || ""}" role="status">${esc(pill.text)}</span>` : "";
    return `<div class="thead"><span class="badge-ic"${tone ? ` style="--tone:${tone}"` : ""}>${githubPanelIcon(icon)}</span>
        <div class="btitles"><div class="brow"><span class="bname">${esc(title)}</span>${pillHtml}</div>${sub ? `<div class="bsub">${esc(sub)}</div>` : ""}</div></div>`;
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelShared);

// Repositories tab: the followed repositories of other accounts, the suggestions, Add a repository, their
// counters and details (also drawn by My repositories), To handle and the account.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelRepos {
  // ── Repositories tab ──

  /** Rows to show: followed and offered repositories matching the search, followed first, then by name. */
  /**
   * Rows to show: followed and offered repositories matching the search, in the chosen order. `followed` (the
   * default): followed first, then by name; `name`: all by name; `stars`, `issues`, `pulls`: the followed ones by
   * that live counter (highest first), then the others by name, which have no counter.
   */
  _rows() {
    const o = this._overview;
    const q = this._query.trim().toLowerCase();
    const rows = [...this._followedOthers().map((name) => ({ name, followed: true })), ...o.offered.map((name) => ({ name, followed: false }))]
      .filter((r) => !q || r.name.toLowerCase().includes(q));
    const byName = (a, b) => a.name.localeCompare(b.name);
    const key = { stars: "stargazers_count", issues: "issues_count", pulls: "pulls_count" }[this._sort];
    if (this._sort === "name") return rows.sort(byName);
    if (key) {
      const n = (r) => (r.followed ? this._number(r.name, key) : null) ?? -1;
      return rows.sort((a, b) => n(b) - n(a) || Number(b.followed) - Number(a.followed) || byName(a, b));
    }
    return rows.sort((a, b) => Number(b.followed) - Number(a.followed) || byName(a, b));
  }

  /** The followed repositories of other accounts: the ones the Repositories tab lists (yours are in My repositories). */
  _followedOthers() {
    return (this._overview?.followed || []).filter((name) => !this._isMine(name));
  }

  /** A live counter of a followed repository (its GitHub sensor), or null. */
  _number(repo, key) {
    const s = this._hass?.states?.[this._overview?.sensors?.[repo]?.[key]];
    const v = Number(s?.state);
    return s && s.state !== "" && Number.isFinite(v) ? v : null;
  }

  /** The sum of a live counter over the followed repositories, or null when none is known. */
  _sum(key) {
    const values = this._followedOthers().map((r) => this._number(r, key)).filter((v) => v !== null);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  }

  /** The Repositories header's tiles: stars, open issues, open pull requests and downloads of the followed repositories. */
  _kpisHtml() {
    return this._kpiTilesHtml((key) => this._sum(key));
  }

  _renderRepos() {
    const host = this.shadowRoot.getElementById?.("repos");
    if (!host) return;
    githubPanelKeepView(host, () => this._drawRepos(host));
  }

  _drawRepos(host) {
    const esc = githubPanelEsc;
    const o = this._overview;
    const top = (pill, sub, body) =>
      `<div class="card top">${this._banner("code", this._t("repos"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!o) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    if (!o.configured) {
      host.innerHTML = top({ tone: "warn", text: this._t("add_github") }, "", `<div class="note">${esc(this._t("no_github"))}</div>
        <div class="bar"><button class="act" data-action="add-github">${githubPanelIcon("plus")}${esc(this._t("add_github"))}</button></div>`);
      this._bindRepos(host);
      return;
    }
    const rows = this._rows();
    const toFollow = rows.filter((r) => !r.followed).map((r) => r.name);
    // The selection keeps only repositories still offered (a follow, other settings, another panel)
    for (const name of this._selected) if (!o.offered.includes(name)) this._selected.delete(name);
    const selected = [...this._selected];
    const notes = [];
    if (o.state && o.state !== "loaded") notes.push(`<div class="note warn">${esc(this._t("not_loaded", { state: o.state }))}</div>`);
    if (o.offered_error && o.state === "loaded") notes.push(`<div class="note warn">${esc(this._t("offered_error"))}</div>`);
    if (this._busy) notes.push(`<div class="note" role="status">${esc(this._t("working"))}</div>`);
    else if (this._message) {
      // A failed load: tried again on its own, or at once with Retry.
      const retry = this._message === this._loadError ? ` <button class="act quiet" data-action="retry">${esc(this._t("retry"))}</button>` : "";
      notes.push(`<div class="note ${this._message.tone}" role="status">${esc(this._message.text)}${retry}</div>`);
    }
    const disabled = this._busy ? " disabled" : "";
    const rowHtml = (r) => {
      const link = `<a class="link" href="https://github.com/${esc(r.name)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a>`;
      if (this._confirm === r.name)
        return `<div class="row confirm"><div class="note">${esc(this._t("confirm_unfollow", { repo: r.name }))}</div>
          <div class="b"><button class="act quiet" data-action="cancel">${esc(this._t("cancel"))}</button>
          <button class="act bad" data-action="unfollow-confirmed" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button></div></div>`;
      if (!r.followed) {
        const label = esc(this._t("select_repo", { repo: r.name }));
        const on = this._selected.has(r.name);
        const box = `<input type="checkbox" class="pick-repo" data-repo="${esc(r.name)}" aria-label="${label}" title="${label}"${on ? " checked" : ""}${disabled}>`;
        return `<div class="row${on ? " sel" : ""}">${box}<span class="ic">${githubPanelIcon("code")}</span><div class="who">${this._repoWho(r.name)}</div>${link}
          <button class="act" data-action="follow" data-repo="${esc(r.name)}"${disabled}>${githubPanelIcon("plus")}${esc(this._t("follow"))}</button></div>`;
      }
      // A followed repository: the chevron or its name unfolds the GitHub Card's counters and latest activity under the row
      const open = this._expanded === r.name;
      return `<div class="row${open ? " open" : ""}">
          <button class="chev" data-action="expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${esc(this._t("details"))}" aria-label="${esc(this._t("details"))}">${githubPanelIcon("chevron")}</button>
          <span class="ic acc">${githubPanelIcon("code")}</span>
          <button class="who fold" data-action="expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${esc(this._t("details"))}">${this._repoWho(r.name)}</button>
          <span class="info" data-repo="${esc(r.name)}">${this._infoHtml(r.name)}</span>${link}
          <button class="act quiet" data-action="unfollow" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button></div>
        ${open ? `<div class="detail" data-repo="${esc(r.name)}">${this._detailHtml(r.name)}</div>` : ""}`;
    };
    const followedRows = rows.filter((r) => r.followed);
    const offeredRows = rows.filter((r) => !r.followed);
    const loadFailed = this._message && this._message === this._loadError;
    const account = this._accountHtml();
    const sorts = GITHUB_PANEL_SORTS.map(
      (v) => `<button data-sort="${v}" aria-pressed="${v === this._sort}">${esc(this._t(`sort_${v}`))}</button>`,
    ).join("");
    host.innerHTML = `
      ${top(null, "", `<div class="kpis">${this._kpisHtml()}</div>${notes.join("")}`)}
      <div id="handle">${this._handleHtml()}</div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("followed_head"))} · ${this._followedOthers().length}</h2>
          <div class="seg" role="group" aria-label="${esc(this._t("sort_label"))}">${sorts}</div></div>
        <div class="rows">${followedRows.length ? followedRows.map(rowHtml).join("") : loadFailed ? "" : `<div class="note">${esc(this._t(this._followedOthers().length ? "empty" : "no_followed_others"))}</div>`}</div>
      </div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("to_follow"))} · ${o.offered.length}</h2>
          <label class="search">${githubPanelIcon("search")}<input type="search" placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}" value="${esc(this._query)}"></label>
          <span class="pick-acts">${this._pickActsHtml(selected.length, toFollow.length)}</span>
        </div>
        ${this._addRepoHtml()}
        <div class="rows">${offeredRows.length ? offeredRows.map(rowHtml).join("") : `<div class="note">${esc(this._t("empty"))}</div>`}</div>
      </div>
      <div class="card list account-card"${account ? "" : " hidden"}><div class="account-slot">${account}</div></div>`;
    this._bindRepos(host);
    this._renderHead();
  }

  /** Add a repository of another account by its name or address (checked on GitHub, then followed). */
  _addRepoHtml() {
    const esc = githubPanelEsc;
    const r = this._addResult;
    const note = r
      ? `<div class="note ${r.ok ? "good" : r.error === "already" ? "warn" : "bad"}" role="status">${esc(
          r.ok
            ? this._t("add_done", { repo: r.repo })
            : ["invalid", "not_found", "already"].includes(r.error)
              ? this._t(`add_err_${r.error}`, { repo: r.repo || "" })
              : this._t("error", { error: r.error }),
        )}</div>`
      : "";
    const busy = this._busy || this._adding ? " disabled" : "";
    return `<form class="addrepo" data-action="add-repo"><span class="ctl-l">${esc(this._t("add_repo"))}</span>
        <label class="field">${githubPanelIcon("plus")}<input type="text" data-add-repo placeholder="${esc(this._t("add_repo_hint"))}" aria-label="${esc(this._t("add_repo"))}" value="${esc(this._addText || "")}" spellcheck="false" autocomplete="off" autocapitalize="off"></label>
        <button class="act" type="submit"${busy}>${esc(this._t("follow"))}</button>${note}</form>`;
  }

  /** Follows the repository typed in the Add field, then lists again (it moves to Followed). */
  async _addRepo() {
    const text = (this._addText || "").trim();
    if (!text || this._adding || this._busy) return;
    this._adding = true;
    this._addResult = null;
    this._renderRepos();
    try {
      this._addResult = await this._hass.callWS({ type: "github_card/add_repository", repo: text });
    } catch (err) {
      this._addResult = { ok: false, error: this._errorText(err) };
    }
    this._adding = false;
    if (this._addResult.ok) this._addText = "";
    await this._load();
  }

  /** Follow the selection / Follow all, redrawn alone when a box is ticked. */
  _pickActsHtml(selected, toFollow) {
    const esc = githubPanelEsc;
    const disabled = this._busy ? " disabled" : "";
    return `${selected ? `<button class="act" data-action="follow-selected"${disabled}>${githubPanelIcon("plus")}${esc(this._t("follow_selected", { n: selected }))}</button>` : ""}${
      toFollow > 1 ? `<button class="act quiet" data-action="follow-all"${disabled}>${esc(this._t("follow_all", { n: toFollow }))}</button>` : ""
    }`;
  }

  /** To handle: the latest open pull requests and issues of the followed repositories of other accounts (yours are
   * in To handle of My repositories; the Issues and Pull requests tabs hold the full lists); nothing before the items
   * load or without followed repositories of other accounts. */
  _handleHtml() {
    const items = this._handleOthers();
    if (!items || !this._followedOthers().length) return "";
    return this._handleCardHtml(items, 6, "copy-handle", "nothing_to_handle");
  }

  /** The loaded items of the followed repositories, those of your own left out (null before they load). */
  _handleOthers() {
    const items = this._items;
    if (!items || items.pending || items.error) return null;
    const others = (i) => !this._isMine(i.repo);
    return { ...items, issues: (items.issues || []).filter(others), pulls: (items.pulls || []).filter(others) };
  }

  /** Redraw only the To handle card (the items changed): the Repositories tab's search keeps its focus. */
  _renderHandle() {
    const slot = this.shadowRoot?.getElementById?.("handle");
    if (!githubPanelSetHtml(slot, this._handleHtml())) return;
    slot.querySelector("[data-action=copy-handle]")?.addEventListener("click", (ev) =>
      this._copyLinks(this._handleItems(this._handleOthers(), 6).map(([i]) => i), ev.currentTarget),
    );
  }

  /** Live counters of a followed repository, from its GitHub sensors: stars, open issues, open pull requests, release. */
  _infoHtml(repo) {
    const ids = this._overview?.sensors?.[repo] || {};
    return this._countsHtml((key) => {
      const s = this._hass?.states?.[ids[key]];
      return s && s.state !== "unavailable" && s.state !== "unknown" ? s.state : null;
    });
  }

  /** A GitHub sensor's live state object, or undefined. */
  _state(id) {
    return id ? this._hass?.states?.[id] : undefined;
  }

  /** Counter tiles of the sensors given (a tile opens its sensor's more-info dialog). */
  _tilesHtml(ids, stats) {
    return this._statTilesHtml(
      stats.filter(([key]) => ids[key]),
      (key) => {
        const s = this._state(ids[key]);
        return { v: s && s.state !== "" && Number.isFinite(Number(s.state)) ? Number(s.state) : null, entity: ids[key] };
      },
    );
  }

  /** The unfolded repository: its counters, then its latest release, tag, commit, pull request, issue and discussion. */
  _detailHtml(repo) {
    const ids = this._overview?.sensors?.[repo] || {};
    const latest = GITHUB_PANEL_LATEST.filter(([key]) => ids[key]).map(([key, icon]) => {
      const s = this._state(ids[key]);
      const unknown = !s || s.state === "unavailable" || s.state === "unknown";
      return [key, icon, unknown ? null : { state: s.state, ...(s.attributes || {}) }, ids[key]];
    });
    return this._detailBodyHtml(this._tilesHtml(ids, GITHUB_PANEL_REPO_STATS), latest);
  }

  /** The GitHub account (followers, following, public repositories and gists) under the lists: empty without its
   * sensors (disabled by default in the GitHub integration), and its card hidden then. */
  _accountHtml() {
    const ids = this._overview?.account || {};
    if (!Object.values(ids).some((id) => this._state(id))) return "";
    const tiles = this._tilesHtml(ids, GITHUB_PANEL_USER_STATS);
    if (!tiles) return "";
    const login = this._overview?.login || "";
    const label = githubPanelEsc(login ? `${this._t("d_account")} · ${login}` : this._t("d_account"));
    const link = login ? this._ghLink(`https://github.com/${login}`) : "";
    return `<div class="dt"><div><div class="dt-sec">${githubPanelIcon("account")}<span class="label" title="${label}">${label}</span>${link}</div>${tiles}</div></div>`;
  }

  /** Totals of the followed repositories for the head: stars, and open issues and pull requests. */
  _totalsHtml() {
    const sum = (key) => this._sum(key);
    const fmt = (n) => this._compact(n);
    const stars = sum("stargazers_count");
    const issues = sum("issues_count");
    const pulls = sum("pulls_count");
    const parts = [];
    if (stars !== null) parts.push(`<span title="${githubPanelEsc(`${this._t("stars")}: ${stars}`)}">${githubPanelIcon("star")}${fmt(stars)}</span>`);
    if (issues !== null || pulls !== null)
      parts.push(`<span>${githubPanelEsc(this._t("open_n", { n: fmt((issues || 0) + (pulls || 0)) }))}</span>`);
    return parts.join("");
  }

  /** Total downloads of the followed repositories, shown at the foot of the Repositories tab. */
  _downloadsTotalHtml() {
    const values = this._followedOthers()
      .map((r) => this._number(r, "latest_release_downloads"))
      .filter((v) => v !== null);
    if (!values.length) return "";
    const total = values.reduce((a, b) => a + b, 0);
    let n = String(total);
    try {
      n = this._nf(false).format(total);
    } catch (_err) {
      // unknown locale: the plain number
    }
    return `${githubPanelIcon("download")}<span>${githubPanelEsc(this._t("total_downloads", { n }))}</span>`;
  }

  /** Counters of the rows follow the sensors without rebuilding the list (the search field keeps its focus). */
  _updateInfo() {
    // Compared with the markup last set, not innerHTML (never equal once parsed): rewritten only when a counter changed
    githubPanelSetHtml(this.shadowRoot.querySelector?.("#repos .kpis"), this._kpisHtml());
    const slot = this.shadowRoot.querySelector?.("#repos .account-slot");
    if (slot) {
      const html = this._accountHtml();
      githubPanelSetHtml(slot, html);
      slot.closest(".account-card").hidden = !html;
    }
    for (const span of this.shadowRoot.querySelectorAll?.("#repos .info") || []) githubPanelSetHtml(span, this._infoHtml(span.dataset.repo));
    for (const detail of this.shadowRoot.querySelectorAll?.("#repos .detail") || []) githubPanelSetHtml(detail, this._detailHtml(detail.dataset.repo));
  }

  _bindRepos(host) {
    host.querySelector("[data-action=copy-handle]")?.addEventListener("click", (ev) =>
      this._copyLinks(this._handleItems(this._handleOthers(), 6).map(([i]) => i), ev.currentTarget),
    );
    const add = host.querySelector("form[data-action=add-repo]");
    add?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      this._addRepo();
    });
    add?.querySelector("input[data-add-repo]")?.addEventListener("input", (ev) => {
      this._addText = ev.target.value;
    });
    for (const button of host.querySelectorAll("[data-sort]")) button.addEventListener("click", () => {
      this._sort = GITHUB_PANEL_SORTS.includes(button.dataset.sort) ? button.dataset.sort : "followed";
      // Remembered in this browser only, like the panel's other display choices
      try {
        localStorage.setItem("github_card.repos_sort", this._sort);
      } catch (_err) {
        // no storage (private window, blocked site data): the choice lasts until the page is left
      }
      this._renderRepos();
    });
    const input = host.querySelector("input[type=search]");
    input?.addEventListener("input", () => {
      this._query = input.value;
      const at = input.selectionStart;
      this._renderRepos();
      const again = this.shadowRoot.querySelector("#repos input[type=search]");
      again?.focus({ preventScroll: true });
      again?.setSelectionRange(at, at);
    });
    for (const box of host.querySelectorAll("input.pick-repo"))
      box.addEventListener("change", () => {
        if (box.checked) this._selected.add(box.dataset.repo);
        else this._selected.delete(box.dataset.repo);
        // Updated in place, not redrawn: the list stays where it was scrolled (Safari jumped to the top)
        const slot = host.querySelector(".pick-acts");
        if (!slot) return this._renderRepos();
        box.closest(".row")?.classList.toggle("sel", box.checked);
        slot.innerHTML = this._pickActsHtml(this._selected.size, this._rows().filter((r) => !r.followed).length);
        for (const button of slot.querySelectorAll("[data-action]"))
          button.addEventListener("click", () => this._repoAction(button.dataset.action, button.dataset.repo));
      });
    for (const button of host.querySelectorAll("[data-action]"))
      button.addEventListener("click", () => this._repoAction(button.dataset.action, button.dataset.repo));
  }

  _repoAction(action, repo) {
    if (action === "add-github") return this._navigate("/config/integrations/dashboard/add?domain=github");
    if (action === "retry") return this._reload();
    if (action === "follow") return this._follow([repo], []);
    // The ticked repositories, hidden by the search or not, in one command
    if (action === "follow-selected") return this._follow([...this._selected], []);
    if (action === "follow-all")
      return this._follow(
        this._rows()
          .filter((r) => !r.followed)
          .map((r) => r.name),
        [],
      );
    if (action === "unfollow") this._confirm = repo;
    if (action === "cancel") this._confirm = null;
    // One repository unfolded at a time; its name again folds it
    if (action === "expand") return this._toggleExpand(repo);
    if (action === "unfollow-confirmed") {
      this._confirm = null;
      return this._follow([], [repo]);
    }
    this._renderRepos();
  }

  /** Unfolds `repo` (folding the one open) in place, so the list keeps its scroll; redrawn if a row is missing. */
  _toggleExpand(repo) {
    const before = this._expanded;
    this._expanded = before === repo ? null : repo;
    const host = this.shadowRoot.getElementById?.("repos");
    const rows = [before, this._expanded].filter(Boolean).map((name) => [name, this._repoRow(host, name)]);
    if (!host?.querySelector || rows.some(([, row]) => !row)) return this._renderRepos();
    for (const [name, row] of rows) {
      const open = name === this._expanded;
      row.classList.toggle("open", open);
      for (const b of row.querySelectorAll('[data-action="expand"]')) b.setAttribute("aria-expanded", String(open));
      if (row.nextElementSibling?.classList.contains("detail")) row.nextElementSibling.remove();
      if (open) {
        const detail = document.createElement("div");
        detail.className = "detail";
        detail.dataset.repo = name;
        detail.innerHTML = this._detailHtml(name);
        row.after(detail);
      }
    }
  }

  /** The followed row of `repo` in the Repositories tab, or null. */
  _repoRow(host, repo) {
    for (const b of host?.querySelectorAll?.(".chev[data-repo]") || []) if (b.dataset.repo === repo) return b.closest(".row");
    return null;
  }

  /** Follows and unfollows in one command (one reload of the GitHub integration), then lists again. */
  async _follow(add, remove) {
    if (this._busy || (!add.length && !remove.length)) return;
    this._busy = true;
    this._message = null;
    this._renderRepos();
    this._renderOwned();
    try {
      const res = await this._hass.callWS({ type: "github_card/follow", add, remove });
      if (!res.ok) this._message = { tone: "bad", text: this._t("error", { error: res.error }) };
      else {
        this._selected.clear();
        const text = [this._t("done", { added: res.added.length, removed: res.removed.length })];
        if (res.skipped.length) text.push(this._t("skipped", { names: res.skipped.join(", ") }));
        this._message = { tone: res.skipped.length ? "warn" : "good", text: text.join(" · ") };
      }
    } catch (err) {
      this._message = { tone: "bad", text: this._t("error", { error: err?.message || err }) };
    }
    this._busy = false;
    // The followed repositories changed: show the items as loading until the background poller (triggered by the
    // follow on the server) pushes the new ones.
    this._items = null;
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    this._updateTabBadges();
    await this._load();
  }

  _navigate(path) {
    history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelRepos);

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

// Issues and Pull requests tabs: the open items of the followed repositories, the repository filter, the copy of
// their links.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelItems {
  // ── Issues and Pull requests tabs ──

  /** Open issues or pull requests across the followed repositories, for the tab badge; null for other tabs or before loading. */
  _tabCount(tab) {
    // My repositories: the open pull requests of others (its To handle); My issues: the open issues — of all my
    // repositories, To handle's counts
    if (tab === "owned" || tab === "myissues") {
      const t = this._ownedTodo;
      if (!t || t.busy || t.error) return null;
      const key = tab === "owned" ? "pulls" : "issues";
      return Object.values(t.totals || {}).reduce((n, c) => n + (c[key] || 0), 0);
    }
    if (tab !== "issues" && tab !== "pulls") return null;
    if (!this._items || this._items.error) return null;
    return Object.values(this._items.totals || {}).reduce((n, t) => n + (t[tab] || 0), 0);
  }

  /** Refresh the open-count badge on the My repositories, My issues, Issues and Pull requests tabs, after their items
   * load. */
  _updateTabBadges() {
    const root = this.shadowRoot;
    if (!root) return;
    for (const tab of ["owned", "myissues", "issues", "pulls"]) {
      const button = root.getElementById?.(`tabbtn-${tab}`);
      if (!button) continue;
      const count = this._tabCount(tab);
      let badge = button.querySelector(".badge");
      if (count) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "badge";
          badge.setAttribute("aria-hidden", "true");
          button.appendChild(badge);
        }
        badge.textContent = String(count);
      } else if (badge) {
        badge.remove();
      }
    }
  }

  // The Refresh button: query GitHub now (out of the poller's cycle). The fresh items come back both as the
  // result and, because the server dispatches an update, through the items subscription.
  async _refreshItems() {
    this._itemsBusy = true;
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    try {
      this._items = await this._hass.callWS({ type: "github_card/items", refresh: true });
    } catch (err) {
      this._items = { issues: [], pulls: [], totals: {}, error: this._errorText(err) };
    }
    this._itemsBusy = false;
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    this._updateTabBadges();
  }

  /** "3 days ago" in the panel's language. */
  _ago(iso) {
    const seconds = (Date.parse(iso) - Date.now()) / 1000;
    if (!Number.isFinite(seconds)) return "";
    const steps = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
    const [unit, size] = steps.find(([, n]) => Math.abs(seconds) >= n) || ["second", 1];
    return this._rtf().format(Math.round(seconds / size), unit);
  }

  /** The number formatter of the panel's language, compact (1,8 k) or full (1 840), made once per language: creating
   * one costs about 100 times formatting with it, and the counters are formatted on every state update. */
  _nf(compact) {
    const key = `${this._lang()}|${compact ? "c" : "f"}`;
    this._formatters ||= new Map();
    let f = this._formatters.get(key);
    if (!f) {
      const options = compact ? { notation: "compact", maximumFractionDigits: 1 } : undefined;
      try {
        f = new Intl.NumberFormat(this._lang(), options);
      } catch (_err) {
        f = new Intl.NumberFormat("en", options);
      }
      this._formatters.set(key, f);
    }
    return f;
  }

  /** The relative time formatter of the panel's language ("3 hours ago"), made once per language. */
  _rtf() {
    const key = `${this._lang()}|rt`;
    this._formatters ||= new Map();
    let f = this._formatters.get(key);
    if (!f) {
      try {
        f = new Intl.RelativeTimeFormat(this._lang(), { numeric: "auto" });
      } catch (_err) {
        f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
      }
      this._formatters.set(key, f);
    }
    return f;
  }

  // `hideAuthor`: the My pull requests tab, where every pull request is the viewer's own, so "by me" is noise.

  _itemHtml(item, kind, hideAuthor = false, hideRepo = false) {
    const esc = githubPanelEsc;
    const meta = [
      hideRepo ? `#${esc(item.number)}` : `${esc(item.repo)} #${esc(item.number)}`,
      item.author && !hideAuthor ? esc(this._t("by", { author: item.author })) : "",
      item.updated ? esc(this._t("updated", { when: this._ago(item.updated) })) : "",
    ].filter(Boolean);
    const pills = [];
    if (kind === "pulls") {
      const review = item.draft
        ? ["muted", "draft"]
        : { APPROVED: ["good", "approved"], CHANGES_REQUESTED: ["bad", "changes_requested"], REVIEW_REQUIRED: ["warn", "review_required"] }[item.review];
      if (review) pills.push(`<span class="rev ${review[0]}">${esc(this._t(review[1]))}</span>`);
      // The rolled-up state of the pull request's checks (My pull requests tab; absent elsewhere)
      const checks = {
        SUCCESS: ["good", "checks_passing"],
        FAILURE: ["bad", "checks_failing"],
        ERROR: ["bad", "checks_failing"],
        PENDING: ["warn", "checks_pending"],
        EXPECTED: ["warn", "checks_pending"],
      }[item.checks];
      if (checks) pills.push(`<span class="rev ${checks[0]}">${esc(this._t(checks[1]))}</span>`);
    }
    for (const label of item.labels || []) {
      const color = /^[0-9a-f]{6}$/i.test(label.color) ? `#${label.color}` : "var(--secondary-text-color)";
      pills.push(`<span class="lbl" style="--c:${color}">${esc(label.name)}</span>`);
    }
    if (item.comments) pills.push(`<span class="com" title="${esc(this._t("comments", { n: item.comments }))}">${githubPanelIcon("comment")}${esc(item.comments)}</span>`);
    const url = /^https:\/\/github\.com\//.test(item.url) ? item.url : `https://github.com/${item.repo}`;
    const tone = item.draft ? "" : kind === "pulls" ? "acc" : "good";
    return `<a class="row item${item.draft ? " draft" : ""}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
        <span class="ic ${tone}">${githubPanelIcon(kind === "pulls" ? "pr" : "issue")}</span>
        <div class="who"><span class="n t">${esc(item.title)}</span><span class="s">${meta.join(" · ")}</span></div>
        ${pills.length ? `<span class="cnt">${pills.join("")}</span>` : ""}
      </a>`;
  }

  /** When the items were last fetched, for the header's line: "updated 4 minutes ago". */
  _fetchedLine(data) {
    return data?.fetched_at ? this._t("updated", { when: this._ago(new Date(data.fetched_at * 1000).toISOString()) }) : "";
  }


  _renderItems(kind) {
    const host = this.shadowRoot.getElementById?.(kind);
    if (!host) return;
    githubPanelKeepView(host, () => this._drawItems(kind, host));
  }

  _drawItems(kind, host) {
    const esc = githubPanelEsc;
    const followed = this._overview?.followed || [];
    const icon = kind === "pulls" ? "pr" : "issue";
    const tone = kind === "pulls" ? "" : "var(--tone-good)";
    const top = (pill, sub, body) => `<div class="card top">${this._banner(icon, this._t(kind), pill, sub, tone)}<div class="cbody">${body}</div></div>`;
    // Never fetched yet (pending): the background poller has not delivered the first items.
    if (!this._items || this._items.pending) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    if (this._overview && !followed.length) {
      host.innerHTML = top(null, "", `<div class="note">${esc(this._t("no_followed"))}</div>`);
      return;
    }
    const all = this._items[kind] || [];
    const items = this._itemRepo ? all.filter((i) => i.repo === this._itemRepo) : all;
    const totalsAll = this._items.totals || {};
    const totals = Object.entries(totalsAll).filter(([repo]) => !this._itemRepo || repo === this._itemRepo);
    const total = totals.reduce((n, [, t]) => n + (t[kind] || 0), 0);
    const grand = Object.values(totalsAll).reduce((n, t) => n + (t[kind] || 0), 0);
    // Only the repositories with open items get a chip, the busiest first and five at most (there can be dozens of
    // followed repositories); the others are behind "+ N more", with a search that also finds the ones at 0.
    const count = (r) => totalsAll[r]?.[kind] || 0;
    const busy = [...new Set([...followed, ...Object.keys(totalsAll)])]
      .filter((r) => count(r) > 0 || r === this._itemRepo)
      .sort((a, b) => count(b) - count(a) || a.localeCompare(b));
    const quiet = [...new Set([...followed, ...Object.keys(totalsAll)])].filter((r) => !busy.includes(r)).sort((a, b) => a.localeCompare(b));
    const shown = busy.slice(0, 5);
    const rest = busy.slice(5);
    const chip = (repo, label, n, hidden) =>
      `<button class="chip" data-repo="${esc(repo)}" aria-pressed="${repo === (this._itemRepo || "")}"${hidden ? " hidden data-quiet" : ""}>${esc(label)}${n ? ` <em>${esc(this._compact(n))}</em>` : ""}</button>`;
    const more = rest.length || quiet.length
      ? `<details class="more"><summary class="chip">${esc(this._t("more_repos", { n: rest.length }))}${githubPanelIcon("chevron")}</summary><div class="pop">
          <label class="search">${githubPanelIcon("search")}<input type="search" placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}"></label>
          ${rest.map((r) => chip(r, r, count(r))).join("")}${quiet.map((r) => chip(r, r, 0, true)).join("")}</div></details>`
      : "";
    const chips = grand || this._itemRepo
      ? [chip("", this._t("all_repos"), grand)].concat(shown.map((r) => chip(r, r, count(r)))).join("") + (rest.length ? more : "")
      : "";
    const notes = [];
    if (this._items.error) notes.push(`<div class="note bad" role="status">${esc(this._t("items_error", { error: this._items.error }))}</div>`);
    host.innerHTML = `
      ${top({ tone: this._items.error ? "bad" : grand ? (kind === "pulls" ? "" : "good") : "muted", text: this._t("open_n", { n: this._compact(grand) }) }, this._fetchedLine(this._items),
        `<div class="chips">${chips}<span class="grow"></span>${items.length ? `<button class="act quiet" data-action="copy-links">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>` : ""}<button class="act quiet" data-action="refresh"${this._itemsBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes.join("")}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("open_n", { n: this._compact(total) }))}</h2></div>
        <div class="rows">${items.length ? items.map((i) => this._itemHtml(i, kind)).join("") : `<div class="note">${esc(this._t(kind === "pulls" ? "no_pulls" : "no_issues"))}</div>`}</div>
      </div>`;
    // The search of "+ N more": the repositories with open items, and those at 0 once their name is typed
    host.querySelector(".more input")?.addEventListener("input", (ev) => {
      const q = ev.target.value.trim().toLowerCase();
      for (const b of host.querySelectorAll(".more .pop .chip")) {
        const match = !q || b.dataset.repo.toLowerCase().includes(q);
        b.hidden = b.hasAttribute("data-quiet") ? !q || !match : !match;
      }
    });
    this._renderHead();
    for (const button of host.querySelectorAll("button.chip"))
      button.addEventListener("click", () => {
        this._itemRepo = button.dataset.repo;
        this._renderItems("issues");
        this._renderItems("pulls");
    this._renderHandle();
      });
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => this._refreshItems());
    host.querySelector("[data-action=copy-links]")?.addEventListener("click", (ev) => this._copyLinks(items, ev.currentTarget));
  }

  /**
   * The links of the items listed (the repository filter applied), one per line, to the clipboard; the button says
   * "Links copied" for two seconds. Without the Clipboard API (Home Assistant over plain http), through a hidden
   * text area.
   */
  async _copyLinks(items, button) {
    const text = items.map((i) => (/^https:\/\/github\.com\//.test(i.url) ? i.url : `https://github.com/${i.repo}`)).join("\n");
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (_err) {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      this.shadowRoot.appendChild(area);
      area.select();
      try {
        ok = document.execCommand("copy");
      } catch (_e) {
        ok = false;
      }
      area.remove();
    }
    if (!ok || !button?.isConnected) return;
    const label = githubPanelEsc(this._t("links_copied"));
    button.innerHTML = `${githubPanelIcon("check")}${label}`;
    clearTimeout(this._copyTimer);
    this._copyTimer = setTimeout(() => {
      if (button.isConnected) button.innerHTML = `${githubPanelIcon("copy")}${githubPanelEsc(this._t("copy_links"))}`;
    }, 2000);
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelItems);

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

function issueBoardOrder(values, configured = []) {
  const rank = new Map((Array.isArray(configured) ? configured : []).map((name, i) => [name, i]));
  return [...new Set(values)].sort((a, b) => a === b ? 0 : !a ? 1 : !b ? -1 :
    (rank.get(a) ?? Infinity) === (rank.get(b) ?? Infinity) ? a.localeCompare(b) : (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity));
}
function issueBoardFilter(rows, filters = {}, prefix = "status") {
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

// Branches tab: the old branches of your repositories, and deleting them with gh.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelBranches {
  // ── Branches tab ──

  // The branches of my own repositories, apart from the default ones; loaded the first time the tab opens (cached by
  // the integration a few minutes), Refresh asks GitHub again.
  async _loadBranches(refresh = false) {
    if (!this._hass) return;
    this._branchesBusy = true;
    this._renderBranches();
    try {
      this._branches = await this._hass.callWS({ type: "github_card/branches", refresh });
    } catch (err) {
      this._branches = { branches: [], error: this._errorText(err) };
    }
    this._branchesBusy = false;
    // A branch no longer listed is no longer ticked
    const keys = new Set((this._branches.branches || []).map((b) => this._branchKey(b)));
    for (const key of [...this._branchSel]) if (!keys.has(key)) this._branchSel.delete(key);
    this._renderBranches();
  }

  _branchKey(b) {
    return `${b.repo}\n${b.branch}`;
  }

  /** The minimum age of Settings, in days (0: every branch). */
  _branchAge() {
    const n = Number(this._settings?.branch_age_days ?? 1);
    return Number.isFinite(n) && n >= 0 ? n : 1;
  }

  /** The branches older than the age of Settings and matching the search, oldest first. */
  _branchRows() {
    const days = this._branchAge();
    const cutoff = Date.now() - days * 86400000;
    const q = this._branchQuery.trim().toLowerCase();
    return (this._branches?.branches || []).filter((b) => {
      const t = Date.parse(b.date || "");
      if (days > 0 && !(t < cutoff)) return false;
      return !q || `${b.repo}/${b.branch}`.toLowerCase().includes(q);
    });
  }

  _branchHtml(b) {
    const esc = githubPanelEsc;
    const key = this._branchKey(b);
    const on = this._branchSel.has(key);
    const [owner, repo] = String(b.repo).split("/");
    const t = Date.parse(b.date || "");
    const days = Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86400000)) : null;
    const label = esc(`${b.repo}/${b.branch}`);
    const tree = `https://github.com/${b.repo}/tree/${String(b.branch).split("/").map(encodeURIComponent).join("/")}`;
    const prUrl = /^https:\/\/github\.com\//.test(String(b.pr?.url || "")) ? b.pr.url : `https://github.com/${b.repo}/pull/${encodeURIComponent(b.pr?.number ?? "")}`;
    const pr = b.pr
      ? `<a class="rev warn" href="${esc(prUrl)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("b_open_pr", { number: b.pr.number }))}">${githubPanelIcon("pr")}#${esc(b.pr.number)}</a>`
      : "";
    const box = this._gh?.authenticated
      ? `<input type="checkbox" class="pick-repo" data-branch="${esc(key)}" aria-label="${label}" title="${label}"${on ? " checked" : ""}${this._branchBusy ? " disabled" : ""}>`
      : "";
    return `<div class="row${on && box ? " sel" : ""}">${box}
      <span class="ic">${githubPanelIcon("branch")}</span>
      <div class="who"><span class="n" title="${label}">${esc(b.branch)}</span><span class="s">${esc(repo || b.repo)} · ${esc(owner)}</span></div>
      ${pr}<span class="chip bdate" title="${esc(b.date || "")}">${esc((b.date || "").slice(0, 10))}${days === null ? "" : ` · ${esc(this._t("b_days", { n: days }))}`}</span>
      <a class="link" href="${esc(tree)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a></div>`;
  }

  _renderBranches() {
    const host = this.shadowRoot?.getElementById?.("branches");
    if (!host) return;
    const esc = githubPanelEsc;
    const days = this._branchAge();
    const top = (pill, sub, body) => `<div class="card top">${this._banner("branch", this._t("branches"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!this._branches || (this._branchesBusy && !this._branches.branches)) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const rows = this._branchRows();
    const shown = new Set(rows.map((b) => this._branchKey(b)));
    const selected = [...this._branchSel].filter((k) => shown.has(k));
    const all = rows.some((b) => !b.pr) && rows.every((b) => b.pr || this._branchSel.has(this._branchKey(b)));
    const notes = [];
    if (this._branches.error) notes.push(`<div class="note bad" role="status">${esc(this._t("items_error", { error: this._branches.error }))}</div>`);
    const r = this._branchResult;
    if (r) {
      const ok = r.results.filter((x) => x.ok).length;
      const failed = r.results.filter((x) => !x.ok);
      if (ok) notes.push(`<div class="note good" role="status">${esc(this._t("b_deleted", { n: ok }))}</div>`);
      if (failed.length) {
        const why = (e) =>
          e === "default_branch" ? this._t("b_default_branch") : e === "invalid" || e === "not_listed" ? this._t("b_invalid") : /^gh_(missing|not_authenticated)$/.test(e) ? this._t(`c_err_${e}`) : e;
        notes.push(`<div class="note bad" role="status">${esc(this._t("b_failed", { n: failed.length }))}</div>`);
        notes.push(...failed.map((x) => `<div class="note bad">${esc(`${x.repo}/${x.branch} — ${why(x.error)}`)}</div>`));
      }
    }
    // Deleting goes through the GitHub CLI (the GitHub integration's token may not delete branches): the boxes and the
    // Delete button show on the same condition as the New repository tab, gh signed in
    const gh = Boolean(this._gh?.authenticated);
    const busy = this._branchBusy || this._branchesBusy;
    const actions = this._branchConfirm
      ? `<div class="row confirm"><div class="note">${esc(this._t("b_confirm", { n: selected.length }))}</div>
          <div class="b"><button class="act quiet" data-action="branch-cancel">${esc(this._t("cancel"))}</button>
          <button class="act bad" data-action="branch-delete-confirmed"${busy ? " disabled" : ""}>${esc(this._t("b_delete", { n: selected.length }))}</button></div></div>`
      : `<div class="bar"><label class="ball"><input type="checkbox" class="pick-repo" data-action="branch-all"${all ? " checked" : ""}${rows.length && !busy ? "" : " disabled"}>${esc(this._t("b_select_all"))}</label>
          <span class="grow"></span><button class="act bad" data-action="branch-delete"${selected.length && !busy ? "" : " disabled"}>${esc(this._t("b_delete", { n: selected.length }))}</button></div>`;
    const sub = [this._fetchedLine(this._branches), this._branches.repositories ? this._t("b_repos", { n: this._branches.repositories }) : ""].filter(Boolean).join(" · ");
    host.innerHTML = `
      ${top({ tone: this._branches.error ? "bad" : rows.length ? "warn" : "good", text: this._t("b_summary", { n: rows.length, days }) }, sub,
        `<div class="chips"><label class="search">${githubPanelIcon("search")}<input type="search" data-branch-search placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}" value="${esc(this._branchQuery)}"></label>
          <span class="grow"></span><button class="act quiet" data-action="refresh"${busy ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes.join("")}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("branches"))} · ${rows.length}</h2></div>
        ${rows.length && gh ? actions : ""}
        <div class="rows">${rows.length ? rows.map((b) => this._branchHtml(b)).join("") : `<div class="note">${esc(this._t("b_none", { days }))}</div>`}</div>
      </div>`;
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => {
      this._branchResult = null;
      this._loadBranches(true);
    });
    const search = host.querySelector("input[data-branch-search]");
    search?.addEventListener("input", () => {
      this._branchQuery = search.value;
      githubPanelKeepView(host, () => this._renderBranches());
    });
    for (const box of host.querySelectorAll("input[data-branch]"))
      box.addEventListener("change", () => {
        if (box.checked) this._branchSel.add(box.dataset.branch);
        else this._branchSel.delete(box.dataset.branch);
        this._branchConfirm = false;
        githubPanelKeepView(host, () => this._renderBranches());
      });
    host.querySelector("[data-action=branch-all]")?.addEventListener("change", (ev) => {
      // Deleting the branch of an open pull request closes it: those are left for a tick of their own
      for (const b of rows.filter((x) => !x.pr || !ev.target.checked)) {
        if (ev.target.checked) this._branchSel.add(this._branchKey(b));
        else this._branchSel.delete(this._branchKey(b));
      }
      githubPanelKeepView(host, () => this._renderBranches());
    });
    host.querySelector("[data-action=branch-delete]")?.addEventListener("click", () => {
      this._branchConfirm = true;
      this._renderBranches();
    });
    host.querySelector("[data-action=branch-cancel]")?.addEventListener("click", () => {
      this._branchConfirm = false;
      this._renderBranches();
    });
    host.querySelector("[data-action=branch-delete-confirmed]")?.addEventListener("click", () => this._deleteBranches());
  }

  /** Delete the ticked branches that are shown (the search and the age applied), after the confirmation. */
  async _deleteBranches() {
    const shown = this._branchRows().filter((b) => this._branchSel.has(this._branchKey(b)));
    if (!shown.length || this._branchBusy || !this._gh?.authenticated) return;
    this._branchBusy = true;
    this._branchConfirm = false;
    this._branchResult = null;
    this._renderBranches();
    try {
      this._branchResult = await this._hass.callWS({
        type: "github_card/delete_branches",
        branches: shown.map((b) => ({ repo: b.repo, branch: b.branch })),
      });
      if (!this._branchResult?.ok) this._branchResult = { results: shown.map((b) => ({ repo: b.repo, branch: b.branch, ok: false, error: this._branchResult?.error || "error" })) };
    } catch (err) {
      this._branchResult = { results: shown.map((b) => ({ repo: b.repo, branch: b.branch, ok: false, error: this._errorText(err) })) };
    }
    const gone = new Set(this._branchResult.results.filter((x) => x.ok).map((x) => `${x.repo}\n${x.branch}`));
    if (this._branches?.branches) this._branches = { ...this._branches, branches: this._branches.branches.filter((b) => !gone.has(this._branchKey(b))) };
    for (const key of gone) this._branchSel.delete(key);
    this._branchBusy = false;
    this._renderBranches();
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelBranches);

// New repository tab: the form and its creation with gh (GitHub CLI).
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelCreate {
  // ── New repository tab (GitHub CLI) ──

  /** Whether gh is installed and signed in on the Home Assistant host: the New repository tab shows only then. */
  async _loadGh(refresh = false) {
    try {
      this._gh = (await this._hass.callWS({ type: "github_card/gh_status", refresh })) || null;
      if (!this._gh) throw new Error("no status");
    } catch (_err) {
      // An older integration, or the connection gone: no tab (it comes back with the next load)
      this._gh = { installed: false, authenticated: false, login: null, error: null };
    }
    this._syncTabs();
    this._renderCreate();
    this._renderSettings();
    this._renderBranches();
  }

  /** A value of the form: what was typed, else the default of Settings. `homepage`: the website template of
   * Settings with {name} and {owner} replaced, until the field is edited. */
  _formValue(key) {
    const f = this._form;
    const s = this._settings || {};
    if (key === "visibility") return f.visibility ?? s.repo_visibility ?? "public";
    if (key === "topics") return f.topics ?? s.repo_topics ?? "";
    if (key === "homepage") {
      if (f.homepage !== null && f.homepage !== undefined) return f.homepage;
      const template = s.repo_homepage || "";
      const name = f.name.trim();
      if (!template || !name) return "";
      return template.replaceAll("{name}", name).replaceAll("{owner}", f.owner.trim() || this._gh?.login || "");
    }
    if (key === "repo_rulesets_from") return f.protect?.[key] ?? s[key] ?? "";
    if (GITHUB_PANEL_PROTECTIONS.includes(key)) return Boolean(f.protect?.[key] ?? s[key] ?? GITHUB_PANEL_PROTECTION_DEFAULTS[key]);
    return f[key];
  }

  /** The topics typed: split on commas and spaces, lower case, each once. */
  _topics(text = this._formValue("topics")) {
    const seen = [];
    for (const t of String(text || "").toLowerCase().split(/[\s,;]+/)) if (t && !seen.includes(t)) seen.push(t);
    return seen;
  }

  /** The first invalid value's error code (the integration checks again), or null. */
  _formError() {
    const f = this._form;
    const name = f.name.trim();
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/.test(name)) return "invalid_name";
    if (f.owner.trim() && !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(f.owner.trim())) return "invalid_owner";
    if (f.description.trim().length > 350) return "invalid_description";
    const homepage = this._formValue("homepage").trim();
    if (homepage && (homepage.length > 255 || !/^https?:\/\/[^\s/$.?#]\S*$/i.test(homepage))) return "invalid_homepage";
    const topics = this._topics();
    if (topics.length > GITHUB_PANEL_MAX_TOPICS || topics.some((t) => !/^[a-z0-9][a-z0-9-]{0,49}$/.test(t))) return "invalid_topics";
    const from = String(this._formValue("repo_rulesets_from")).trim();
    if (from && !/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(from)) return "invalid_rulesets_from";
    return null;
  }

  /** The protections' switches, from `value(key)`; shared by the tab (this repository) and Settings (defaults). */
  _protectionRows(value, attr) {
    const esc = githubPanelEsc;
    const toggle = (key) => {
      const hint = GITHUB_PANEL_STRINGS.en[`${key.replace("repo_", "p_")}_hint`] ? this._t(`${key.replace("repo_", "p_")}_hint`) : "";
      return `<label class="row toggle"><div class="who"><span class="n">${esc(this._t(key.replace("repo_", "p_")))}</span>${hint ? `<small>${esc(hint)}</small>` : ""}</div>
        <input type="checkbox" class="sw" role="switch" ${attr}="${key}"${value(key) ? " checked" : ""}></label>`;
    };
    return `<div class="rows">${GITHUB_PANEL_PROTECTIONS.map(toggle).join("")}</div>`;
  }

  _createTopicsHtml() {
    const list = this._topics();
    return list.length ? `<div class="chips">${list.map((t) => `<span class="chip">${githubPanelEsc(t)}</span>`).join("")}</div>` : "";
  }

  _createNoteHtml() {
    const esc = githubPanelEsc;
    const r = this._created;
    if (this._creating) return `<span class="note" role="status">${esc(this._t("c_creating"))}</span>`;
    if (r?.ok) {
      const link = `<a class="link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.full_name)}</a>`;
      let note = `<span class="note good" role="status">${this._t("c_created", { repo: link })}</span>`;
      const failed = (r.steps || []).filter((s) => !s.ok);
      if (failed.length) {
        const label = (step) => (step.startsWith("ruleset:") ? `${this._t("step_rulesets")} · ${step.slice(8)}` : this._t(`step_${step}`));
        note += `<span class="note warn" role="status">${esc(this._t("c_steps_failed"))}</span>`;
        note += failed.map((s) => `<span class="note warn">${esc(this._t("c_step_failed", { step: label(s.step), error: s.error || "" }))}</span>`).join("");
      }
      return note;
    }
    if (r && !r.ok) return `<span class="note bad" role="status">${esc(this._t(`c_err_${r.error}`, { error: r.message || r.error }))}</span>`;
    const invalid = this._formError();
    return this._form.name.trim() && invalid ? `<span class="note warn" role="status">${esc(this._t(`c_err_${invalid}`, { error: "" }))}</span>` : "";
  }

  _renderCreate() {
    const host = this.shadowRoot?.getElementById?.("create");
    if (!host) return;
    const esc = githubPanelEsc;
    const login = this._gh?.login || "";
    const top = (pill, sub) => this._banner("plus", this._t("create"), pill, sub);
    if (!this._gh?.authenticated) {
      host.innerHTML = `<div class="card top">${top(null, this._gh ? this._t("c_err_gh_not_authenticated") : this._t("loading"))}</div>`;
      return;
    }
    const field = (key, label, hint, attrs = "") => `<label class="ctl"><span>${esc(this._t(label))}</span>
        <div class="field"><input type="text" data-form="${key}" value="${esc(this._formValue(key))}" spellcheck="false" autocomplete="off"${attrs}></div>
        ${hint ? `<small>${esc(hint)}</small>` : ""}</label>`;
    const vis = ["public", "private"]
      .map((v) => `<button data-visibility="${v}" aria-pressed="${this._formValue("visibility") === v}">${esc(this._t(`c_${v}`))}</button>`)
      .join("");
    const invalid = this._formError();
    const disabled = this._creating || invalid ? " disabled" : "";
    host.innerHTML = `
      <div class="card list">
        <div class="sethead">${top({ tone: "good", text: this._t("c_gh_ready") }, login ? `gh · ${login}` : "gh")}</div>
        ${field("name", "c_name", "", ' required maxlength="100" placeholder="ha-my-card"')}
        ${field("owner", "c_owner", this._t("c_owner_hint", { login: login || "—" }), ` maxlength="39" placeholder="${esc(login)}"`)}
        ${field("description", "c_description", "", ' maxlength="350"')}
        ${field("homepage", "c_homepage", this._t("c_homepage_hint"), ' inputmode="url" maxlength="255" placeholder="https://"')}
        ${field("topics", "c_topics", this._t("c_topics_hint"), ' placeholder="home-assistant, lovelace"')}
        <div class="ctopics">${this._createTopicsHtml()}</div>
        <div class="row toggle"><div class="who"><span class="n">${esc(this._t("c_visibility"))}</span></div>
          <div class="seg" role="group" aria-label="${esc(this._t("c_visibility"))}">${vis}</div></div>
      </div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("c_protections"))}</h2><small class="note">${esc(this._t("c_defaults_hint"))}</small></div>
        ${this._protectionRows((k) => this._formValue(k), "data-protect")}
        <label class="ctl"><span>${esc(this._t("p_rulesets_from"))}</span>
          <div class="field"><input type="text" data-protect-text="repo_rulesets_from" value="${esc(this._formValue("repo_rulesets_from"))}" spellcheck="false" autocomplete="off" maxlength="140" placeholder="${esc(login || "owner")}/ha-template"></div>
          <small>${esc(this._t("p_rulesets_from_hint"))}</small></label>
      </div>
      <div class="card savebar"><button class="act" data-action="create-repo"${disabled}>${githubPanelIcon("plus")}${esc(this._t("c_submit"))}</button>
        <span class="cnote">${this._createNoteHtml()}</span></div>`;
    // Typing refreshes the computed website, the topics, the button and the message only, so the field keeps its focus
    const refresh = () => {
      const homepage = host.querySelector('input[data-form="homepage"]');
      if (homepage && this._form.homepage == null && homepage !== this.shadowRoot.activeElement) homepage.value = this._formValue("homepage");
      const ct = host.querySelector(".ctopics");
      if (ct) ct.innerHTML = this._createTopicsHtml();
      const button = host.querySelector("[data-action=create-repo]");
      if (button) button.disabled = this._creating || Boolean(this._formError());
      if (!this._creating) this._created = null;
      const cnote = host.querySelector(".cnote");
      if (cnote) cnote.innerHTML = this._createNoteHtml();
    };
    for (const input of host.querySelectorAll("input[data-form]"))
      input.addEventListener("input", () => {
        this._form[input.dataset.form] = input.value;
        refresh();
      });
    const protect = (key, value) => {
      this._form.protect = { ...(this._form.protect || {}), [key]: value };
      refresh();
    };
    for (const input of host.querySelectorAll("input[data-protect]")) input.addEventListener("change", () => protect(input.dataset.protect, input.checked));
    for (const input of host.querySelectorAll("input[data-protect-text]")) input.addEventListener("input", () => protect(input.dataset.protectText, input.value));
    for (const button of host.querySelectorAll("[data-visibility]"))
      button.addEventListener("click", () => {
        this._form.visibility = button.dataset.visibility;
        this._renderCreate();
      });
    host.querySelector("[data-action=create-repo]")?.addEventListener("click", () => this._createRepo());
  }

  async _createRepo() {
    if (this._creating || this._formError()) return;
    const f = this._form;
    const protect = {};
    for (const key of GITHUB_PANEL_PROTECTIONS) protect[key] = this._formValue(key);
    protect.repo_rulesets_from = String(this._formValue("repo_rulesets_from")).trim();
    this._creating = true;
    this._created = null;
    this._renderCreate();
    try {
      this._created = await this._hass.callWS({
        type: "github_card/create_repo",
        name: f.name.trim(),
        owner: f.owner.trim(),
        description: f.description.trim(),
        homepage: this._formValue("homepage").trim(),
        topics: this._topics(),
        visibility: this._formValue("visibility"),
        protect,
      });
    } catch (err) {
      this._created = { ok: false, error: "gh_failed", message: this._errorText(err) };
    }
    this._creating = false;
    // Created: the form starts again from the defaults of Settings (the owner kept)
    if (this._created.ok) this._form = { ...GitHubPanel.emptyForm(), owner: f.owner };
    this._renderCreate();
  }

  static emptyForm() {
    // null: the default of Settings (visibility, website, topics, protections)
    return { name: "", owner: "", description: "", homepage: null, topics: null, visibility: null, protect: null };
  }

  /** Settings: whether the GitHub CLI is found and signed in on the Home Assistant host, and how to set it up. */
  _ghSettingsHtml() {
    const esc = githubPanelEsc;
    const g = this._gh;
    const [tone, text] = !g
      ? ["", this._t("loading")]
      : g.authenticated
        ? ["good", this._t("s_gh_ok", { login: g.login || "gh" })]
        : g.installed
          ? ["warn", this._t("s_gh_signed_out", { error: g.error || "" })]
          : ["warn", this._t("s_gh_missing")];
    const where = [g?.path, g?.config_dir ? `GH_CONFIG_DIR=${g.config_dir}` : ""].filter(Boolean).join(" · ");
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_gh"))}</h2>
          <button class="act quiet" data-action="gh-check"${this._ghChecking ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>
        <div class="note ${tone}" role="status">${esc(text)}</div>
        ${where ? `<small class="note">${esc(where)}</small>` : ""}
        ${g?.authenticated ? "" : `<small class="note">${esc(this._t("s_gh_hint"))}</small>`}
      </div>`;
  }

  /** Settings: the defaults of the New repository tab (shown when gh is signed in). */
  _newRepoSettingsHtml() {
    if (!this._gh?.authenticated) return "";
    const esc = githubPanelEsc;
    const text = (key, label, hint, attrs = "") => `<label class="ctl"><span>${esc(this._t(label))}</span>
        <div class="field"><input type="text" data-key="${key}" value="${esc(this._value(key) ?? "")}" spellcheck="false" autocomplete="off"${attrs}></div>
        <small>${esc(hint)}</small></label>`;
    const vis = ["public", "private"]
      .map((v) => `<button data-repo-visibility="${v}" aria-pressed="${(this._value("repo_visibility") || "public") === v}">${esc(this._t(`c_${v}`))}</button>`)
      .join("");
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("s_group_new_repo"))}</h2></div>
        <small class="note">${esc(this._t("s_new_repo_hint"))}</small>
        <div class="row toggle"><div class="who"><span class="n">${esc(this._t("c_visibility"))}</span></div>
          <div class="seg" role="group" aria-label="${esc(this._t("c_visibility"))}">${vis}</div></div>
        ${text("repo_homepage", "c_homepage", this._t("c_homepage_template_hint"), ' inputmode="url" maxlength="255" placeholder="https://example.org/projects/{name}/"')}
        ${text("repo_topics", "c_topics", this._t("c_topics_default_hint"), ' placeholder="home-assistant, lovelace"')}
        <div class="lhead"><h2 class="lname">${esc(this._t("c_protections"))}</h2></div>
        ${this._protectionRows((k) => this._value(k) ?? GITHUB_PANEL_PROTECTION_DEFAULTS[k], "data-key")}
        ${text("repo_rulesets_from", "p_rulesets_from", this._t("p_rulesets_from_hint"), ` maxlength="140" placeholder="${esc(this._gh?.login || "owner")}/ha-template"`)}
      </div>`;
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelCreate);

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

// Defined once every tab module has added its methods (they are concatenated before this one)
// Home Assistant paints the custom panel's wrapper (ha-panel-custom) with the page color, as an inline style:
// make it transparent, so the page background a theme sets (ha-panel-background) shows behind the panel.
{
  const connected = GitHubPanel.prototype.connectedCallback;
  GitHubPanel.prototype.connectedCallback = function (...args) {
    const wrapper = this.parentElement;
    if (wrapper?.localName === "ha-panel-custom") wrapper.style.backgroundColor = "transparent";
    return connected?.apply(this, args);
  };
}
if (!customElements.get("github-panel")) customElements.define("github-panel", GitHubPanel);
