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
