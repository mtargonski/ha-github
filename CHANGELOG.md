# Changelog

## 2.27.4-dev.13 - 2026-12-16

- Named Issues Board views: save, switch, update, rename and delete up to 12 views per HA administrator. Includes explicitly selected repository scope, label filters, grouping, table columns and layout preferences; excludes free-text search and issue payloads.
- Private HA Store, authenticated per-user access, optimistic revision checks, explicit deletion confirmation and separate profile overrides. No new PAT, no write-back to GitHub. All dev.12 UX changes included.

## 2.27.4-dev.12 - 2026-12-16

- Compact Issues Board header with collapsible advanced filters, quick status filters and friendly group names.
- GitHub label colors as accents, explicit priority indicators, three board densities, and lane reordering using drag/drop or keyboard-accessible arrow buttons. Moving a column changes its display order only.
- Optional visible-board auto refresh every 5, 10 or 15 minutes; retained local filters and horizontal scrolling on background reload, no new API write permissions.
- Dashboard issue groups and table labels use validated color accents and friendly names. Saved layout defaults remain administrator-wide.

## 2.27.4-dev.11 - 2026-12-16

- Customize Issues Board lane order, issue sorting, area filter, empty lane visibility and labels. Explicitly save shared administrator defaults for Board/Table/List and issue state. Dynamic labels still generate lanes.
- Dashboard Issues card supports custom group order through YAML and the visual editor. Improved mobile lane scrolling and keyboard focus.
- No extra PAT, GitHub writes or persistence of repository filters, search text or issue payloads.

## 2.27.4-dev.10 - 2026-12-16

- Administrator-only private discussions and release download metrics, using the existing PAT, bounded requests and a separate credential-bound in-memory cache. Unknown values remain unknown.
- Notification diagnostics (scan timestamps, aggregate counts, delivery results), explicit manual scan and mobile test buttons with cooldown and backoff. No new credentials or automatic sends.
- Harden OAuth account rotation checks and exclude private repositories from the legacy public owned-repository background poller.

## 2.27.4-dev.9 - 2026-12-16

- Opt-in Issues workflow notifications, with a repository allowlist, configurable status label prefix and watched statuses, selected mobile notification actions, and aggregate Home Assistant events. Bounded complete snapshots, persistent opaque fingerprints for deduplication, silent initial scan, backoff on errors, and no new token or write access.

## 2.27.4-dev.8.3 - 2026-12-16

### Complete dev.8 candidate
- Issues Board reads open and closed issues from authorized owned repositories, including repositories with no issues; server-side repository scope and state, bounded catalog and item reads, dynamic empty lanes and explicit partial coverage.
- Both tables share validated ordered columns, hide empty optional fields, and support custom metadata via `field:<label-prefix>`; board preferences saved in HA options, card options in dashboard YAML/editor.
- Private repository counters include open/closed issues, open/merged PRs and watchers when available; administrator-only global counts report per-metric coverage. Unknown metrics remain unknown, not zero.
- My PRs includes authorized private PRs authored by the PAT user, including collaborator repositories; independent identity validation, bounded pagination and deduplication.
- Short-lived isolated private/admin board caches, discarded on credential changes, no persistence, explicit refresh and API error/limit warnings. No Projects API or Classic PAT.

## 2.27.4-dev.8.2 - 2026-12-16

- Remove GitHub Projects support and obsolete Classic PAT from integration configuration on setup. Issues Board and dashboard grouping use configurable label prefix (default status); priority uses priority labels. No changes to GitHub project data.

## 2.27.4-dev.7 - 2026-12-16

### Fork preview
- Read-only Projects tab with full-width Board, Table and List, status order, empty lanes, repository/label/status/priority/search filters and separate repository authorization. Only authorized open issues are exposed; closed, draft, PR and archived items excluded. 

## 2.27.4-dev.6.1 - 2026-12-16

### Fork preview fix
- Synchronize backend VERSION with manifest and package versions so dashboard resource and panel URLs invalidate the previous frontend cache. Add CI version consistency check. Private GitHub issue links still require browser login to an authorized GitHub account.

## 2.27.4-dev.6 - 2026-12-16

### Fork preview
- Responsive Issues card layouts: automatic by container width, compact, list and table; arbitrary label filtering, optional view switch and HA Sections grid sizing. Legacy compact configuration is preserved. Preview only until CI and dev.5 smoke test pass.

## 2.27.4-dev.5 - 2026-12-16

### Fork preview
- Follow GitHub project status/priority option order, collapsible status groups, search and status/priority/area filters, optional compact rows and priority sorting. Show optional Iteration, Target date and Package fields. Hide successful diagnostic count by default, preserve errors and redaction warnings.

## 2.27.4-dev.4.1 - 2026-12-16

### Fork preview
- Require Projects read scope rather than rejecting additional classic PAT scopes. Accept repo + read:project for the private-item identity test, without enabling write operations.

## 2.27.4-dev.4 - 2026-12-16

### Fork preview
- Personal Projects v2 read-only preview: independent classic PAT with read:project, status/priority matching on existing authorized issues, optional grouping, diagnostics for redacted project items. Blank credential fields preserve existing tokens; explicit removal switches are provided.

## 2.27.4-dev.3 - 2026-12-16

