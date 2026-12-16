import "../shared/issue-view.js";
import "../shared/issue-table.js";
// Entry point: the modules in their original order. scripts/build-frontend.mjs (scripts/bundle.mjs) concatenates them
// in this order into the single classic script the integration serves.
import "./core.js";
import "./i18n/github-panel-translations.js";
import "./helpers.js";
import "./fold-css.js";
import "./fold.js";
import "./panel-style.js";
import "./panel.js";
import "./panel-shared.js";
import "./panel-repos.js";
import "./panel-owned.js";
import "./panel-items.js";
import "./panel-mine.js";
import "./panel-myissues.js";
import "./panel-issues-board.js";
import "./panel-branches.js";
import "./panel-create.js";
import "./panel-settings.js";
import "./panel-define.js";
