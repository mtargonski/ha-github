# PAT development – first installable iteration

## Scope

OAuth still drives the original public repositories, sensors, follow/unfollow, background pollers and notifications. The optional PAT is a separate read-only credential. My repositories combines the existing OAuth result with private owned repositories available to the PAT. Expanding a private row fetches its issues and pull requests directly via GitHub GraphQL. Private data is not written to entities, notifications, downloads storage or shared caches. Both commands require an HA administrator. Unknown statistics are left blank; issue and PR counts are filled on expansion.

The token is stored in the GitHub Card config entry data (as with other HA credentials, protect backups). It is never prefilled or returned by the panel's settings command. A token change discards in-flight responses that no longer match. The browser may retain the currently displayed administrator data until a refresh; reload the panel after removing or rotating a token.

## Test installation and rollback

1. Make a Home Assistant backup and note the working fork revision: `ccc8ce025a0d5e454d532e647755a8e2d71e7563` (2.27.3).
2. Install only a built revision whose targeted PAT CI checks passed. Do not install an unbuilt feature branch through Marketplace. Marketplace without releases installs the default branch; promote the tested build to the fork's main before using its normal update.
3. Restart HA manually, then verify the existing public repositories and cards.
4. Create a fine-grained PAT in GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens. Select the repository owner and only the intended private repositories. Metadata: read (mandatory), Issues: read, Pull requests: read. No write permission. Use a short expiry (e.g. 30 days). Enter the token in HA only, never in chat or GitHub.
5. Settings → Devices & services → GitHub Card → Reconfigure. Enter the token. Open GitHub → My repositories → Refresh. Expand HomeSweetHome. Verify expected issues, public repositories and no duplicates.
6. Verify that a non-admin account cannot open the panel or request private data. Try invalid credentials; the previous valid credential must remain. Remove the PAT by reconfiguring with an empty field and refresh the browser. Confirm private rows vanish and public ones remain.
7. For rollback, remove/revoke PAT, restore HA backup and restart if required; do not rely on downgrading HA storage via Marketplace. Preserve the existing official GitHub integration.

## Deferred

Private notifications, private HA sensors, private Follow/unfollow, the consolidated My issues tab, Projects, write access and dashboard cards are out of scope for this first build. Public notifications and original OAuth workflow are unchanged. GitHub API integration must be verified with a real fine-grained PAT before upstream PR.

## PL – instrukcja skrócona

1. Wykonaj kopię zapasową HA. Działająca wersja wyjściowa: 2.27.3, commit `ccc8ce025a0d5e454d532e647755a8e2d71e7563`.
2. Zainstaluj tylko wersję z poprawnie zbudowanym frontendem i zaliczonymi testami PAT. Marketplace bez wydań pobiera domyślną gałąź forka, więc najpierw trzeba przenieść przetestowany build do main. Restart wykonaj samodzielnie.
3. W GitHub utwórz fine-grained PAT tylko do HomeSweetHome: Metadata, Issues, Pull requests – Read-only. Ustaw datę wygaśnięcia. Nie wklejaj tokena do czatu.
4. W HA: Ustawienia → Urządzenia i usługi → GitHub Card → Rekonfiguruj. Wklej token i zapisz. Wejdź w panel GitHub → Moje repozytoria → Odśwież. Rozwiń HomeSweetHome i porównaj zgłoszenia z GitHubem. Liczniki Issues/PR uzupełniają się po rozwinięciu.
5. Sprawdź publiczne repozytoria oraz konto bez uprawnień administratora. Niepoprawny token nie powinien zastąpić poprawnego. Puste pole w rekonfiguracji usuwa PAT; odśwież przeglądarkę.
6. Rollback: usuń PAT, unieważnij go w GitHub, przywróć kopię zapasową HA, w razie potrzeby zrestartuj HA. Nie usuwaj oficjalnej integracji GitHub.

## Iteration 2 (2.27.4-dev.2)

Private counters are fetched eagerly in batches of 10 repositories (up to 100). The My issues tab merges public and private open issues without duplicates and adds a repository selector. Other authors' private pull requests appear in To handle; own private pull requests remain a later enhancement. The administrator panel refreshes private data on the existing OAuth poll signal while open; there is no private background entity, notification or shared cache. Each private repository lists at most 50 recent issues and 50 PRs per request. Counts in My repositories are exact when the batch succeeds; aggregate tab badges may be a lower bound for truncated or overlapping results. Failed PAT requests do not remove public OAuth data. The sidebar global badge remains OAuth-only.