### Fork preview
- Add an administrator-only GitHub Issues Lovelace card with repository filtering, a visual editor, labels, links, periodic refresh while visible, and private PAT support.

## 2.27.4-dev.2 - 2026-12-16

### Fork preview
- Load private issue and pull request counters before opening a repository. Merge private issues into My issues, add repository filtering and refresh the admin panel alongside the existing OAuth poll. Keep private data out of shared caches, notifications and HA entities.

## 2.27.4-dev.1 - 2026-12-16

### Fork preview
- Optional fine-grained PAT in native reconfiguration. Read-only private repositories, issues and pull requests in the administrator panel, independent of OAuth.

## 2.27.3 - 2026-12-15

### Fixes
- My repositories keeps the previous snapshot available while counting downloads and displays the exact total without rounding.

## 2.27.2 - 2026-12-15

### Fixes
- Show the message or code returned by Home Assistant instead of `[object Object]`. Keep the last repository list visible when a refresh fails.

## 2.27.1 - 2026-12-15

### Fixes
- My repositories now shows cumulative downloads in both the row and its details. Repositories without release assets no longer show a misleading zero.

## 2.27.0 - 2026-12-13

### Features
- New icon, in the shared style of the ha-* integrations: a rounded tile in the colour of its family, a white pictogram that says what it does and a round badge for the detail (mdi:github + mdi:source-pull).

## 2.26.3 - 2026-12-12

### Fixes
- My repositories → Downloads: a repository whose releases GitHub turned down for a moment (rate limit, server error) is asked again twice after a pause instead of being left out of the total, and fewer repositories are counted at once (2). Those still not counted are logged once per fetch with the reason (`Downloads of N of M repositories not counted this time…`), their last total kept.

## 2.26.2 - 2026-12-12

### Fixes
- My repositories → Downloads never goes down any more: the highest total seen for each repository is kept (across restarts), so a deleted release or a count that fails no longer lowers it. A repository whose count fails is no longer shown with its latest release's downloads (every file, language files included), which made the total jump.

## 2.26.1 - 2026-12-12

### Fixes
- **Buttons follow the ha-* charter**: no filled button. The panel's buttons (Save, Create, Follow, Refresh, Copy links, Cancel, Unfollow) are an outline on a see-through face, 36 px high as before: the main action of a block shows by its accent outline, icon and text, Unfollow by red ones, the others are neutral. The filter chips and the segmented choices (refresh interval, sort, visibility…) are outlined too, the chosen one ringed in the accent instead of filled; the repository rows take the 10 px tile radius; the card's empty-state action is an accent outline, radius 18 px.
- Folded top bar: the tab pills and the round buttons look as in the other ha-* panels — a thin grey outline at rest, the selected tab and the active button outlined in the accent (1.5 px) with the icon in the accent, without a tinted fill.

## 2.26.0 - 2026-12-12

### Features
- New **My issues** tab, next to My repositories: every open issue of all your repositories (followed or not), newest first, with **Copy the links** and **Refresh**; its badge gives their number.
- My repositories → **To handle** now lists the open pull requests of others only (the issues moved to My issues), and the tab's badge counts those pull requests.
- The tabs put yours first — My repositories, My issues, My pull requests — then Repositories, Issues and Pull requests of the followed repositories; the panel opens on My repositories (`/github-config/repos` opens Repositories).

## 2.25.7 - 2026-12-12

### Fixes
- My repositories no longer fails with `http_502`: the query of the list of repositories is back to the one of 2.25.3 (the release count it had gained since made GitHub give up on it); the downloads of every release are still counted after the list, one repository at a time (4 at once).
- A GitHub server error (502, 504…) on a page of repositories is asked again once before it is shown.

## 2.25.6 - 2026-12-12

### Fixes
- My repositories no longer fails with "ClientResponseError": 2.25.5 read every repository's `hacs.json` inside the paged list of repositories, which GitHub could not answer in time. It is now read with each repository's release count, after the list.
- A GitHub server error (502, 504…) is now shown with its status (`http_502`) instead of a bare "ClientResponseError".

## 2.25.5 - 2026-12-12

### Fixes
- My repositories → Downloads now shows the total of every release of every repository, counted like the Marketplace: the downloads of the file a release installs (`filename` of `hacs.json`, else its first asset), not of the language files loaded next — summed over every release, where the Marketplace counts only the latest. 2.25.4 asked for the releases inside the paged list of repositories, a query too heavy for GitHub: most repositories came back without them and the total fell to a few dozen. The releases are now counted with one light query per repository after the list (a few at a time); a repository whose count fails shows its latest release's downloads instead.

## 2.25.4 - 2026-12-10

### Fixes
- My repositories → the Downloads tile and each row's downloads now count every release of a repository, not only its latest one: publishing a new release no longer brings a repository's downloads back to zero (and the total down with it). The latest release's downloads stay in a repository's details; repositories with more than 100 releases are counted in full.

## 2.25.3 - 2026-12-10

### Fixes
- My repositories → To handle no longer hides issues behind your own open pull requests: the issues and the pull requests of others are now fetched by two separate searches, so many open pull requests of yours no longer fill the list and leave a single issue while the badge counts more.
- My repositories → To handle now lists every open issue of your repositories (no longer capped at 10 items with the pull requests); the pull requests of others stay limited to the 10 latest.

