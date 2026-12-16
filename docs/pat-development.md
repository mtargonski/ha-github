# GitHub Card – Issues and labels

OAuth remains unchanged; optional repository PAT is used for authorized private repositories. GitHub Projects and its Classic PAT are removed. On setup legacy credential keys are removed from config entry data/options; backups may still contain the old token. Revoke the obsolete token on GitHub if not used elsewhere. Do not expose tokens to browser or logs.

Issues Board: choose label prefix (default `status`, saved in HA options) to group open issues across accessible owned repositories; Board/Table/List, repository, priority and label filters. Columns are derived from returned issue labels, not a fixed enumeration. Missing or conflicting labels have separate groups. Dashboard card `status_prefix: status`, `group_by_status: true`. `priority:*` controls priority sorting. Read-only integration. API limits apply (50 items per repository, 50 labels per item); The board also fetches label catalogs of up to 30 repositories represented in the authorized results (first 100 labels per repository), so unused labels can form empty lanes. Catalog failures or limits show a warning and fall back to observed labels. Repositories with no returned issues are not enumerated by this catalog. No Projects API or second token.

PL: zakładka Issues Board, prefiks etykiet, grupowanie bez Projects. Wycofanie do dev.7 `6611dde5c9729b40b55ae28817b05d3e3089a623` wymaga ponownego ustawienia starego tokena, jeśli potrzebny. Nie przywracać unieważnionego sekretu. Testy: #11 w HomeSweetHome.


## Dev.8 completion candidate (2.27.4-dev.8.3)

Issues Board defaults to all issue states (open and closed) and supports selecting one owned repository. The public catalog uses OAuth; private catalogs and private issue data use the existing repository PAT. Account mismatch discards private data. Repositories without issues still have label-defined lanes. Bounds: at most 40 repositories in a combined board request, 50 most recently updated issues and 100 labels per repository, 10 pages of repository enumeration. Use single-repository scope to narrow results. The board explicitly marks incomplete data. Dashboard cards remain open-issue views by default. `table_columns: issue,status,priority,area,updated,labels` accepts ordered comma-separated names or a YAML list and optional `field:iteration`, `field:due`, `field:package`, or other label prefixes. Empty optional columns are hidden by default; `hide_empty_columns: false` on the card overrides this. Board table columns and label prefix are saved in HA options; private filters stay in memory.

Private stats include open/closed issues, open/merged PRs, stars/forks/watchers when authorized. Global totals in the admin panel report known repositories and incomplete coverage. Discussion/download totals that are not available with the existing token remain unknown; no extra token/scopes or public sensor exposure. Own private PRs use an independent paginated PAT search (up to 500 search nodes), verify the viewer and author, include accessible collaborator repositories, and are deduplicated against OAuth. Checks may be unavailable for private PRs. Private snapshot and board caches use credential-bound keys, expire after 30 seconds, clear on token changes and unload, and never write private data to disk or browser storage; partial/failed results are not cached. Explicit Refresh bypasses the cache.

PL: zakres zakończenia dev.8 — tablica otwarte/zamknięte, zakres repozytorium, puste kolumny wg etykiet, konfigurowalne kolumny, metadane `field:prefix`, prywatne liczniki i własne PR. Ograniczenia API i brak danych są widoczne. Nie przywracać Projects. Test live: #11 w HomeSweetHome. Rollback do dev.7 `6611dde5c9729b40b55ae28817b05d3e3089a623` (stary token wymaga ponownej konfiguracji, jeśli Projects jest potrzebne; nie przywracać unieważnionego sekretu).


## Dev.9 – Issues workflow notifications

Settings → Issue workflow notifications (PL: Ustawienia → Powiadomienia o zadaniach). Off by default. Enter exact repository names (up to 5), label prefix (default status), comma-separated watched status suffixes (default testing,done; empty = all), scan interval (5–1440 minutes), explicit notify.mobile_app_* actions (up to 5), and optionally aggregate events. New and completed issues have separate switches. No new PAT permissions or Projects access. There is no write-back from HA.

First successful scan is silent. The baseline uses salted HMAC fingerprints of repository/issue identity and label status plus OPEN/CLOSED state, not encryption and not a store of titles, URLs or token values. Scope/credential changes reset the baseline. Configuration itself contains administrator-selected repository names and recipients. Store is removed on integration removal. A successful snapshot is persisted before delivery: a crash or provider failure can lose a notification, but no replay of the same observed transition. Updates between scans can be missed. Monitoring reads at most 500 issues per selected repo and 100 labels per issue; incomplete responses, identity mismatches or API errors preserve the baseline, suppress notifications and trigger bounded backoff. An inaccessible selected repo pauses the whole scan rather than implying deletion. OAuth public access and PAT private access are independent, with identity matching when both are configured. Backoff state is in memory. All private content stays out of notification messages and HA events; even aggregate counts reveal activity, so events are opt-in. Push notifications open /github-config; administrators can inspect Issues Board for the actual tasks. No automatic recipient selection.