PL: Liczniki prywatnych repozytoriów są pobierane od razu. Widok Moje zgłoszenia łączy zgłoszenia publiczne i prywatne, bez duplikatów, z filtrem repozytorium. Otwarte PR innych autorów trafiają do Do obsłużenia. Odświeżanie działa przy otwartym panelu administratora, w rytmie dotychczasowego pollera. Limit listy: 50 najnowszych zgłoszeń i 50 PR na repozytorium; liczniki repozytorium mogą pokazać pełne sumy. Token i jego uprawnienia pozostają bez zmian. Rollback do działającej wersji dev.1: commit 3742b0591da3871ee61a62e5d018367d96003e93 (backup HA przed aktualizacją).

## Iteration 3 (2.27.4-dev.3): Lovelace Issues card

Add a card through the visual picker (GitHub Issues Card) or use YAML:

```yaml
type: custom:github-issues-card
title: Rozwój Smart Home
repository: mtargonski/HomeSweetHome
max_issues: 20
refresh_minutes: 5
show_labels: true
```

Leave repository empty to show all own open issues. Sort is newest update first; the UI caps the list at max_issues (1–100), the existing private API returns at most 50 per repository. The selected repository endpoint queries PAT first and falls back to OAuth for readable repositories. The card sends no token and only administrators may fetch issue data. It clears results on credential/config changes, disconnection, visibility loss or failed requests. The configured title and repository are dashboard configuration, not confidential storage; use an administrator-only dashboard if those names themselves are sensitive. Private issue content is never written to HA entities or browser storage. GitHub links open in a new tab; GitHub authentication remains separate.

PL: Dodaj kartę GitHub Issues Card lub użyj YAML powyżej. Token pozostaje bez zmian. Najpierw wykonaj backup, zainstaluj sprawdzony build, zrestartuj HA i odśwież przeglądarkę. Sprawdź listę, etykiety, linki, ręczne odświeżanie i odmowę dostępu na koncie nieadministratora. Rollback: usuń kartę z dashboardu i przywróć działający dev.2 (commit 1727314f740715e6458e14668ce45343002b9371) z backupu. Nie usuwaj oficjalnej integracji GitHub.

## Iteration 4 (2.27.4-dev.4): personal Projects v2 access preview

GitHub currently does not support fine-grained PAT access to user-owned Projects. Keep the existing repository PAT. Create a separate classic PAT at https://github.com/settings/tokens/new with only `read:project` (not `project`, not `repo`), a short expiry. In GitHub Card → Reconfigure, leave the existing repository PAT blank (now preserves the saved value), enter the new Projects token and the project number from `https://github.com/users/OWNER/projects/NUMBER`. The two credentials must belong to the same account. Explicit remove switches replace the old blank-to-remove behavior. The project token can access other readable personal projects; the integration queries only the selected board. It never uses the classic credential for repository API calls or mutations.

The existing Issues card automatically displays actual Status/Priority fields when an item can be matched by repository and issue number. Optional `group_by_status: true` groups visible rows alphabetically by returned status, unmatched rows last. GitHub may redact private issue identity even when a board is accessible. The card reports inaccessible/redacted items or zero matches, without hiding the original issue list or guessing correlations. Real token test is required; passing mock tests does not establish access to private project item content. Do not grant the broad classic repo scope to fix this automatically.

PL: utwórz drugi Classic PAT wyłącznie z read:project. W rekonfiguracji pozostaw pole dotychczasowego PAT puste (zachowuje wartość), wprowadź drugi token oraz numer projektu z URL. Statusy i priorytety pojawią się w istniejącej karcie, jeśli GitHub zwróci identyfikatory prywatnych Issues. Jeśli API je ukryje, karta pokaże diagnostykę, a zgłoszenia nadal będą działały. Rollback: usuń konfigurację Projects osobnym przełącznikiem, unieważnij drugi token i w razie potrzeby przywróć dev.3 (2078803ac5cff21a614d8b85488dd234067f7711) z backupu HA.

References: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens ; https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects

## Iteration 4.1 (2.27.4-dev.4.1)

The initial live test with read:project alone returned zero matches and redacted private issues. The validator now requires read:project or project, and accepts additional scopes. For the next test use a separate short-lived classic PAT with read:project and repo. Warning: repo grants broad read/write access to private repositories accessible to the account, even though the integration sends only read queries. Keep the existing fine-grained PAT unchanged. The older restriction documented in iteration 4 no longer applies. If the test fails, revoke the temporary token and retain the working Issues card. No project mutation has been added.

## Iteration 5 (2.27.4-dev.5)

Live test of 4.1: all nine HomeSweetHome open issues matched with classic read:project + repo. The two PATs stay independent. No write operation is introduced.

