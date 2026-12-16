# GitHub Card – Issues and labels

OAuth remains unchanged; optional repository PAT is used for authorized private repositories. GitHub Projects and its Classic PAT are removed. On setup legacy credential keys are removed from config entry data/options; backups may still contain the old token. Revoke the obsolete token on GitHub if not used elsewhere. Do not expose tokens to browser or logs.

Issues Board: choose label prefix (default `status`, saved in HA options) to group open issues across accessible owned repositories; Board/Table/List, repository, priority and label filters. Columns are derived from returned issue labels, not a fixed enumeration. Missing or conflicting labels have separate groups. Dashboard card `status_prefix: status`, `group_by_status: true`. `priority:*` controls priority sorting. Read-only integration. API limits apply (50 items per repository, 50 labels per item); empty labels not observed in returned issues are not shown. No Projects API or second token.

PL: zakładka Issues Board, prefiks etykiet, grupowanie bez Projects. Wycofanie do dev.7 `6611dde5c9729b40b55ae28817b05d3e3089a623` wymaga ponownego ustawienia starego tokena, jeśli potrzebny. Nie przywracać unieważnionego sekretu. Testy: #11 w HomeSweetHome.