Event example (enable aggregate events explicitly):

```yaml
alias: GitHub – ready for testing
triggers:
  - trigger: event
    event_type: github_card_issue_workflow
    event_data:
      kind: testing
actions:
  - action: notify.mobile_app_phone
    data:
      title: GitHub Card
      message: "{{ trigger.event.data.count }} tasks ready for testing"
```

Event kinds: new, testing, completed, status_changed. Count is aggregate across selected repos. With built-in mobile recipients enabled, do not duplicate them in automation unless intentional.

PL: wybierz repozytoria, np. mtargonski/HomeSweetHome; status; testing,done; 5 minut; istniejącą akcję notify.mobile_app_*. Włącz monitorowanie i zapisz. Pierwszy odczyt nie wysyła powiadomień. Po zmianie etykiety poczekaj na następny odczyt; nie zmieniaj statusu rzeczywistych zadań wyłącznie w celu testu, użyj kontrolowanego testowego zgłoszenia. Zdarzenie zawiera wyłącznie kind i count. Wyłączenie monitorowania zatrzymuje odczyty. Po ponownym włączeniu ten sam zakres może wykryć zmiany od ostatniego zapisanego stanu. Rollback do dev.8.3 3e8aa3d6c8f4e8df004b742d32b6ceb37db8a70b; przed rollbackiem wyłącz monitorowanie. Nie restartować HA ani publikować upstream PR bez zgody.


## Dev.10 stabilization candidate

Private metrics are requested only by the admin My repositories endpoint, using the existing authorized repository snapshot and fine-grained PAT. Discussions total and release downloads are independent; denied or incomplete fields remain unknown. Downloads follow the existing Marketplace convention: one selected asset per release (hacs.json filename, otherwise the first asset), not the sum of all language assets. Zero means a successful read showing no downloads. No historical maximum is persisted for private repositories. Limits: 20 private repositories, 40 API calls per scan, 10 release pages of 25 releases, at most 100 assets per release; incomplete release/asset connections do not produce partial totals. Cache expires after five minutes, including denied/partial metrics to avoid repeating failed reads; explicit refresh attempts again. No additional PAT scopes are requested. Global coverage identifies unknown values. Live permissions depend on the user's actual token, which is not read by the agent.

Notification settings now show last scan, last successful scan, estimated next scan, API backoff, monitored count, observed changes, last mobile action acceptance and last explicit test separately. "Scan now" respects existing API backoff and shared scan lock; both manual actions have a 30-second cooldown. "Send test notification" uses only saved explicitly configured mobile recipients and does not change the baseline or emit workflow events. HA service acceptance is not evidence that the phone displayed the message. Diagnostics are aggregate, admin-only, in RAM. The estimated next scan is not an exact scheduler deadline.

PL: prywatne liczniki w Moje repozytoria, nieznane wartości nie są zerem. Ustawienia → Powiadomienia o zadaniach → Sprawdź teraz / Wyślij powiadomienie testowe. Najpierw zapisz ustawienia. Wysyłka testowa nie zmienia stanu zgłoszeń. Nie restartować HA ani nie publikować upstream PR bez osobnej zgody. Rollback do dev.9 fbc681d392c276ce58799502c2de9d9eec42c268. #14 i #13: końcowy test na żywo, realny non-admin/mobile, audyt natywnej integracji GitHub i finalny PR pozostają otwarte do potwierdzenia.


## Dev.11 – Issues Board presentation preferences

In Issues Board, choose a view and issue state, then expand View preferences (PL: Ustawienia widoku). Specify a comma-separated lane order, e.g. testing,in-progress,ready,backlog,analysis,blocked,done, or leave it empty to use the workflow default for status (alphabetical for other prefixes). Unknown/new groups follow the configured groups. Conflicting and unassigned groups follow ordinary groups. The custom order is shared across prefixes, not a separate saved order for each prefix. Sort by updated date, creation date, priority or title. Priority recognizes critical/high/normal/medium/low; unrecognized priorities sort last. Use the area filter for area:* labels. Hide empty lanes or labels if desired. Changes are local until Save as default; the six presentation settings are shared HA administrator defaults, not user-specific. No repository scope, filters, search terms or issue payloads are added to persistent preferences. Existing prefix and table column settings still work as before. On mobile, lanes scroll horizontally and snap near a lane; Table/List remain available.