## 2.25.2 - 2026-12-09

### Fixes
- The page background a theme sets behind every page (`ha-panel-background`, e.g. the ha-christmas scenery) now really shows behind the panel: Home Assistant paints the custom panel's wrapper with the page color, which hid it; the panel makes that wrapper transparent.

## 2.25.1 - 2026-12-09

### Fixes
- The panel page is transparent, so the background a theme sets behind every page (`ha-panel-background`, Home Assistant 2026.12+, e.g. the ha-christmas scenery) shows behind the panel instead of being hidden by a flat color. Unchanged with themes that set no such background.

## 2.25.0 - 2026-12-09

### Features

- My repositories: its tab carries a badge with the number of open issues and pull requests of all your repositories (followed or not; the pull requests you authored left out), and the sidebar badge counts them too — the followed repositories of other accounts plus all of yours, each counted once. To handle is now refreshed by the background poll of the followed repositories as well, so both badges stay current

### Fixes

- Repositories: To handle lists the followed repositories of other accounts only (yours are in To handle of My repositories), and the empty followed list says so instead of showing the Issues tab's message
- What was fetched with the GitHub token (open items, My repositories, To handle, branches, suggestions, archived ones, the login) is forgotten when the integration unloads or the GitHub integration's token changes — another account's data is never shown
- New repository: an unexpected answer from gh fails the empty commit or the rulesets copy as a step (the repository stays created) instead of an error; the path of gh is quoted in the git credential helper
- The My repositories background fetch no longer asks for To handle after a failed list
- Panel: a GitHub sensor renamed, disabled or moved redraws the counters at once

### Maintenance

- `settings.py` holds the settings helpers shared by the panel and the actions; `account.py` the token and its caches; `panel-shared.js` what several tabs draw alike (banner, counters, details, To handle), the top bar back in `panel.js`

## 2.24.1 - 2026-12-08

### Performance

- Sidebar badge (loaded on every page): subscribes to the two counts only (`github_card/subscribe_totals`) instead of the full lists of open issues and pull requests, which weighed hundreds of kilobytes with many followed repositories
- Panel: the counters are redrawn only when a GitHub sensor it shows changes (not on every state change of the house), the top bar at most every 30 s; number and relative-time formatters made once per language (about 100 times cheaper than one per value)
- My repositories: the search hides and shows the rows in place instead of redrawing the tab at each key
- Cards: number formatters made once per language; a card limited to some `repositories` (or with `show_account: false`) no longer redraws when another repository's sensors change

### Fixes

- Repositories: your own repositories are never suggested, even before the GitHub integration's account device exists (the login is then asked from GitHub)
- My repositories: the link of a latest tag holding `#`, `%`, `?` or spaces is encoded
- The log names which background fetch failed
- Settings: options left by older versions (`include_starred`) are dropped at the next save and no longer returned

## 2.24.0 - 2026-12-08

### Features

- My repositories: a **To handle** card under the head lists the latest open pull requests and issues of all your repositories, followed or not (up to 10, newest first; your own pull requests left out, they are in My pull requests), from one GitHub search (`github_card/owned_todo`, cached 5 minutes, refreshed by Refresh and by the background fetch)
- **Copy the links** on the To handle cards of Repositories and My repositories: the links of the listed items, one per line

## 2.23.0 - 2026-12-08

### Features

- My repositories: **Settings → My repositories → Hide archived repositories** (off by default) leaves the archived ones out of the list, its count and its totals

## 2.22.0 - 2026-12-08

### Features

- My repositories: an unfolded repository lists its open pull requests and issues (review state, labels, comments, age), followed or not — at most 50 of each, with a link to the rest on GitHub. Loaded when it unfolds (`github_card/repo_items`, cached 5 minutes per repository); Refresh asks GitHub again
- My repositories in the background: **Settings → My repositories → Background fetch** (Off by default, 15 min, 1 h, 6 h or any number of minutes) fetches them on that interval; the panel shows that result and updates when a fetch lands (`github_card/subscribe_owned`)
- Notifications for My repositories: a Home Assistant notification for each new issue, pull request or release of any of your repositories, followed or not (three switches, off by default; needs the background fetch — the first fetch after a start only takes note)
- Panel: the Issues and Pull requests tabs are hidden while no repository is followed (an address to them opens Repositories)
- Repositories is now for the repositories of **other accounts**: your starred ones are suggested, and **Add a repository** follows any other one by its name or GitHub address, checked on GitHub first (`github_card/add_repository`). Your own repositories are followed (or no longer) from **My repositories**, and no longer suggested in Repositories
- Settings: **Suggested repositories** — **Suggest starred repositories** (on by default; replaces *Include starred repositories*), name patterns and archived repositories now apply to the suggestions of other accounts
- My repositories: the notification switches are locked while the background fetch is off

### Fixes

- My repositories: the search field keeps its focus when the list is redrawn by a background fetch or a repository's items arriving
- My repositories: an older answer for a repository's items, arriving after a newer one (Refresh while loading), no longer replaces it
- A background fetch turned off right after being turned on no longer runs once

## 2.21.0 - 2026-12-08

### Features

- Panel: new **My repositories** tab — every repository you own, followed or not (private, forks and archived ones flagged), with the same information as the Repositories tab: counters on each row, the same details unfolded, totals in the head; search, sort by name, last push, stars, open issues or pull requests. Read from the GitHub API (`github_card/owned`, cached 5 minutes)