The card now reads the configured order of the Status/Priority single-select fields, supports collapsible status groups, status/priority/area filters and title/number search (commit search with Enter or blur). Filters apply before the display cap; only fetched open issues are searchable. Optional project fields are read under these exact names: Iteration (iteration), Target date (date), Package (single-select or text). Missing fields are omitted. These are not new fields created by the integration. Successful diagnostics are hidden by default; failures and redacted content remain visible. Closed issues, draft items, editing project state and configurable custom field names are out of scope.

Example options for an existing card:

```yaml
group_by_status: true
show_filters: true
compact: true
sort_by_priority: true
collapse_groups: false
show_diagnostics: false
````

PL: Kolejność statusów i priorytetów pochodzi z konfiguracji projektu. Filtry działają na pobranych zgłoszeniach, grupy można zwijać. Pola Iteration, Target date i Package pojawią się, jeżeli istnieją pod tymi nazwami i mają wartość. Tokeny bez zmian. Rollback do dev.4.1: 49a4c05ad5aef7651846246c8718166a2c498051.


## Iteration 6 (2.27.4-dev.6): responsive Issues card (unpublished preview)

`view_mode: auto` chooses compact below 420 px, list from 420 px, and table from 820 px of card width. Explicit `list`, `compact`, `table` override auto; legacy `compact: true/false` maps to compact/list when no mode is set. `vertical` is accepted as an alias of list. `show_view_switch: true` enables an in-memory override; filters and modes are not stored in localStorage. Arbitrary label, area, status, priority and search filters apply before max_issues. No changes to backend or tokens.

PL: ustaw `view_mode: auto` w konfiguracji karty po instalacji zatwierdzonego dev.6. Istniejące compact: true pozostaje kompaktowe, chyba że podasz view_mode. Przełącznik widoku nie zapisuje danych w przeglądarce. Test na desktopie, telefonie, z pustą listą i kontem bez admina. Rollback do dev.5: 2272e1f0496130a68bf496541c1f5916a982199b; ostatni potwierdzony wizualnie dev.4.1: 49a4c05ad5aef7651846246c8718166a2c498051. Nie instalować tej gałęzi przed zielonym CI i smoke testem dev.5.


## Iteration 6.1: frontend resource version fix

The installed dev.6 manifest was correct, but const.py VERSION still referenced dev.5, so the registered frontend URLs retained the older cache key. Synchronize manifest, package and backend VERSION; CI rejects mismatches. After updating, restart HA manually and hard-refresh the browser. Confirm the Auto/List/Compact/Table switch and arbitrary label filter. Private issue links open GitHub, not an authenticated HA proxy: sign in to a GitHub account with access to the private repository; a 404 for an unauthenticated account is expected. Never expose the PAT to the browser. PL: po aktualizacji zrestartuj HA i odśwież przeglądarkę. Linki do prywatnych Issues wymagają osobnego zalogowania do GitHuba.


## Iteration 7 (2.27.4-dev.7): Projects panel (unpublished preview)

The Projects tab reads one configured personal project. Board, Table and List are read-only and use actual configured status order. The classic PAT reads project metadata and item identifiers; the separate repository PAT resolves authorized issue content in batches. Only open issues are returned, no closed/draft/PR/archived content; hidden/omitted counts are shown. Filters remain in memory. An administrator-only WebSocket endpoint rejects non-admins; stale replies are discarded on token changes or leaving the tab. Closed content is not returned to the frontend. No mutations or token changes.

PL: zakładka Projekty, widok Tablica/Tabela/Lista, filtry repozytorium/status/priorytet/etykieta/szukaj, puste kolumny. Wyłącznie autoryzowane otwarte zgłoszenia. Zamknięte, szkice, PR i archiwalne poza zakresem. Testy na żywo dopiero po dev.6. Rollback do dev.6.1 c7f6ae8172f7bdfffc444ad41f11c3ce067a009a, potwierdzonego wizualnie na desktopie. Użyj zwykłego odświeżenia lub osobnej sesji; Disable cache przy publicznym reverse proxy może wywołać 429.


## Iteration 8A (2.27.4-dev.8.1): multiple personal projects

The Projects tab lists projects of the configured personal account, using the existing classic PAT. Selection is temporary and does not change the default project used by the dashboard card. Project metadata is limited to number, title and closed flag; issue data remains independently authorized using the repository PAT. Project selection and filters are kept only in memory and cleared when leaving the tab or credentials change. Iteration and package filters appear when values exist. Closed project metadata does not enable closed issue or draft content. A catalog failure must not prevent use of the configured board. PL: wybór projektu, filtry iteracji/pakietu, bez zmian tokenów. Rollback do dev.7 6611dde5c9729b40b55ae28817b05d3e3089a623. Kolejne etapy: #11 w HomeSweetHome.