Dashboard card option: status_order: [testing, in-progress, ready, backlog, analysis, blocked, done]. A comma-separated string also works, including in the visual editor. Omitted values remain visible. No GitHub writes. No change to PAT permissions. Dev.11 includes dev.10 changes; rollback to 48d677729bbc97bc3e5f28f477ad2410646269cb (dev.10), or fbc681d392c276ce58799502c2de9d9eec42c268 (last live dev.9 until accepted). Test actual HA desktop/mobile, saved defaults after reload, existing card config and notifications before closing #16/#13/#14. Upstream PR and HA restart only with separate user approval.


## Dev.12 – Issues Board UX

Advanced filters and layout preferences are collapsed initially. The search, repository scope, issue state, view selector and quick status filters remain accessible. Quick filters select a status locally, not a saved named view. Status names use readable formatting without changing label keys. Label colors are accepted only as six hexadecimal digits and used as accents, not text colors; if repositories disagree about a lane's color, it uses the theme default. Priority badges use label colors when available. Choose compact, comfortable or wide board density. Drag lane headers or use their left/right buttons to reorder display lanes; the unassigned/conflict groups stay at the end. Moving lanes never edits GitHub Issues. Save as default persists the presentation options in HA; unsaved filter changes and repository selection remain local.

Auto refresh defaults to off. Choose 5/10/15 minutes and save if desired. Refresh is scheduled only in the active, connected administrator Issues Board, skips hidden documents or active editing/dragging, and uses the existing bounded cached board endpoint without forced refresh. Local filters and horizontal position are retained on successful background reload. Errors clear old rows rather than displaying potentially unauthorized data. Timestamp is local time of the last successful response, not an API fetch guarantee. Dashboard card table and group header use sanitized label color accents.

PL: Tablica → Ustawienia widoku → Gęstość kart / Automatyczne odświeżanie / Zapisz jako domyślne. Przeciągaj nagłówki albo użyj strzałek. Kolory i nazwy wyłącznie wizualne, bez zmiany etykiet GitHuba. Własne nazwane zestawy widoków z filtrami nie są jeszcze wdrożone. Test w HA: #17, z desktop/mobile, kolejnością, filtrami, aktualizacją po 5 min i prywatnością. Nie restartować HA ani publikować upstream PR bez zgody. Rollback do dev.11 47a7e42134e6ce547f5d987f28c6d4c3261764bf.


## Dev.13 – saved Issues Board views

Use Issues Board → Saved views → Manage views (PL: Zapisane widoki → Zarządzaj widokami). Configure a board (repository, state, prefix, label filters, mode, columns, sorting, lane order, density, labels, empty lanes, refresh), enter a name and choose Save new. Select it from the dropdown on another device signed in to the same HA administrator account. Update selected captures the current settings; Rename changes only the name; Delete requires a second click. Default/custom returns to the global board defaults. Changes to a selected view remain local until explicitly saved; switching discards unsaved edits. The existing Save as default button still changes global presentation settings, not the selected view. Prefix and column changes while a saved view is selected are local until Update selected. No automatic application of the last selected named view on reload.

Maximum 12 views per HA administrator, case-insensitive unique names up to 60 characters; 50 user records per installation. The admin-only WebSocket endpoint github_card/board_views uses connection.user.id, not an owner supplied by the browser. Per-user revision checks reject stale writes. Stores only explicit settings and names in a private HA Store, not config-entry options, browser localStorage, credentials, issue titles/bodies/numbers/URLs or free-text search. Repository and label names can themselves be sensitive and are deliberately persisted by explicit save; HA filesystem administrators and backups can access the storage file. It is not encrypted. GitHub authorization is still verified on every actual data request. Integration removal deletes saved views; reload/restart preserves them. No additional token or write scopes.

PL: ustaw np. area:homelab, OPEN i listę, zapisz jako HomeLab. Dla Do testów wybierz status testing, widok tabeli i zapisz nowy profil. Przełączanie przywraca ustawienia i pobiera dane przez dotychczasowe API. Po odświeżeniu wybierz zapisany profil z listy. Nie zapisujemy frazy wyszukiwania. Testy: #18 razem z #17; create/switch/update/rename/delete, reload, inne konto administratora/non-admin, konflikt dwóch kart, mobile, odświeżanie i regresja. Nie restartować HA ani publikować upstream PR bez zgody. Rollback do dev.12 fd13ce7831c1e3ec9eb70f3b1b0a83d2a470fd52 lub ostatniej potwierdzonej live dev.11 47a7e42134e6ce547f5d987f28c6d4c3261764bf.