## 2.20.5 - 2026-11-29

### Fixes
- Contrast: the panel's cards stand out from the page with a deeper soft shadow (raised cards with a thin edge in a dark theme) and their rows from the cards, as in the other ha-* panels.

## 2.20.4 - 2026-11-28

### Fixes
- A repair in **Settings → Repairs** while the Marketplace still holds this repository as the **Dashboard** entry it was before it became an integration — from its files in `www/community/`, or from the Marketplace's records when nothing is left there (an install that failed, or one uninstalled and installed again, which keeps its category). Every install and update of that entry fails with *"The installed content has no github_card.zip"*; the repair says to remove the repository under **Add from link → Added from links** and add it again as an **Integration**.

## 2.20.3 - 2026-11-27

### Fixes
- Updates of Home Assistant no longer rewrite the whole card: it is brought up to date in place, so the page no longer jumps under you, the animations no longer start over and the focus, hover and inner scroll stay.

## 2.20.2 - 2026-11-27

### Fixes
- Tiles have the 10 px corner radius shared by the ha-* cards.
- Panel, Branches tab: the pull-request link only opens a github.com address.
- The `create_repository` action has its icon (`icons.json`).

## 2.20.1 - 2026-11-27

### Fixes
- Startup: GitHub Card no longer waits for the GitHub integration to finish setting up — with many followed
  repositories it takes minutes, and the panel, the cards and the actions were missing until then. It only reads the
  GitHub integration's token and entities, which it picks up as they come.

## 2.20.0 - 2026-11-27

### Features
- Action **`github_card.create_repository`** (administrators only): creates a repository with the GitHub CLI as the
  panel's New repository tab does — name, owner, description, website, topics, visibility and protections, each left
  out taking the defaults of Settings → New repositories (the website template with `{name}` and `{owner}` filled in).
  It returns the repository (`full_name`, `url`, `topics`) and the steps applied; a creation that fails raises an
  error, a step that fails is listed in the response.

## 2.19.1 - 2026-11-27

### Fixes
- GitHub CLI on Home Assistant OS: Home Assistant runs in its own container, so a `gh` installed or signed in elsewhere
  (the Terminal & SSH add-on, another machine) was not seen, and the New repository tab and deleting branches never
  showed. `gh` is now also looked for in the configuration folder, `/config/.gh/bin/gh`, with its sign-in in
  `/config/.gh/config` (`GH_CONFIG_DIR`), which both containers share and which survives updates.
- Settings: a **GitHub CLI** group says whether `gh` is found and signed in (its path, or why not), with how to set
  it up and a button to check again.

## 2.19.0 - 2026-11-27

### Features
- Panel: a **Branches** tab — the branches of your own repositories (archived ones left out), apart from their
  default branch, whose last commit is older than the age set in Settings (**Minimum age of the branches**, 1 day by
  default), oldest first, with their open pull request. Tick them (or select all shown) and delete them after a
  confirmation, with the GitHub CLI (`gh`) — the GitHub integration's token may not delete branches, so deleting
  shows only when `gh` is signed in, as the New repository tab; the default branch is never deleted. New commands `github_card/branches` and `github_card/delete_branches` (administrators only).
- Panel: a **New repository** tab, shown only when the GitHub CLI (`gh`) is installed on the Home Assistant host and
  signed in (`gh auth status`). It creates a repository with `gh repo create` — name, owner (your account or an
  organization), description, website (`--homepage`) and visibility — then applies its protections: an empty first
  commit on `main`, squash merges only with the pull request title and description, branches deleted once merged,
  auto-merge, no wiki or projects, the topics, and the rulesets of the default branch and of the `v*` tags (or those
  copied from a template repository). The steps that fail are listed; the repository stays created.
- Settings: a **New repositories** group with the defaults of the tab (visibility, website template with `{name}` and
  `{owner}`, topics, every protection, the template repository of the rulesets); each can be changed in the tab.
- Values are checked first and passed to `gh` / `git` as separate arguments, without a shell. New commands
  `github_card/gh_status` and `github_card/create_repo` (administrators only).

## 2.18.4 - 2026-11-24

### Fixes
- Panel: the Repositories tab no longer scrolls on its own. Every Home Assistant state update rewrote its counters,
  the unfolded repository, the top bar and the folded bar (their markup was compared with `innerHTML`, which never
  reads back the string set); they are now rewritten only when something changed, and the folded bar's pill row is
  brought back to the active tab only when the tab changes.

## 2.18.3 - 2026-11-24

### Maintenance
- The card and the panel are split into ES modules: `src/github-card/` and `src/github-panel/` (entry `index.js` in each), cut at their sections, with the translations in one file per language (`i18n/<lang>.js`). `scripts/build-frontend.mjs` assembles them back, in their original order, into the same `github-card.js` and `github-panel.js` the integration serves; they are no longer committed. The release builds them into `github_card.zip`, which the Marketplace now installs (`zip_release`).

## 2.18.2 - 2026-11-22

### Performance
- Card picker: the previews are back (`preview: true`), and light. Each card's preview is drawn only once it scrolls into view of Home Assistant's card picker, which otherwise builds the preview of every card at once: until then it holds Home Assistant's state (no render, no history request, no animation). On a dashboard or in the card editor the card is drawn as before.

