// The panel's stylesheet (the cards' charter: header cards, lists, rows, tiles, pills), set once in its shadow root.
export const GITHUB_PANEL_STYLE = `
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