## 2.18.1 - 2026-11-22

### Performance
- Card picker: the cards no longer ask Home Assistant for a live preview (`preview: false` in `window.customCards`). The picker drew every card at once (history requests, animations), which made the list slow to open; it now shows each card's description instead.

## 2.18.0 - 2026-11-21

### Features
- **Copy the links** in the Issues and Pull requests tabs: a button next to **Refresh** puts the links of the items listed (the repository filter applied) on the clipboard, one per line, and says *Links copied* for two seconds. It works without the Clipboard API too (Home Assistant over plain http).

## 2.17.2 - 2026-11-21

### Fixes
- Panel: the icon of the top bar stays shown on a narrow screen (under 600 px), as on the other panels and the dashboards' illustrated headers.

## 2.17.1 - 2026-11-21

### Fixes
- Panel: the folded top bar keeps the exact room of the top bar and the tabs after a jump down the page (the tabs already stuck at the top), its round buttons keep their icons, and Home Assistant's menu button in it no longer stands in for the panel's own.

## 2.17.0 - 2026-11-21

### Features
- Panel: past 24 px of scroll the top bar folds into one sticky bar, as on the dashboards' illustrated headers (ha-dashboard-header) — the icon, title and line, the tabs as round icon pills with their counts, the status pill and the round buttons; back at the top it unfolds. The content does not move. On a narrow panel the pills get a row of their own under the bar, the status turns to a dot and only the first round button is kept.

## 2.16.4 - 2026-11-21

### Fixes
- Repositories tab: typing in the search field gives the focus back to it without scrolling (`preventScroll`), so Safari no longer moves the page to the field on each letter.

## 2.16.3 - 2026-11-21

### Fixes
- Panel: selecting a repository no longer sends the page back to the top (seen in Safari). Ticking a repository to follow and unfolding a followed one now update the list in place instead of redrawing the whole tab, and the redraws that remain (sort, repository filter of the Issues / Pull requests tabs, refreshes) keep the scroll position and the focus on the same control.

## 2.16.2 - 2026-11-20

### Fixes
- New issue / pull request notifications: the title (written by anyone on GitHub) is escaped as Markdown link text, so a title holding `](…)` or HTML can no longer end the link early, add a link of its own or show markup; spaces and parentheses in the link target are percent-encoded.

### Maintenance
- Panel, Repositories: the unfolded repository (its counters and latest activity) and the account are drawn by the panel itself, no longer by a GitHub Card embedded in it, as in the other ha-* panels. Same look, same more-info on a click (or Enter / Space) and links to GitHub; the panel no longer loads the card's bundle. The integration now gives the panel the entity ids of these sensors.
- CI: Validate runs in a Debian 12 container with Chromium, so the browser tests (card status pill placement) now run on every pull request instead of being skipped; a missing browser fails the job.
- CI: the branch cleanup recognises the commits of the `juju35-screenshots` app.
- Tests: the card resource kept up to date (older version, duplicates, a storage error, YAML dashboards, registered once Home Assistant has started).

## 2.16.1 - 2026-11-20

### Fixes
- Panel, Repositories: the **Downloads** tile lost its icon after the first state update — its pastille shared the `info` class with the rows' counters, so the refresh of those counters emptied it (and the rows' `justify-content` pushed the icon off-centre). The pastille now uses its own class.

## 2.16.0 - 2026-11-19

### Features
- **Settings → Panel → Hide the top bar**: three choices as in the other ha-* panels, **No**, **For everyone** or **For non-admins** (the panel is only open to administrators for now: that choice applies if it is opened to others). A switch saved by an older version reads as For everyone.

### Maintenance
- Panel screenshots edge to edge, without the 16 px page margin around the panel, as the other ha-* panels.

## 2.15.1 - 2026-11-19

### Fixes
- Panel, Settings: the tab's header (icon, title, *Up to date* / *Unsaved changes*, name patterns) opens the first settings card instead of standing alone in a card of its own.

## 2.15.0 - 2026-11-19

### Features
- **Panel laid out like the ENT ONE panel**: the desk banner is the panel's top bar, across the page — GitHub, how many repositories are followed, the account and when the items were fetched, with Refresh, the account on GitHub and the GitHub integration as round buttons (the blue toolbar is gone). The tabs sit under it on the page background, sticky, the active one underlined. *Hide the top bar* hides the banner, the tabs staying. Each tab keeps its header card, without the picture.
- **Repositories**: a **To handle** card with the latest open pull requests and issues of the followed repositories.
- **Issues**, **Pull requests**: the repository filter shows only the repositories with open items, the busiest first and five at most; the others are behind **+ N more**, with a search that also finds the repositories at 0. Nothing open: no chips.
- Screenshots: a GIF of the panel's top bar (the plant sways, the head commit pulses), light and dark, shown in the README.

## 2.14.0 - 2026-11-19

### Features
- **Panel in the charter of the ha-* cards.** Each tab opens on a header card with an illustrated banner (a desk with a screen showing a branch graph, the latest commit breathing; night colours with a dark theme), its icon, a status pill and a line under them. Lists come under uppercase titles, their rows filled and rounded with a round tinted icon; counters as small pills; tinted pill buttons.
  - **Repositories**: tiles for the stars, open issues, open pull requests and downloads of the followed repositories; **Followed** (sort as a segmented choice, each repository unfolding its details) and **To follow** (search, select, follow) as two lists; the GitHub account in a card of its own.
  - **Issues**, **Pull requests**, **My pull requests**: the repository filter as chips with their open counts, Refresh beside them; review, checks and labels as pills on each row.
  - **Settings**: grouped lists (repositories offered, notifications, refresh, panel) with switches; the refresh interval as a segmented choice (5 min, 15 min, 30 min, 1 h, other); a save bar that stays in view, with Cancel.

## 2.13.0 - 2026-11-19

### Features
- **Hide the top bar** (Settings tab): the panel's title bar goes, the tabs stay at the top; the menu button stays wherever Home Assistant shows it (narrow screen or sidebar hidden), at the start of the tabs. The choice also comes with the panel's registration, so the bar is never shown then hidden while the panel loads.

## 2.12.2 - 2026-11-18

### Fixes
- **Repositories tab on a phone.** Repository names were cut down to "j…" on a narrow panel: the counters, the GitHub link and the button left them no room. Below 560 px the name now keeps the whole first line (with the GitHub link), and the counters and the Follow / Stop following button go on a second line.

## 2.12.1 - 2026-11-18

### Fixes
- Illustrated header: `auto` now follows the Home Assistant theme alone — a light theme keeps the day picture after sunset, a dark theme still shows the night one.

## 2.12.0 - 2026-11-17

### Features
- **Illustrated header on both cards.** The GitHub Card and the GitHub Mini Card get a 90 px animated banner: a developer's desk with a laptop showing a commit graph and a mug of coffee, on a 10 px desk strip. The picture and the header icon's colour follow the repositories shown: nothing open (green, commits flowing), open issues and pull requests (amber, with their count by the laptop), a pull request just merged (purple, the branch joins main for ten minutes), unknown (grey) or unavailable (red). The GitHub mark sits as a badge on the icon. Night picture after sunset (`sun.sun`) or with the dark theme, forced with `illustration_theme: day | night`; `illustration: false` keeps the classic header. Animations stop with reduced motion. Both options are in the visual editors, in every language.
- README: **animated captures** (GIF, light and dark) of the header: open issues, nothing open, pull request merged and night.
- The **status pill** (open count) is back on the title's row of both cards, the mini card included, in the header icon's colour on frosted glass; it stays beside the title only when the whole title and its whole label fit there (measured, in every language), else it takes a line of its own under the subtitle (the subtitle then on one line), and keeps its dot alone when its label does not fit in the banner above the desk or on a card of 200 px or less. The mini card's zoom button sits in the banner's top-right corner on the same glass as the other cards. The desk drawing narrows so that the pill stays beside the title from 400 px, and is drawn lower and smaller under the mini card's detail button.
- Night picture with the dark theme even while the sun is up.

## 2.11.2 - 2026-11-16

### Fixes
- **Your own pull requests no longer appear twice.** The Pull requests tab now leaves out the pull requests you authored on the followed repositories — they already have their own My pull requests tab. They are dropped from the list, from the per-repository open counts and from the sidebar badge, so what is shown and what is counted match.

## 2.11.1 - 2026-11-16

### Fixes
- **My pull requests tab no longer stays empty.** The GraphQL search query closed one brace too many, so GitHub refused it (HTTP 200 with `errors` and no results) and the tab read that as "no pull requests". The brace is fixed; a query GitHub refuses is now surfaced as an error instead of an empty list, and is not cached.

## 2.11.0 - 2026-11-15

### Features
- **Downloads on the Repositories tab.** Each followed repository now shows its latest-release download count on its row, visible without unfolding it, next to the stars, open issues and pull requests. The foot of the tab adds the total downloads across all followed repositories.

## 2.10.0 - 2026-11-15

### Features
- **My pull requests tab.** A new panel tab lists the open pull requests you authored, in any repository — not only the followed ones. It comes from a single GitHub search with the GitHub integration's token (`is:pr is:open author:@me`), cached for a few minutes like the other items, and shows each pull request's repository, number, title, age, comments, labels, review state and the rolled-up state of its checks. The list loads when the tab opens and the Refresh button asks GitHub again.

## 2.9.1 - 2026-11-15

### Maintenance
- Added a README screenshot of the sidebar entry with its count badge (open issues plus pull requests), in both themes.

## 2.9.0 - 2026-11-15

### Features
- **Open issues and pull requests are fetched on a schedule, not when a tab opens.** A background poller queries GitHub on a configurable interval and the panel reads the result from the cache, so opening the Issues or Pull requests tab no longer triggers a GitHub query. The panel and the sidebar badge subscribe to the integration and receive each new batch as it is fetched, and the Refresh button still queries GitHub on demand.
- **Refresh interval setting.** A new "Refresh interval (minutes)" field in the panel's Settings tab sets how often the open issues and pull requests are fetched (1–1440 minutes, default 15).
- **Count badges on the Issues and Pull requests tabs.** Each tab now shows the number of open items of the followed repositories.

## 2.8.1 - 2026-11-15

### Fixed
- **Sidebar badge no longer pushes the panel label out of line.** Home Assistant's recent sidebar places the collapsed badge over the icon with a `ha-svg-icon + .badge` rule, but a custom panel's sidebar icon is an `<ha-icon>`, so the rule did not match and the badge sat in the leading slot and shifted the "GitHub" label to the right when the sidebar was expanded. The badge is now positioned over the icon by the integration itself, so the label stays aligned with the other panels.

## 2.8.0 - 2026-11-15

### Features
- **A count of open issues and pull requests on the sidebar.** The GitHub item in the sidebar now carries a badge with the number of open issues and pull requests of the followed repositories, like the notifications count. Its colour follows the open issues: amber when at least one issue is open, the accent colour when only pull requests are. It mirrors Home Assistant's own badge — a mark over the icon when the sidebar is collapsed, a number at the end of the row when it is expanded. It is read for every administrator every 5 minutes (from the 5-minute cache, no extra GitHub call), even with the panel closed, and goes away when there is nothing open.

## 2.7.2 - 2026-11-14

### Fixes
- README: `embed` (used by the panel) is marked YAML only; the visual editors do not offer it but keep it in the configuration (a test checks it).

## 2.7.1 - 2026-11-13

### Fixes
- Folding back on a tap elsewhere now works on iOS (Safari and the companion app): a tap on something that is not clickable sent no click to the page, so the unfolded repository and the detailed view of the mini card stayed open. The press and the release are caught instead; a slider dragged out of the card and a scroll do not fold anything.
- Leaving the card (another dashboard view, a conditional card hidden) brings it back in its default state: repository folded, mini card compact.
- Clicks lost under an update: Home Assistant updates the card several times a second, and an update that rewrote the card between the press and the release replaced the element pressed, so that the click landed on the card itself and did nothing. The card is no longer rewritten while a press is in progress; the pending update is drawn right after the click.
- Focus ring after a mouse click: the focus was put back on the clicked element after each update, which drew the focus ring. It is now kept across updates only for the keyboard.

## 2.7.0 - 2026-11-13

### Features
- Panel, **Repositories**: a checkbox on each repository not followed yet, and **Follow selected (n)** in the head follows the ticked ones together (one reload of the GitHub integration). The selection stays while searching, so repositories found by different searches can be followed at once.

## 2.6.0 - 2026-11-13

### Features
- Panel, **Settings**: **Ignore archived repositories** leaves the archived repositories out of the ones offered in the Repositories tab (and out of **Follow all**). Whether a repository is archived is read from the GitHub API with the GitHub integration's token, kept 10 minutes; followed repositories are always listed.

## 2.5.0 - 2026-11-12

### Features
- `show_title` and `show_subtitle` options (also in the visual editor) hide the header's title and its subtitle, separately, for a card placed under a section heading of its own (asked in juju35/ha-vehicle-card#72).

## 2.4.4 - 2026-11-10

### Performance
- Panel opens faster: the repositories offered by the GitHub integration (read from the GitHub API by its *Add repository* flow at each opening) are kept 10 minutes, dropped as soon as the followed repositories change, and panels opened together share one read.
- Panel: the repositories, settings and issues load alongside the GitHub Card instead of waiting for it (only the account and the unfolded repository need the card).
- Issues and pull requests: the GitHub queries (20 repositories each) run side by side instead of one after another.

## 2.4.3 - 2026-11-09

### Improvements
- Panel: a failed load shows a **Retry** button next to its error (it is tried again on its own meanwhile), without *No repository matches* under it.

## 2.4.2 - 2026-11-09

### Fixes
- Panel sometimes empty when opened: a load that failed (Home Assistant still starting after a restart or an update, the connection coming back after the app resumed) left the repositories and settings empty until the page was reloaded. It is now tried again after 2 s, 5 s, 15 s, then every 30 s while the panel is shown, and again as soon as the connection is back.

## 2.4.1 - 2026-11-09

### Maintenance
- No code change: released again to check the installation from the Marketplace.

## 2.4.0 - 2026-11-09

### Features
- **Notify new releases** (panel Settings, off by default): a Home Assistant notification for each new release of a followed repository, with its tag, name and link, from the GitHub integration's *Latest release* sensor (another tag than before is a new release; a sensor back from unavailable says nothing new).

## 2.3.1 - 2026-11-09

### Performance
- New issue / pull request notifications: the state listener filters on the watched GitHub sensors in the event bus (`event_filter`), so the state changes of every other entity no longer schedule a call.

### Maintenance
- `__pycache__` files are no longer committed (they were shipped with the integration), and `.gitignore` ignores them.

## 2.3.0 - 2026-11-09

### Changes
- **Panel: the Activity tab is gone**, its content being in the Repositories tab since 2.1.0 (each repository's counters, and the GitHub Card's details once unfolded). What it still added moves to the Repositories tab: the **totals** of the followed repositories in the head (stars, open issues and pull requests, kept live), and the **GitHub account** (followers, following, public repositories and gists) under the list, when its sensors are enabled. The panel has four tabs: Repositories, Issues, Pull requests, Settings; the former `/github-config/activity` address opens Repositories.
- Card: with `embed`, the account section is shown too unless `show_account: false`, and the repositories only when `repositories` lists some.

### Maintenance
- Tests: the head totals, the former Activity address, the card's `embed` account. The Activity tab screenshots are removed.

## 2.2.0 - 2026-11-09

### Features
- **Panel, Repositories tab**: a sort menu next to the search field: **Followed first** (default), **Name**, **Stars**, **Open issues** or **Open pull requests**. The counter orders put the followed repositories first, highest first from their live sensors, then the others by name; the search applies to every order. The choice is remembered in the browser.

### Maintenance
- Tests: every order of the Repositories tab, an unavailable counter, the search with an order.

## 2.1.0 - 2026-11-09

### Features
- **Panel, Repositories tab**: each followed repository shows its stars, open issues, open pull requests and latest release on its row, kept live from the GitHub integration's sensors (without rebuilding the list, so the search field keeps its focus). A click on its name unfolds, under the row, the same details as the GitHub Card: counters (stars, forks, watchers, issues, pull requests, merged pull requests, discussions, downloads) and latest release, tag, commit, pull request, issue and discussion with their links; one repository unfolded at a time, chevron to the right when folded, down when unfolded.
- Card: `embed` option, used by the panel's rows: only the counters and the latest activity of the repositories, without the card's frame, header, foldable sections or account.

### Fixes
- **Issues and Pull requests tabs**: a repository followed under two names (its former name redirects to it after a rename, such as `juju35/ha-github-card` and `juju35/ha-github`) no longer lists its issues and pull requests twice.

### Maintenance
- `github_card/repositories` gives the entity ids of each followed repository's row sensors.
- Tests: the row counters, the unfolding, the card's `embed` mode, the row sensors of the command. Screenshot of the Repositories tab with a repository unfolded.

## 2.0.0 - 2026-11-09

### Breaking changes
- **The repository is now an integration** (renamed `ha-github`, Marketplace type **Integration**), which ships the cards: remove the former **GitHub Card** dashboard plugin from the Marketplace, add the repository again as an integration, restart, and add the **GitHub Card** integration. The cards are then loaded on every dashboard by the integration, and the former card resource is replaced by `/github_card/github-card.js`. Card configurations are unchanged. Requires Home Assistant 2026.11 (GitHub integration with repository entries).

### Features
- **GitHub sidebar panel** (administrators only), five tabs as in the other ha-* panels (text tabs, the tab in the address, Settings last):
  - **Repositories**: the repositories of your account (and your starred ones, if chosen), followed or not by the GitHub integration; **Follow**, **Stop following** (confirmed first) or **Follow all**, through the GitHub integration's own repository entries, with a single reload of the GitHub integration for the whole change; search field;
  - **Issues** and **Pull requests**: the open ones of the followed repositories, most recently updated first (repository, number, author, age, comments, labels, review state and draft), filter by repository, **Refresh**; read from the GitHub GraphQL API with the GitHub integration's access token, cached for 5 minutes;
  - **Activity**: the GitHub Card with every followed repository, busiest first;
  - **Settings**: repositories offered (name patterns, starred repositories) and notifications.
- **Notifications** (off by default): a Home Assistant notification for each new issue or pull request of a followed repository, with its link.
- Integration icon in the style of the other ha-* integrations.
- Panel and notifications translated in the 22 languages of the cards.

### Maintenance
- CI of an integration: hassfest, pytest, ruff, vulture, HACS validation as an integration, release archive `github_card.zip`; card and panel tests with Node.
- Screenshots of the five panel tabs, light and dark.

## 1.0.1 - 2026-11-09

### Fixes
- **No repository followed**: when the GitHub integration follows no repository (only the account), or none of those of the `repositories` option, both cards say so instead of "Repositories: 0" and an "Unknown" status, and offer a button that opens the GitHub integration page, where repositories are added; the account is still shown below. Translated in every language.

### Maintenance
- Screenshots: the full card without any repository, light and dark.
- Tests: the empty state of both cards, repositories not followed, the integration button.

## 1.0.0 - 2026-11-09

### Features
- **GitHub Card** (`custom:github-card`): every repository of the GitHub integration as a foldable section (one unfolded at a time, folded again on a click elsewhere; a single repository is always unfolded) with its stars, open issues and pull requests in the header, then its stars, forks, watchers, open issues, open pull requests, merged pull requests, discussions and latest release downloads, and its latest release, tag, commit, pull request, issue and discussion, each with a link to GitHub. The account (followers, following, public repositories and gists) follows when its sensors are enabled.
- **GitHub Mini Card** (`custom:github-mini-card`): total stars, forks, open issues and open pull requests, one line per repository (up to `max_repos`, then "+N"), the overall status and the followers. The zoom button at the top right shows the full card in its place; a click on a repository shows the full card with that repository unfolded; a click outside the card brings the compact view back.
- Automatic discovery through the entity and device registries (platform `github`, translation key), whatever the language; English entity ids as a fallback.
- Status pill: open issues and pull requests of the repositories shown, or "Nothing open".
- Options: `repositories` (and their order), `sort` (`name`, `stars`, `open`), `show_latest`, `show_account`, `zoom`, `max_repos`, `language`; a visual editor for both cards that keeps the YAML minimal.
- English, French, German, Spanish, Serbian (Cyrillic and Latin), Italian, Dutch, European Portuguese, Polish, Romanian, Danish, Swedish, Bulgarian, Russian, Ukrainian, Hungarian, Slovak, Czech, Slovenian, Latvian and Greek.
