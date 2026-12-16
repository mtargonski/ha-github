// The sidebar panel: translations, the rows of the Repositories tab and the commands it sends.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const timers = [];
// What the panel wrote to the clipboard
const clipboard = [];
const load = () => {
  const src = readFileSync(new URL("../custom_components/github_card/frontend/github-panel.js", import.meta.url), "utf8");
  const defined = new Map();
  const context = {
    HTMLElement: class {
      attachShadow() {
        this.shadowRoot = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
        return this.shadowRoot;
      }
    },
    customElements: { get: (n) => defined.get(n), define: (n, c) => defined.set(n, c) },
    console: { error() {} },
    // Timers recorded, not run: the retry test calls them itself
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    clearTimeout() {},
    document: { visibilityState:"visible" },
    history: { replaceState() {}, pushState() {} },
    window: { dispatchEvent() {} },
    CustomEvent: class {},
    navigator: { clipboard: { writeText: async (text) => clipboard.push(text) } },
  };
  vm.createContext(context);
  return vm.runInContext(`${src}\n;({ GITHUB_PANEL_KEYS, GITHUB_PANEL_TRANSLATIONS, GITHUB_PANEL_STRINGS, GitHubPanel, githubPanelKeepView, githubPanelFocusKey, githubPanelSetHtml })`, context);
};

const lib = load();
const LANGS = ["en", "fr", "de", "es", "sr", "sr-Latn", "it", "nl", "pt", "pl", "ro", "da", "sv", "bg", "ru", "uk", "hu", "sk", "cs", "sl", "lv", "el"];
const placeholders = (s) => (String(s).match(/\{\w+\}/g) || []).sort();

test("every language has one string per key, with the English placeholders", () => {
  assert.deepEqual([...Object.keys(lib.GITHUB_PANEL_TRANSLATIONS)].sort(), [...LANGS].sort());
  for (const l of LANGS) {
    assert.equal(lib.GITHUB_PANEL_TRANSLATIONS[l].length, lib.GITHUB_PANEL_KEYS.length, l);
    for (const k of lib.GITHUB_PANEL_KEYS) {
      assert.ok(String(lib.GITHUB_PANEL_STRINGS[l][k]).trim(), `${l}.${k}`);
      assert.deepEqual(placeholders(lib.GITHUB_PANEL_STRINGS[l][k]), placeholders(lib.GITHUB_PANEL_STRINGS.en[k]), `${l}.${k}`);
    }
  }
});

const panel = (calls = []) => {
  const p = new lib.GitHubPanel();
  p._hass = {
    language: "fr",
    callWS: async (msg) => {
      calls.push(msg);
      if (msg.type === "github_card/follow") return { ok: true, added: msg.add, removed: msg.remove, skipped: [] };
      return { configured: true, state: "loaded", followed: ["juju35/ha-parcel"], offered: ["juju35/ha-iptv", "juju35/ha-uv-card"], offered_error: false };
    },
  };
  p._overview = { configured: true, state: "loaded", followed: ["juju35/ha-parcel"], offered: ["juju35/ha-iptv", "juju35/ha-uv-card"] };
  p._overviewOk = true;
  return p;
};

test("rows: followed first, then offered, filtered by the search", () => {
  const p = panel();
  assert.deepEqual(
    JSON.parse(JSON.stringify(p._rows().map((r) => [r.name, r.followed]))),
    [["juju35/ha-parcel", true], ["juju35/ha-iptv", false], ["juju35/ha-uv-card", false]],
  );
  p._query = "UV";
  assert.deepEqual([...p._rows().map((r) => r.name)], ["juju35/ha-uv-card"]);
});

test("follow all sends the offered repositories shown in one command", async () => {
  const calls = [];
  const p = panel(calls);
  p._query = "ha-";
  await p._repoAction("follow-all");
  const follow = calls.find((c) => c.type === "github_card/follow");
  assert.deepEqual([...follow.add], ["juju35/ha-iptv", "juju35/ha-uv-card"]);
  assert.deepEqual([...follow.remove], []);
  assert.equal(p._message.tone, "good");
  assert.equal(p._message.text, "Suivis : 2 · Plus suivis : 0");
});

test("follow selected: a checkbox per repository not followed, the ticked ones sent together", async () => {
  const calls = [];
  const p = panel(calls);
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "repos" ? host : null);
  p._renderRepos();
  assert.equal((host.innerHTML.match(/class="pick-repo"/g) || []).length, 2);
  assert.match(host.innerHTML, /aria-label="Sélectionner juju35\/ha-iptv"/);
  assert.doesNotMatch(host.innerHTML, /follow-selected/);
  p._selected.add("juju35/ha-uv-card");
  // A selected repository no longer offered (followed elsewhere) leaves the selection
  p._selected.add("juju35/gone");
  p._renderRepos();
  assert.match(host.innerHTML, /Suivre la sélection \(1\)/);
  assert.match(host.innerHTML, /data-repo="juju35\/ha-uv-card"[^>]*checked/);
  // Hidden by the search, still followed with the others
  p._query = "iptv";
  await p._repoAction("follow-selected");
  const follow = calls.find((c) => c.type === "github_card/follow");
  assert.deepEqual([...follow.add], ["juju35/ha-uv-card"]);
  assert.equal(p._selected.size, 0);
});

test("stop following asks first, then sends the removal", async () => {
  const calls = [];
  const p = panel(calls);
  await p._repoAction("unfollow", "juju35/ha-parcel");
  assert.equal(p._confirm, "juju35/ha-parcel");
  assert.equal(calls.length, 0);
  await p._repoAction("unfollow-confirmed", "juju35/ha-parcel");
  assert.equal(p._confirm, null);
  assert.deepEqual([...calls[0].remove], ["juju35/ha-parcel"]);
});

test("the language falls back to the base, then English", () => {
  const p = new lib.GitHubPanel();
  p._hass = { language: "sr-Latn" };
  assert.equal(p._lang(), "sr-Latn");
  p._hass = { language: "de-CH" };
  assert.equal(p._t("follow"), "Verfolgen");
  p._hass = { language: "ja" };
  assert.equal(p._t("summary", { followed: 1, offered: 2 }), "Followed: 1 · Not followed: 2");
});

test("followed rows: live counters from the GitHub sensors, one row unfolded at a time", async () => {
  const p = panel();
  p._overview.sensors = { "juju35/ha-parcel": { stargazers_count: "sensor.s", issues_count: "sensor.i", latest_release: "sensor.r", pulls_count: "sensor.gone" } };
  p._hass.states = {
    "sensor.s": { state: "1840" },
    "sensor.i": { state: "3" },
    "sensor.r": { state: "v1.4.0" },
  };
  const html = p._infoHtml("juju35/ha-parcel");
  assert.match(html, /Étoiles : 1840|Étoiles: 1840/);
  assert.match(html, /1,8\s?k/);
  assert.match(html, />3</);
  assert.match(html, /v1\.4\.0/);
  // A missing sensor shows nothing rather than a dash
  assert.doesNotMatch(html, /Pull requests/);
  assert.equal(p._infoHtml("juju35/ha-iptv"), "");
  await p._repoAction("expand", "juju35/ha-parcel");
  assert.equal(p._expanded, "juju35/ha-parcel");
  await p._repoAction("expand", "juju35/ha-parcel");
  assert.equal(p._expanded, null);
});

test("the panel draws the unfolded repository and the account itself: tiles, latest activity, safe links", () => {
  const p = panel();
  p._overview.login = "juju35";
  p._overview.sensors = {
    "juju35/ha-parcel": { stargazers_count: "sensor.s", forks_count: "sensor.f", latest_release: "sensor.r", latest_commit: "sensor.c", latest_issue: "sensor.x" },
  };
  p._overview.account = { followers: "sensor.fo", public_gists: "sensor.g" };
  p._hass.states = {
    "sensor.s": { state: "1840" },
    "sensor.f": { state: "unavailable" },
    "sensor.r": { state: "Version <b>1.4</b>", attributes: { tag: "v1.4.0", url: "https://github.com/juju35/ha-parcel/releases/v1.4.0" } },
    "sensor.c": { state: "fix: a\nsecond line", attributes: { sha: "c0ffee42d1b7", url: "javascript:alert(1)" } },
  };
  const html = p._detailHtml("juju35/ha-parcel");
  assert.match(html, /class="dt-tile c-star" data-entity="sensor\.s"[^>]*title="Étoiles: 1\s?840"/);
  assert.match(html, />1,8\s?k</);
  // An unavailable counter shows a dash; the release's markup is escaped, its tag and link shown
  assert.match(html, /data-entity="sensor\.f"[\s\S]*?<div class="v">—</);
  assert.match(html, /Version &lt;b&gt;1\.4&lt;\/b&gt;<small>v1\.4\.0<\/small>/);
  assert.match(html, /href="https:\/\/github\.com\/juju35\/ha-parcel\/releases\/v1\.4\.0"/);
  // The commit's first line and short sha; a javascript: link is not drawn
  assert.match(html, /fix: a<small>c0ffee4<\/small>/);
  assert.doesNotMatch(html, /javascript:/);
  // A sensor without a state: a dash and no link
  assert.match(html, /data-entity="sensor\.x"[\s\S]*?<span class="v">—<\/span><\/div>/);
  assert.equal(p._detailHtml("juju35/ha-iptv"), "");
  // The account: hidden while none of its sensors has a state, then its counters under "Account · login"
  assert.equal(p._accountHtml(), "");
  p._hass.states["sensor.fo"] = { state: "1240" };
  const account = p._accountHtml();
  assert.match(account, /Compte · juju35/);
  assert.match(account, /data-entity="sensor\.fo"/);
  assert.match(account, /href="https:\/\/github\.com\/juju35"/);
  // No GitHub Card anywhere in the panel
  assert.doesNotMatch(html + account, /github-card/);
});

test("sorts of the Repositories tab: followed first by default, name, and the followed ones by a live counter", () => {
  const p = panel();
  p._overview = {
    configured: true,
    state: "loaded",
    followed: ["juju35/ha-parcel", "juju35/ha-weather-card"],
    offered: ["juju35/aaos-parcel", "juju35/ha-iptv"],
    sensors: {
      "juju35/ha-parcel": { stargazers_count: "sensor.p_s", issues_count: "sensor.p_i", pulls_count: "sensor.p_p" },
      "juju35/ha-weather-card": { stargazers_count: "sensor.w_s", issues_count: "sensor.w_i", pulls_count: "sensor.w_p" },
    },
  };
  p._hass.states = {
    "sensor.p_s": { state: "184" }, "sensor.p_i": { state: "3" }, "sensor.p_p": { state: "0" },
    "sensor.w_s": { state: "57" }, "sensor.w_i": { state: "9" }, "sensor.w_p": { state: "unavailable" },
  };
  const order = () => [...p._rows().map((r) => r.name)];
  assert.deepEqual(order(), ["juju35/ha-parcel", "juju35/ha-weather-card", "juju35/aaos-parcel", "juju35/ha-iptv"]);
  p._sort = "name";
  assert.deepEqual(order(), ["juju35/aaos-parcel", "juju35/ha-iptv", "juju35/ha-parcel", "juju35/ha-weather-card"]);
  p._sort = "stars";
  assert.deepEqual(order(), ["juju35/ha-parcel", "juju35/ha-weather-card", "juju35/aaos-parcel", "juju35/ha-iptv"]);
  p._sort = "issues";
  assert.deepEqual(order(), ["juju35/ha-weather-card", "juju35/ha-parcel", "juju35/aaos-parcel", "juju35/ha-iptv"]);
  // An unavailable counter goes after the known ones, still before the repositories not followed
  p._sort = "pulls";
  assert.deepEqual(order(), ["juju35/ha-parcel", "juju35/ha-weather-card", "juju35/aaos-parcel", "juju35/ha-iptv"]);
  // The search applies to every order
  p._query = "parcel";
  assert.deepEqual(order(), ["juju35/ha-parcel", "juju35/aaos-parcel"]);
});

test("Repositories head: totals of the followed repositories (stars, open issues and pull requests); no Activity tab", () => {
  const p = panel();
  p._overview.sensors = { "juju35/ha-parcel": { stargazers_count: "sensor.s", issues_count: "sensor.i", pulls_count: "sensor.p" } };
  p._hass.states = { "sensor.s": { state: "1840" }, "sensor.i": { state: "3" }, "sensor.p": { state: "1" } };
  const html = p._totalsHtml();
  assert.match(html, /1,8\s?k/);
  assert.match(html, /Ouvertes : 4/);
  p._overview.sensors = {};
  assert.equal(p._totalsHtml(), "");
  // The former Activity address opens the first tab (My repositories)
  p.route = { path: "/activity" };
  assert.equal(p._tab, "owned");
});

test("a failed load is tried again after 2 s, 5 s, 15 s then every 30 s, its error goes once it loads, and on reconnection", async () => {
  timers.length = 0;
  const panel = Object.create(lib.GitHubPanel.prototype);
  panel._renderRepos = () => {};
  panel._renderSettings = () => {};
  panel._needsItems = () => false;
  panel.isConnected = true;
  let fail = true;
  panel._hass = {
    language: "en",
    callWS: async (msg) => {
      if (fail) throw new Error("Unknown command.");
      return msg.type === "github_card/settings" ? { settings: { filter: "x" } } : { configured: true, followed: [], offered: [] };
    },
  };
  await panel._reload();
  assert.equal(panel._failed, true);
  assert.match(panel._message.text, /Unknown command/);
  // Both loads failed: one retry pending (the second replaces the first), 2 s
  assert.equal(timers.at(-1).ms, 2000);
  fail = false;
  await timers.at(-1).fn();
  await new Promise((r) => setTimeout(r));
  assert.equal(panel._failed, false);
  assert.equal(panel._message, null);
  assert.equal(panel._settings.filter, "x");
  const listeners = new Map();
  panel._hass.connection = { addEventListener: (t, f) => listeners.set(t, f), removeEventListener: (t, f) => listeners.get(t) === f && listeners.delete(t) };
  panel._watchConnection(true);
  let reloads = 0;
  panel._reload = async () => { reloads++; };
  listeners.get("ready")();
  assert.equal(reloads, 1);
  panel._watchConnection(false);
  assert.equal(listeners.size, 0);
});

test("Retry loads again at once", async () => {
  const panel = Object.create(lib.GitHubPanel.prototype);
  let reloads = 0;
  panel._reload = async () => { reloads++; };
  await panel._repoAction("retry");
  assert.equal(reloads, 1);
  assert.equal(lib.GITHUB_PANEL_STRINGS.fr.retry, "Réessayer");
});

test("My pull requests: the list is loaded once the tab opens, then cached", async () => {
  const calls = [];
  const p = panel(calls);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { pulls: [], viewer: "juju35", fetched_at: 1, error: null, pending: false };
  };
  // Opening another tab does not fetch; opening My pull requests does, exactly once.
  p._showTab("issues");
  assert.equal(calls.filter((c) => c.type === "github_card/mine").length, 0);
  p._showTab("mine");
  await new Promise((r) => setTimeout(r));
  assert.equal(calls.filter((c) => c.type === "github_card/mine").length, 1);
  p._showTab("mine");
  assert.equal(calls.filter((c) => c.type === "github_card/mine").length, 1);
});

test("My pull requests render: repository, review and checks, no redundant author, with the Refresh button", () => {
  const p = panel();
  p._mine = {
    pulls: [
      { repo: "home-assistant/core", number: 155412, title: "Add diagnostics", url: "https://github.com/home-assistant/core/pull/155412",
        author: "juju35", updated: new Date().toISOString(), comments: 2, labels: [], draft: false, review: "REVIEW_REQUIRED", checks: "SUCCESS" },
    ],
    viewer: "juju35", fetched_at: 1, error: null, pending: false,
  };
  const host = { innerHTML: "", querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "mine" ? host : null);
  p._renderMine();
  assert.match(host.innerHTML, /home-assistant\/core #155412/);
  assert.match(host.innerHTML, /Revue requise/); // review state
  assert.match(host.innerHTML, /Tests réussis/); // checks state
  assert.match(host.innerHTML, /Actualiser/); // Refresh button
  // The author is the viewer, so "by me" is not shown
  assert.doesNotMatch(host.innerHTML, /juju35</);
});

test("My pull requests: the empty and pending states", () => {
  const p = panel();
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "mine" ? host : null);
  // Not loaded yet: loading
  p._renderMine();
  assert.match(host.innerHTML, /Chargement/);
  // Loaded, none: the empty message
  p._mine = { pulls: [], viewer: "juju35", fetched_at: 1, error: null, pending: false };
  p._renderMine();
  assert.match(host.innerHTML, /aucune pull request ouverte/);
});

test("title bar hidden: from the panel's registration until the settings arrive, then from the settings; menu where HA shows it", () => {
  const p = new lib.GitHubPanel();
  const attrs = new Set();
  p.toggleAttribute = (name, on) => (on ? attrs.add(name) : attrs.delete(name));
  p.panel = { url_path: "github-config", config: { hide_toolbar: true } };
  const loading = attrs.has("bare");
  p._settings = { hide_toolbar: false };
  p._syncBare();
  const saved = attrs.has("bare");
  p.narrow = true;
  const menu = attrs.has("menu");
  p.narrow = false;
  p._hass = { dockedSidebar: "always_hidden" };
  p._syncBare();
  assert.deepEqual({ loading, saved, menu, hiddenSidebar: attrs.has("menu") }, { loading: true, saved: false, menu: true, hiddenSidebar: true });
});

test("top bar hidden for everyone or only for non-administrators; an older saved switch means everyone", () => {
  const p = new lib.GitHubPanel();
  const attrs = new Set();
  p.toggleAttribute = (name, on) => (on ? attrs.add(name) : attrs.delete(name));
  const bare = (mode, admin) => {
    p._hass = { user: { is_admin: admin } };
    p._settings = { hide_toolbar: mode };
    p._syncBare();
    return attrs.has("bare");
  };
  assert.deepEqual(
    [bare("off", false), bare("all", true), bare("non_admin", true), bare("non_admin", false), bare(true, true), bare(false, false)],
    [false, true, false, true, true, false],
  );
});

test("repository filter: chips only for the busiest five repositories with open items, the rest behind + N more", () => {
  const p = new lib.GitHubPanel();
  p._hass = { language: "en" };
  const followed = Array.from({ length: 40 }, (_, i) => `juju35/repo-${String(i).padStart(2, "0")}`);
  p._overview = { configured: true, followed, offered: [] };
  const totals = {};
  followed.slice(0, 8).forEach((r, i) => {
    totals[r] = { issues: 10 - i, pulls: 0 };
  });
  p._items = { issues: [], pulls: [], totals };
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot = { getElementById: (id) => (id === "issues" ? host : null), querySelector: () => null };
  p._renderHandle = () => {};
  p._renderItems("issues");
  const chips = host.innerHTML.match(/<button class="chip" data-repo="[^"]*" aria-pressed="[^"]*">/g) || [];
  assert.equal(chips.length, 1 + 5 + 3, "All, the five busiest, and the three others in the overflow list");
  assert.match(host.innerHTML, /data-repo="juju35\/repo-00"[^>]*>juju35\/repo-00 <em>10<\/em>/, "the busiest first");
  assert.match(host.innerHTML, /<summary class="chip">\+ 3 more/);
  assert.match(host.innerHTML, /data-repo="juju35\/repo-39"[^>]*hidden data-quiet/, "a repository at 0 only found by the search");
  // Nothing open: no chips at all
  p._items = { issues: [], pulls: [], totals: {} };
  p._renderItems("pulls");
  host.innerHTML = "";
  p.shadowRoot.getElementById = (id) => (id === "pulls" ? host : null);
  p._renderItems("pulls");
  assert.doesNotMatch(host.innerHTML, /class="chip"/);
});

test("Copy the links: the links of the items listed, the repository filter applied, one per line", async () => {
  const p = new lib.GitHubPanel();
  p._hass = { language: "en" };
  p._overview = { configured: true, followed: ["juju35/a", "juju35/b"], offered: [] };
  const issues = [
    { repo: "juju35/a", title: "One", url: "https://github.com/juju35/a/issues/1" },
    { repo: "juju35/b", title: "Two", url: "https://github.com/juju35/b/issues/2" },
    { repo: "juju35/a", title: "Bad", url: "javascript:alert(1)" },
  ];
  p._items = { issues, pulls: [], totals: { "juju35/a": { issues: 2 }, "juju35/b": { issues: 1 } } };
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot = { getElementById: (id) => (id === "issues" ? host : null), querySelector: () => null };
  p._renderHandle = () => {};
  p._renderItems("issues");
  assert.match(host.innerHTML, /data-action="copy-links">[\s\S]*Copy the links/);
  const button = { isConnected: true, innerHTML: "" };
  await p._copyLinks(issues.filter((i) => i.repo === "juju35/a"), button);
  assert.equal(clipboard.at(-1), "https://github.com/juju35/a/issues/1\nhttps://github.com/juju35/a");
  assert.match(button.innerHTML, /Links copied/);
  // Nothing listed: no button
  p._items = { issues: [], pulls: [], totals: {} };
  p._renderItems("issues");
  assert.doesNotMatch(host.innerHTML, /copy-links/);
});

test("a redraw keeps every scrolled ancestor where it was, and the focus on the same control", () => {
  // host (in the panel's shadow root) → panel → scroller (Home Assistant's) → document
  const doc = { nodeType: 9 };
  const scroller = { nodeType: 1, scrollTop: 1200, parentNode: doc };
  const panelEl = { nodeType: 1, scrollTop: 0, parentNode: scroller };
  const shadow = { nodeType: 11, host: panelEl };
  let focused = null;
  const again = { focus: (opts) => (focused = opts) };
  const active = { localName: "button", classList: ["chev"], attributes: [{ name: "data-action", value: "expand" }, { name: "data-repo", value: 'a/"b' }] };
  let asked = null;
  const host = {
    nodeType: 1, scrollTop: 0, parentNode: shadow,
    getRootNode: () => ({ activeElement: active }),
    contains: (el) => el === active,
    querySelector: (sel) => ((asked = sel), again),
  };
  lib.githubPanelKeepView(host, () => (scroller.scrollTop = 0));
  assert.equal(scroller.scrollTop, 1200);
  assert.equal(asked, 'button[class~="chev"][data-action="expand"][data-repo="a/\\"b"]');
  assert.deepEqual({ ...focused }, { preventScroll: true });
  // A control without class nor data-* is not looked for
  assert.equal(lib.githubPanelFocusKey({ localName: "div", classList: [], attributes: [] }), null);
});

test("a state update with nothing new leaves the markup alone (the page no longer scrolls on its own)", () => {
  const { githubPanelSetHtml } = load();
  // innerHTML reads back the browser's serialisation, never the string set: compared with the string last given
  let writes = 0;
  const node = {
    set innerHTML(v) {
      writes++;
      this._v = v.replace(/<path([^>]*)\/>/g, "<path$1></path>");
    },
    get innerHTML() {
      return this._v;
    },
  };
  const html = '<svg><path d="M0"/></svg>';
  assert.equal(githubPanelSetHtml(node, html), true);
  assert.equal(githubPanelSetHtml(node, html), false);
  assert.equal(githubPanelSetHtml(node, html), false);
  assert.equal(writes, 1);
  assert.equal(githubPanelSetHtml(node, '<svg><path d="M1"/></svg>'), true);
  assert.equal(writes, 2);
  assert.equal(githubPanelSetHtml(null, html), false);
});

test("New repository: the tab only once gh is signed in; an address to it waits for the status", async () => {
  const p = panel();
  assert.ok(!p._tabs().includes("create"));
  assert.ok(p._tabShown("create")); // status unknown yet: /github-config/create kept
  p._hass.callWS = async () => ({ installed: true, authenticated: false, login: null, error: "not logged in" });
  await p._loadGh();
  assert.ok(!p._tabs().includes("create"));
  assert.ok(!p._tabShown("create"));
  p._hass.callWS = async () => ({ installed: true, authenticated: true, login: "juju35", error: null });
  await p._loadGh();
  assert.deepEqual([...p._tabs()], ["owned", "myissues", "issuesboard", "mine", "repos", "issues", "pulls", "branches", "create", "settings"]);
  // An older integration without the command: no tab
  p._hass.callWS = async () => {
    throw new Error("unknown_command");
  };
  await p._loadGh();
  assert.ok(!p._tabs().includes("create"));
});

test("New repository: topics split, lower case and once; values checked; one create_repo command", async () => {
  const calls = [];
  const p = panel(calls);
  p._gh = { installed: true, authenticated: true, login: "juju35" };
  p._form = { ...lib.GitHubPanel.emptyForm(), name: "ha-test-card", description: " A card ", homepage: " https://example.org/x ", topics: "Home-Assistant, lovelace  lovelace;hacs", visibility: "private" };
  assert.deepEqual([...p._topics()], ["home-assistant", "lovelace", "hacs"]);
  assert.equal(p._formError(), null);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { ok: true, full_name: "juju35/ha-test-card", url: "https://github.com/juju35/ha-test-card", topics: msg.topics, steps: [] };
  };
  await p._createRepo();
  const sent = calls.find((c) => c.type === "github_card/create_repo");
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), {
    type: "github_card/create_repo",
    name: "ha-test-card",
    owner: "",
    description: "A card",
    homepage: "https://example.org/x",
    topics: ["home-assistant", "lovelace", "hacs"],
    visibility: "private",
    protect: {
      repo_empty_commit: true, repo_squash_only: true, repo_squash_pr: true, repo_delete_branch: true, repo_auto_merge: false,
      repo_no_wiki: true, repo_protect_branch: true, repo_protect_tags: true, repo_rulesets_from: "",
    },
  });
  assert.ok(p._created.ok);
  // The form starts again from the defaults
  assert.deepEqual(JSON.parse(JSON.stringify(p._form)), JSON.parse(JSON.stringify(lib.GitHubPanel.emptyForm())));
  for (const [form, error] of [
    [{ name: "-bad" }, "invalid_name"],
    [{ name: "ok", owner: "a/b" }, "invalid_owner"],
    [{ name: "ok", description: "x".repeat(351) }, "invalid_description"],
    [{ name: "ok", topics: "Not_ok" }, "invalid_topics"],
    [{ name: "ok", homepage: "ftp://x" }, "invalid_homepage"],
    [{ name: "ok", topics: Array.from({ length: 21 }, (_, i) => `t${i}`).join(",") }, "invalid_topics"],
    [{ name: "ok", protect: { repo_rulesets_from: "nope" } }, "invalid_rulesets_from"],
  ]) {
    p._form = { ...lib.GitHubPanel.emptyForm(), ...form };
    assert.equal(p._formError(), error, JSON.stringify(form));
  }
  // An invalid form sends nothing
  calls.length = 0;
  await p._createRepo();
  assert.equal(calls.length, 0);
});

test("New repository: the defaults of Settings, the website template, and this repository's own protections", async () => {
  const calls = [];
  const p = panel(calls);
  p._gh = { installed: true, authenticated: true, login: "juju35" };
  p._settings = {
    repo_visibility: "private", repo_homepage: "https://juju35.github.io/homeassistant-projects/projects/{name}/", repo_topics: "home-assistant hacs",
    repo_empty_commit: false, repo_squash_only: true, repo_squash_pr: true, repo_delete_branch: true, repo_auto_merge: false,
    repo_no_wiki: true, repo_protect_branch: true, repo_protect_tags: false, repo_rulesets_from: "juju35/ha-room-card",
  };
  p._form = { ...lib.GitHubPanel.emptyForm(), name: "ha-new-card" };
  assert.equal(p._formValue("visibility"), "private");
  assert.equal(p._formValue("homepage"), "https://juju35.github.io/homeassistant-projects/projects/ha-new-card/");
  assert.deepEqual([...p._topics()], ["home-assistant", "hacs"]);
  // Changed for this repository only
  p._form.protect = { repo_protect_tags: true, repo_rulesets_from: "" };
  p._form.homepage = "";
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { ok: true, full_name: "juju35/ha-new-card", url: "https://github.com/juju35/ha-new-card", steps: [{ step: "ruleset:main", ok: false, error: "HTTP 403" }] };
  };
  await p._createRepo();
  const sent = calls.find((c) => c.type === "github_card/create_repo");
  assert.equal(sent.homepage, "");
  assert.equal(sent.visibility, "private");
  assert.equal(sent.protect.repo_empty_commit, false);
  assert.equal(sent.protect.repo_protect_tags, true);
  assert.equal(sent.protect.repo_rulesets_from, "");
  // The step that failed is said, the repository created all the same
  assert.match(p._createNoteHtml(), /Ruleset · main : HTTP 403/);
  assert.equal(p._settings.repo_protect_tags, false);
});

test("Branches: loaded when the tab opens, the age of Settings applied, oldest first, searched", async () => {
  const calls = [];
  const p = panel(calls);
  const day = 86400000;
  const iso = (daysAgo) => new Date(Date.now() - daysAgo * day).toISOString();
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return {
      branches: [
        { repo: "juju35/ha-a", branch: "old", date: iso(40), default: "main", pr: null },
        { repo: "juju35/ha-b", branch: "feat/x", date: iso(10), default: "main", pr: { number: 3, url: "https://github.com/juju35/ha-b/pull/3" } },
        { repo: "juju35/ha-a", branch: "fresh", date: iso(0.2), default: "main", pr: null },
      ],
      repositories: 2,
      fetched_at: Date.now() / 1000,
      error: null,
    };
  };
  p._showTab("branches");
  await new Promise((r) => setImmediate(r));
  assert.ok(calls.some((c) => c.type === "github_card/branches" && c.refresh === false));
  // Default age: 1 day
  assert.deepEqual([...p._branchRows().map((b) => b.branch)], ["old", "feat/x"]);
  p._settings = { branch_age_days: 30 };
  assert.deepEqual([...p._branchRows().map((b) => b.branch)], ["old"]);
  p._settings = { branch_age_days: 0 };
  assert.equal(p._branchRows().length, 3);
  p._branchQuery = "HA-B";
  assert.deepEqual([...p._branchRows().map((b) => b.branch)], ["feat/x"]);
  assert.match(p._branchHtml(p._branchRows()[0]), /tree\/feat\/x/);
  assert.match(p._branchHtml(p._branchRows()[0]), /#3/);
  // The boxes (deleting) only with gh signed in, as the New repository tab
  assert.doesNotMatch(p._branchHtml(p._branchRows()[0]), /data-branch=/);
  p._gh = { installed: true, authenticated: true, login: "juju35" };
  assert.match(p._branchHtml(p._branchRows()[0]), /data-branch=/);
});

test("Branches: only the ticked branches shown are deleted, then leave the list", async () => {
  const calls = [];
  const p = panel(calls);
  const iso = new Date(Date.now() - 5 * 86400000).toISOString();
  p._settings = { branch_age_days: 1 };
  p._branches = {
    branches: [
      { repo: "juju35/ha-a", branch: "a", date: iso, default: "main", pr: null },
      { repo: "juju35/ha-a", branch: "b", date: iso, default: "main", pr: null },
      { repo: "juju35/ha-c", branch: "c", date: iso, default: "main", pr: null },
    ],
  };
  p._branchSel = new Set(["juju35/ha-a\na", "juju35/ha-a\nb", "juju35/ha-c\nc"]);
  p._branchQuery = "ha-a"; // c is ticked but not shown: kept
  // Without gh signed in, nothing is sent
  p._gh = { installed: true, authenticated: false };
  await p._deleteBranches();
  assert.equal(calls.length, 0);
  p._gh = { installed: true, authenticated: true, login: "juju35" };
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { ok: true, results: [{ repo: "juju35/ha-a", branch: "a", ok: true }, { repo: "juju35/ha-a", branch: "b", ok: false, error: "HTTP 403" }] };
  };
  await p._deleteBranches();
  const sent = calls.find((c) => c.type === "github_card/delete_branches");
  assert.deepEqual(JSON.parse(JSON.stringify(sent.branches)), [{ repo: "juju35/ha-a", branch: "a" }, { repo: "juju35/ha-a", branch: "b" }]);
  assert.deepEqual([...p._branches.branches.map((b) => b.branch)], ["b", "c"]);
  assert.deepEqual([...p._branchSel].sort(), ["juju35/ha-a\nb", "juju35/ha-c\nc"]);
  assert.equal(p._branchResult.results.filter((r) => !r.ok).length, 1);
});

test("My repositories: every repository with the Repositories tab's counters, sorted and searched", async () => {
  const calls = [];
  const p = panel(calls);
  const repo = (name, stars, issues, pushed, extra = {}) => ({
    name,
    description: "",
    private: false,
    fork: false,
    archived: false,
    pushed,
    stats: { stargazers_count: stars, forks_count: 1, subscribers_count: 2, issues_count: issues, pulls_count: 0, merged_pulls_count: 5, discussions_count: 0, latest_release_downloads: null },
    latest: {},
    ...extra,
  });
  p._owned = {
    login: "juju35",
    repositories: [
      repo("juju35/ha-parcel", 1840, 3, "2026-12-01T00:00:00Z", {
        latest: {
          latest_release: { state: "Version <b>1.4</b>", tag: "v1.4.0", url: "https://github.com/juju35/ha-parcel/releases/v1.4.0" },
          latest_commit: { state: "fix: a\nsecond", sha: "c0ffee42d1b7", url: "javascript:alert(1)" },
          latest_issue: { state: "Bug", number: 12, url: "https://github.com/juju35/ha-parcel/issues/12" },
        },
      }),
      repo("juju35/ha-zeta", 2, 9, "2026-12-07T00:00:00Z", { private: true, archived: true }),
      repo("juju35/ha-alpha", 50, 0, "2026-11-01T00:00:00Z", { description: "Weather card" }),
    ],
  };
  const names = () => [...p._ownedRows().map((r) => r.name)];
  assert.deepEqual(names(), ["juju35/ha-alpha", "juju35/ha-parcel", "juju35/ha-zeta"]);
  p._ownedSort = "stars";
  assert.deepEqual(names(), ["juju35/ha-parcel", "juju35/ha-alpha", "juju35/ha-zeta"]);
  p._ownedSort = "issues";
  assert.equal(names()[0], "juju35/ha-zeta");
  p._ownedSort = "pushed";
  assert.deepEqual(names(), ["juju35/ha-zeta", "juju35/ha-parcel", "juju35/ha-alpha"]);
  // The search reads the description too
  p._ownedQuery = "weather";
  assert.deepEqual(names(), ["juju35/ha-alpha"]);
  p._ownedQuery = "";
  // A row: the followed / private / archived flags and the counters of the Repositories tab
  const [parcel, zeta] = [p._owned.repositories[0], p._owned.repositories[1]];
  assert.match(p._ownedRowHtml(parcel), /Suivi/);
  assert.match(p._ownedRowHtml(parcel), /1,8\s?k/);
  assert.match(p._ownedRowHtml(parcel), /Version &lt;b&gt;1\.4&lt;\/b&gt;/);
  assert.match(p._ownedRowHtml(zeta), /Privé[\s\S]*Archivé/);
  assert.doesNotMatch(p._ownedRowHtml(zeta), /Suivi/);
  // Unfolded: the same tiles and latest activity, without a sensor to open; a javascript: link is not drawn
  const detail = p._ownedDetailHtml(parcel);
  assert.match(detail, /class="dt-tile c-star" title="Étoiles: 1\s?840"/);
  assert.doesNotMatch(detail, /data-entity/);
  assert.match(detail, /Version &lt;b&gt;1\.4&lt;\/b&gt;<small>v1\.4\.0<\/small>/);
  assert.match(detail, /fix: a<small>c0ffee4<\/small>/);
  assert.match(detail, /Bug<small>#12<\/small>/);
  assert.doesNotMatch(detail, /javascript:/);
  // Loaded from github_card/owned; Refresh asks GitHub again
  p._owned = null;
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { repositories: [], login: "juju35", fetched_at: 1 };
  };
  await p._loadOwned(true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), { type: "github_card/owned", refresh: true });
  assert.equal(p._owned.login, "juju35");
});

test("My repositories: an unfolded repository lists its open pull requests and issues, loaded on unfolding", async () => {
  const calls = [];
  const p = panel(calls);
  const repo = "juju35/ha-zeta";
  // Before the answer: loading
  assert.match(p._repoItemsHtml(repo), /Chargement/);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return {
      pulls: [{ repo, number: 7, title: "Add <x>", url: "https://github.com/juju35/ha-zeta/pull/7", author: "octo", updated: "2026-12-01T00:00:00Z", review: "APPROVED", labels: [] }],
      issues: [],
      totals: { [repo]: { pulls: 60, issues: 0 } },
      fetched_at: 1,
    };
  };
  p._ownedOpen = repo;
  await p._loadRepoItems(repo);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), { type: "github_card/repo_items", repo, refresh: false });
  // Loaded once: unfolding again asks nothing, unless refreshed
  await p._loadRepoItems(repo);
  assert.equal(calls.length, 1);
  const html = p._repoItemsHtml(repo);
  assert.match(html, /Add &lt;x&gt;/);
  // The repository is not repeated on its own items, the number is
  assert.match(html, /<span class="s">#7 ·/);
  // 60 open, 1 listed: a link to the 59 others; no issue: the empty note
  assert.match(html, /href="https:\/\/github\.com\/juju35\/ha-zeta\/pulls"[^>]*>59/);
  assert.match(html, /· 0<\/h3>[\s\S]*class="note"/);
  // An error is shown
  p._hass.callWS = async () => {
    throw new Error("boom");
  };
  await p._loadRepoItems(repo, true);
  assert.match(p._repoItemsHtml(repo), /boom/);
});

test("Issues and Pull requests: hidden without followed repositories, an address to them goes to Repositories", async () => {
  const p = panel();
  p._overviewOk = false;
  // Repositories not known yet: not in the row, but an address to them is kept
  assert.ok(!p._tabs().includes("issues"));
  assert.ok(p._tabShown("issues"));
  p._hass.callWS = async () => ({ configured: true, state: "loaded", followed: [], offered: ["juju35/ha-iptv"] });
  p._tab = "pulls";
  await p._load();
  assert.ok(!p._tabs().includes("issues") && !p._tabs().includes("pulls"));
  assert.ok(!p._tabShown("pulls"));
  assert.equal(p._tab, "owned");
  p._hass.callWS = async () => ({ configured: true, state: "loaded", followed: ["juju35/ha-iptv"], offered: [] });
  await p._load();
  assert.ok(p._tabs().includes("issues") && p._tabs().includes("pulls"));
});

test("Settings: the background fetch of My repositories and its notifications are saved", async () => {
  const calls = [];
  const p = panel(calls);
  p._settings = { filter: "", owned_refresh_minutes: 0, owned_notify_issues: false };
  p._draft = { owned_refresh_minutes: 99999, owned_notify_issues: true };
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return msg.type === "github_card/update_settings" ? { ok: true, settings: { ...p._settings, ...msg } } : { configured: true, followed: [], offered: [] };
  };
  await p._save();
  const sent = calls.find((c) => c.type === "github_card/update_settings");
  assert.equal(sent.owned_refresh_minutes, 1440);
  assert.equal(sent.owned_notify_issues, true);
  const html = p._ownedSettingsHtml((key) => `<i data-key="${key}"></i>`);
  assert.match(html, /data-owned-refresh="0"[^>]*>Désactivé/);
  assert.match(html, /data-key="owned_notify_releases"/);
});

test("Repositories: other accounts' repositories only; one added by its name or address", async () => {
  const calls = [];
  const p = panel(calls);
  p._overview = { configured: true, state: "loaded", login: "juju35", followed: ["juju35/ha-parcel", "esphome/esphome"], offered: ["home-assistant/core"] };
  // Your followed repositories are in My repositories, not here
  assert.deepEqual(JSON.parse(JSON.stringify(p._rows().map((r) => [r.name, r.followed]))), [["esphome/esphome", true], ["home-assistant/core", false]]);
  assert.deepEqual([...p._followedOthers()], ["esphome/esphome"]);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    if (msg.type === "github_card/add_repository") return msg.repo.includes("gone") ? { ok: false, error: "not_found" } : { ok: true, repo: "music-assistant/server", added: ["music-assistant/server"] };
    return p._overview;
  };
  p._addText = " https://github.com/music-assistant/server ";
  await p._addRepo();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find((c) => c.type === "github_card/add_repository"))), { type: "github_card/add_repository", repo: "https://github.com/music-assistant/server" });
  assert.equal(p._addText, "");
  assert.match(p._addRepoHtml(), /music-assistant\/server suivi/);
  p._addText = "esphome/gone";
  await p._addRepo();
  assert.equal(p._addText, "esphome/gone");
  assert.match(p._addRepoHtml(), /class="note bad"[^>]*>Dépôt introuvable/);
});

test("My repositories: follow one, stop following after a confirmation", async () => {
  const calls = [];
  const p = panel(calls);
  p._overview = { configured: true, state: "loaded", login: "juju35", followed: ["juju35/ha-parcel"], offered: [] };
  const repo = (name) => ({ name, stats: {}, latest: {} });
  assert.match(p._ownedRowHtml(repo("juju35/ha-iptv")), /data-action="owned-follow"/);
  assert.match(p._ownedRowHtml(repo("juju35/ha-parcel")), /data-action="owned-unfollow"/);
  await p._ownedFollowAction("owned-follow", "juju35/ha-iptv");
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find((c) => c.type === "github_card/follow"))), { type: "github_card/follow", add: ["juju35/ha-iptv"], remove: [] });
  await p._ownedFollowAction("owned-unfollow", "juju35/ha-parcel");
  assert.match(p._ownedRowHtml(repo("juju35/ha-parcel")), /owned-unfollow-confirmed/);
  await p._ownedFollowAction("owned-unfollow-confirmed", "juju35/ha-parcel");
  assert.deepEqual(JSON.parse(JSON.stringify(calls.filter((c) => c.type === "github_card/follow").at(-1))), { type: "github_card/follow", add: [], remove: ["juju35/ha-parcel"] });
});

test("My repositories: an older answer for a repository's items, arriving last, is dropped", async () => {
  const p = panel();
  const resolvers = [];
  p._hass.callWS = () => new Promise((resolve) => resolvers.push(resolve));
  const first = p._loadRepoItems("juju35/ha-a");
  const second = p._loadRepoItems("juju35/ha-a", true);
  resolvers[1]({ pulls: [], issues: [{ repo: "juju35/ha-a", number: 2, title: "new", url: "https://github.com/x" }], totals: {} });
  await second;
  resolvers[0]({ pulls: [], issues: [{ repo: "juju35/ha-a", number: 1, title: "old", url: "https://github.com/x" }], totals: {} });
  await first;
  assert.equal(p._repoItems.get("juju35/ha-a").issues[0].title, "new");
});

test("My repositories: the archived ones hidden when Settings say so", () => {
  const p = panel();
  const repo = (name, archived) => ({ name, archived, stats: { stargazers_count: 10 }, latest: {} });
  p._owned = { repositories: [repo("juju35/a", false), repo("juju35/old", true)] };
  assert.equal(p._ownedRows().length, 2);
  p._settings = { owned_hide_archived: true };
  assert.deepEqual([...p._ownedRows().map((r) => r.name)], ["juju35/a"]);
  assert.match(p._ownedSettingsHtml((key) => `<i data-key="${key}"></i>`), /data-key="owned_hide_archived"/);
});

test("My repositories: To handle lists the latest open pull requests of others, their links copied; My issues the issues", async () => {
  const calls = [];
  const p = panel(calls);
  const item = (number, updated, kind) => ({ repo: "juju35/a", number, title: `T${number}`, url: `https://github.com/juju35/a/${kind}/${number}`, updated });
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return {
      issues: [item(1, "2026-12-01T00:00:00Z", "issues"), item(3, "2026-12-03T00:00:00Z", "issues")],
      pulls: [item(2, "2026-12-02T00:00:00Z", "pull")],
      fetched_at: 1,
    };
  };
  assert.equal(p._ownedHandleHtml(), "");
  await p._loadOwnedTodo(true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), { type: "github_card/owned_todo", refresh: true });
  const html = p._ownedHandleHtml();
  // The pull requests only (the issues are in My issues), the count and the copy button
  assert.match(html, /T2/);
  assert.doesNotMatch(html, /T1|T3/);
  assert.match(html, /À traiter · 1/);
  assert.match(html, /data-action="copy-owned-handle"/);
  clipboard.length = 0;
  await p._copyLinks(p._handleItems(p._ownedPulls(), 10).map(([i]) => i), null);
  assert.equal(clipboard.at(-1), "https://github.com/juju35/a/pull/2");
  // My issues: every issue, newest first
  assert.deepEqual([...p._myIssues().map((i) => i.number)], [3, 1]);
  await p._copyLinks(p._myIssues(), null);
  assert.equal(clipboard.at(-1), "https://github.com/juju35/a/issues/3\nhttps://github.com/juju35/a/issues/1");
  // Nothing open: the note, no copy button
  p._ownedTodo = { issues: [], pulls: [], fetched_at: 1 };
  assert.doesNotMatch(p._ownedHandleHtml(), /copy-owned-handle/);
  assert.equal(p._myIssues().length, 0);
});

test("My repositories: To handle shows at most 10 pull requests; My issues every open issue", () => {
  const p = panel();
  const item = (number, kind) => ({ repo: "juju35/a", number, title: `${kind}${number}`, url: `u${number}`, updated: `2026-12-01T00:${String(number).padStart(2, "0")}:00Z` });
  const issues = Array.from({ length: 25 }, (_, i) => item(i + 1, "I"));
  const pulls = Array.from({ length: 15 }, (_, i) => item(i + 30, "P"));
  p._ownedTodo = { issues, pulls, fetched_at: 1 };
  const shown = p._handleItems(p._ownedTodo, 10, true);
  assert.equal(shown.filter(([, k]) => k === "issues").length, 25);
  assert.equal(shown.filter(([, k]) => k === "pulls").length, 10);
  assert.match(p._ownedHandleHtml(), /À traiter · 10/);
  assert.equal(p._myIssues().length, 25);
  // Elsewhere (followed repositories): still at most the limit, all kinds together
  assert.equal(p._handleItems(p._ownedTodo, 6).length, 6);
});

test("Performance: counters redrawn only when a shown GitHub sensor changes; formatters made once", () => {
  const p = panel();
  p._overview = { ...p._overview, sensors: { "juju35/ha-parcel": { stargazers_count: "sensor.s" } }, account: { followers: "sensor.f" } };
  const s = { state: "1" };
  p._hass = { ...p._hass, states: { "sensor.s": s, "sensor.f": { state: "2" }, "light.x": { state: "on" } } };
  let updates = 0;
  p._updateInfo = () => (updates += 1);
  p._renderHead = () => {};
  // Another entity of the house changes: nothing redrawn
  p.hass = { ...p._hass, states: { ...p._hass.states, "light.x": { state: "off" } } };
  assert.equal(updates, 0);
  // A shown GitHub sensor changes: redrawn
  p.hass = { ...p._hass, states: { ...p._hass.states, "sensor.s": { state: "5" } } };
  assert.equal(updates, 1);
  // One formatter per language and style
  assert.equal(p._nf(true), p._nf(true));
  assert.notEqual(p._nf(true), p._nf(false));
  assert.equal(p._rtf(), p._rtf());
});

test("My repositories: the search hides the rows in place", () => {
  const p = panel();
  const rows = ["juju35/ha-a", "juju35/ha-b"].map((name) => ({ dataset: { text: name }, hidden: false, nextElementSibling: null }));
  const count = { textContent: "" };
  const empty = { hidden: true };
  const host = { querySelectorAll: () => rows, querySelector: (sel) => (sel === ".owned-count" ? count : empty) };
  p._ownedQuery = "HA-B";
  p._filterOwned(host);
  assert.deepEqual(rows.map((r) => r.hidden), [true, false]);
  assert.equal(count.textContent, "1");
  assert.equal(empty.hidden, true);
  p._ownedQuery = "zzz";
  p._filterOwned(host);
  assert.equal(count.textContent, "0");
  assert.equal(empty.hidden, false);
});

test("My repositories and My issues: their tabs show the open pull requests and the open issues of all my repositories", () => {
  const p = panel();
  assert.equal(p._tabCount("owned"), null);
  assert.equal(p._tabCount("myissues"), null);
  p._ownedTodo = { issues: [], pulls: [], totals: { juju35: { issues: 42, pulls: 7 } }, fetched_at: 1 };
  assert.equal(p._tabCount("owned"), 7);
  assert.equal(p._tabCount("myissues"), 42);
  p._ownedTodo = { error: "http_401" };
  assert.equal(p._tabCount("owned"), null);
  assert.equal(p._tabCount("myissues"), null);
});

test("Repositories: To handle and the empty list are about other accounts only", () => {
  const p = panel();
  p._overview = { configured: true, state: "loaded", login: "juju35", followed: ["juju35/ha-parcel"], offered: [] };
  p._items = {
    issues: [{ repo: "juju35/ha-parcel", number: 1, title: "mine", url: "https://github.com/juju35/ha-parcel/issues/1" }],
    pulls: [{ repo: "esphome/esphome", number: 2, title: "theirs", url: "https://github.com/esphome/esphome/pull/2" }],
    totals: {},
    fetched_at: 1,
  };
  // Only my repository is followed: no To handle here (it is in My repositories)
  assert.equal(p._handleHtml(), "");
  p._overview.followed.push("esphome/esphome");
  const html = p._handleHtml();
  assert.match(html, /theirs/);
  assert.doesNotMatch(html, /mine/);
  assert.match(p._t("no_followed_others"), /Aucun dépôt d’un autre compte/);
});

test("Performance: an entity registry change redraws the counters", () => {
  const p = panel();
  p._overview = { ...p._overview, sensors: {}, account: {} };
  p._hass = { ...p._hass, states: {}, entities: {} };
  assert.equal(p._watchedChanged({ ...p._hass, entities: {} }), true);
  assert.equal(p._watchedChanged({ ...p._hass }), false);
});

test("My repositories shows cumulative downloads even when the latest release has zero", () => {
  const p = panel();
  const repo = { name: "owner/card", stats: { downloads_total: 261, latest_release_downloads: 0 } };
  assert.equal(p._ownedValue(repo, "latest_release_downloads"), 261);
  assert.match(p._ownedDetailHtml(repo), />261</);
});

test("structured errors show the message or code and a failed refresh keeps owned rows", async () => {
  const p = panel();
  const repositories = [{ name: "owner/card" }];
  p._owned = { repositories };
  p._renderOwned = () => {};
  p._hass.callWS = async () => {
    throw { error: { code: "failed", message: "GitHub unavailable" } };
  };
  await p._loadOwned(true);
  assert.equal(p._owned.repositories, repositories);
  assert.equal(p._owned.error, "GitHub unavailable");
  assert.match(p._t("items_error", { error: { code: "timeout" } }), /timeout/);
  assert.doesNotMatch(p._t("items_error", { error: {} }), /object Object/);
  p._hass.callWS = async () => ({ repositories: [], error: "no_token" });
  await p._loadOwned(true);
  assert.equal(p._owned.repositories, repositories);
  assert.equal(p._owned.error, "no_token");
  p._hass.callWS = async () => ({ repositories: [] });
  await p._loadOwned(true);
  assert.equal(p._owned.error, undefined);
});

test("My repositories displays the exact downloads total", () => {
  const p = panel();
  const html = p._kpiTilesHtml((key) => (key === "latest_release_downloads" ? 1234567 : null), true);
  assert.ok(html.includes(p._nf(false).format(1234567)));
});



test("Issues Board groups dynamically by prefix, preserves filters and views, denies nonadmin", async () => {
  const p = panel();
  p._hass.language = "pl"; p._hass.user = {is_admin:true,id:"admin"}; p._tab="issuesboard";
  const host = {innerHTML:"",querySelector:()=>null,querySelectorAll:()=>[]};
  p.shadowRoot.getElementById = id => id==="issuesboard"?host:null;
  p._hass.callWS = async msg => {
    assert.equal(msg.type,"github_card/dashboard_issues");
    return {total:3,label_catalog:{"owner/private":[{name:"status:testing"},{name:"stage:waiting"}]},issues:[
      {repo:"owner/private",number:1,title:"<Open>",labels:[{name:"status:backlog"},{name:"stage:review"}]},
      {repo:"owner/private",number:2,title:"Second",labels:[{name:"status:custom"},{name:"stage:done"}]},
      {repo:"owner/private",number:3,title:"Third",labels:[]}
    ]};
  };
  await p._loadIssueBoard();
  assert.match(host.innerHTML,/&lt;Open&gt;/);
  assert.match(host.innerHTML,/Custom <span>1/);
  assert.match(host.innerHTML,/Bez pasującej etykiety/);
  assert.match(host.innerHTML,/Testing <span>0/);
  p._boardPrefix="stage"; p._renderIssueBoard();
  assert.match(host.innerHTML,/Review <span>1/);
  assert.match(host.innerHTML,/Waiting <span>0/);
  p._issueBoardMode="table";p._issueBoardFilters={status:"review"};p._renderIssueBoard();
  assert.match(host.innerHTML,/<table>/);assert.match(host.innerHTML,/issues\/1/);assert.doesNotMatch(host.innerHTML,/issues\/2/);
  p._issueBoardMode="list";p._renderIssueBoard();assert.match(host.innerHTML,/pb-list/);
  p._hass.user={is_admin:false};p._renderIssueBoard();assert.doesNotMatch(host.innerHTML,/owner\/private/);
});
test("Issues Board discards late results after leaving", async () => {
  const p=panel();p._hass.user={is_admin:true};p._tab="issuesboard";
  let resolve;p._hass.callWS=()=>new Promise(done=>{resolve=done;});
  const pending=p._loadIssueBoard();p._tab="owned";p._clearIssueBoard();
  resolve({issues:[{title:"Private"}]});await pending;assert.equal(p._issueBoard,null);
});

test("Issues Board saves a normalized grouping prefix in HA options", async () => {
  const p = panel();
  p._hass.user = {is_admin:true,id:"admin"};
  p._tab = "issuesboard";
  let request;
  p._hass.callWS = async msg => { request=msg; return {ok:true,settings:{issue_board_prefix:"stage"}}; };
  await p._saveBoardPrefix("Stage:");
  assert.equal(request.type,"github_card/update_settings");
  assert.equal(request.issue_board_prefix,"stage");
  assert.equal(Object.keys(request).length,2);
  assert.equal(p._settings.issue_board_prefix,"stage");
  assert.equal(p._boardPrefixError,false);
});


test("Issues Board reads closed and empty repositories and saves table columns", async () => {
  const p=panel(); p._hass.language="pl";p._hass.user={is_admin:true,id:"admin"};p._tab="issuesboard";
  const host={innerHTML:"",querySelector:()=>null,querySelectorAll:()=>[]};
  p.shadowRoot.getElementById=id=>id==="issuesboard"?host:null;
  let request;
  p._hass.callWS=async msg=>{
    request=msg;
    if(msg.type==="github_card/update_settings")return {ok:true,settings:{issue_board_columns:msg.issue_board_columns}};
    return {total:1,repositories:["owner/empty","owner/private"],label_catalog:{"owner/empty":[{name:"status:ready"}]},
      issues:[{repo:"owner/private",number:3,state:"CLOSED",title:"Completed",labels:[{name:"status:done"},{name:"iteration:2"}]}]};
  };
  await p._loadIssueBoard();
  assert.equal(request.board_state,"ALL");
  assert.match(host.innerHTML,/Zamknięte/);
  assert.match(host.innerHTML,/owner\/empty/);
  assert.match(host.innerHTML,/Ready <span>0/);
  p._issueBoardMode="table";
  await p._saveBoardColumns("status,issue,field:iteration,field:missing");
  assert.equal(request.issue_board_columns,"status,issue,field:iteration,field:missing");
  assert.match(host.innerHTML,/<th>Grupa<\/th><th>Zgłoszenie<\/th><th>iteration<\/th>/);
  p._issueBoardState="CLOSED";p._issueBoardRepo="owner/private";
  await p._loadIssueBoard(true);
  assert.equal(request.board_state,"CLOSED");
  assert.equal(request.repository,"owner/private");
  assert.equal(request.refresh,true);
});


test("workflow settings are opt-in and list only mobile notification recipients", async () => {
  const p = panel();
  p._hass.language = "pl";
  p._hass.services = {notify:{mobile_app_phone:{},persistent_notification:{},other:{}}};
  p._settings = {issue_notify_enabled:false,issue_notify_prefix:"status",issue_notify_minutes:5,issue_notify_statuses:"testing,done"};
  p._workflowStatus = "baseline";
  const html = p._workflowSettingsHtml();
  assert.match(html,/Powiadomienia o zadaniach/);
  assert.match(html,/notify\.mobile_app_phone/);
  assert.doesNotMatch(html,/notify\.persistent_notification/);
  assert.match(html,/Zapisano stan początkowy/);
  assert.match(html,/data-key="issue_notify_enabled">/);
  let request;
  p._draft = {issue_notify_enabled:true,issue_notify_repositories:"owner/repo",issue_notify_targets:"notify.mobile_app_phone",issue_notify_minutes:1};
  p._hass.callWS = async msg => { request=msg; return {ok:true,settings:{...p._settings,...msg}}; };
  p._load=async()=>{};
  await p._save();
  assert.equal(request.issue_notify_minutes,5);
  assert.equal(request.issue_notify_targets,"notify.mobile_app_phone");
});


test("notification diagnostics show timestamps and distinguish tests from delivery", async () => {
  const p=panel(); p._hass.language="pl";p._hass.user={is_admin:true,id:"admin"};
  p._settings={issue_notify_enabled:true,issue_notify_targets:"notify.mobile_app_phone"};
  p._workflowDiagnostics={last_scan_at:1760000000,issue_count:15,changes:{testing:1},delivery:{at:1760000001,accepted:1,failed:0,result:"accepted"}};
  const html=p._workflowSettingsHtml();
  assert.match(html,/Monitorowane zgłoszenia/);
  assert.match(html,/Ostatnia wysyłka/);
  assert.match(html,/Ostatni test/);
  assert.match(html,/Sprawdź teraz/);
  assert.match(html,/Wyślij powiadomienie testowe/);
  let request;
  p._hass.callWS=async msg=>{request=msg;return {result:"accepted",workflow_status:"ok",workflow_diagnostics:{test_delivery:{accepted:1}}};};
  await p._workflowAction("test");
  assert.equal(request.type,"github_card/workflow_action");
  assert.equal(request.action,"test");
  assert.equal(p._workflowActionResult,"accepted");
  p._draft={issue_notify_enabled:false};
  request=null;
  await p._workflowAction("scan");
  assert.equal(request,null);
});


test("Issues Board custom order, priority sort, area filter and explicit saved defaults",async()=>{
  const p=panel();p._hass.language="pl";p._hass.user={is_admin:true,id:"admin"};p._tab="issuesboard";
  const host={innerHTML:"",querySelector:()=>null,querySelectorAll:()=>[]};
  p.shadowRoot.getElementById=id=>id==="issuesboard"?host:null;
  p._settings={issue_board_mode:"board",issue_board_state:"OPEN",issue_board_order:"testing,backlog",issue_board_sort:"priority",issue_board_hide_empty:true,issue_board_show_labels:false};
  let request;
  p._hass.callWS=async msg=>{
    request=msg;
    if(msg.type==="github_card/update_settings")return {ok:true,settings:{...p._settings,...msg}};
    return {total:4,label_catalog:{"owner/private":[{name:"status:ready"}]},issues:[
      {repo:"owner/private",number:1,title:"LOW",state:"OPEN",labels:[{name:"status:backlog"},{name:"priority:low"},{name:"area:ha"}]},
      {repo:"owner/private",number:2,title:"HIGH",state:"OPEN",labels:[{name:"status:backlog"},{name:"priority:high"},{name:"area:ha"}]},
      {repo:"owner/private",number:3,title:"TESTING",state:"OPEN",labels:[{name:"status:testing"},{name:"area:ha"}]},
      {repo:"owner/private",number:4,title:"DYNAMIC",state:"OPEN",labels:[{name:"status:custom"},{name:"area:other"}]}
    ]};
  };
  await p._loadIssueBoard();
  assert.equal(request.board_state,"OPEN");
  assert.ok(host.innerHTML.indexOf("Testing <span>1")<host.innerHTML.indexOf("Backlog <span>2"));
  assert.ok(host.innerHTML.indexOf("<strong>HIGH</strong>")<host.innerHTML.indexOf("<strong>LOW</strong>"));
  assert.match(host.innerHTML,/Custom <span>1/);
  assert.doesNotMatch(host.innerHTML,/Ready <span>0|class="pb-tag">/);
  p._issueBoardFilters={area:"area:ha",search:""};
  p._renderIssueBoard();
  assert.doesNotMatch(host.innerHTML,/<strong>DYNAMIC<\/strong>/);
  p._issueBoardMode="table";p._issueBoardState="CLOSED";
  await p._saveBoardPreferences();
  assert.equal(request.issue_board_mode,"table");
  assert.equal(request.issue_board_state,"CLOSED");
  assert.equal(request.issue_board_order,"testing,backlog");
  assert.equal(request.issue_board_show_labels,false);
  assert.equal(request.area,undefined);
  assert.equal(request.repository,undefined);
  assert.equal(request.search,undefined);
  assert.equal(p._boardPrefsResult,"saved");
});


test("dev.12 board colors, density, compact controls and accessible lane reordering",async()=>{
  const p=panel();p._hass.language="pl";p._hass.user={is_admin:true,id:"admin"};p._tab="issuesboard";
  const host={innerHTML:"",querySelector:()=>null,querySelectorAll:()=>[]};
  p.shadowRoot.getElementById=id=>id==="issuesboard"?host:null;
  p._settings={issue_board_density:"compact",issue_board_order:"backlog,testing"};
  p._issueBoard={total:2,label_catalog:{"owner/private":[{name:"status:testing",color:"aabbcc"},{name:"status:backlog",color:"112233"}]},issues:[
    {repo:"owner/private",number:1,title:"A",state:"OPEN",labels:[{name:"status:testing",color:"aabbcc"},{name:"priority:high",color:"ff0000"},{name:"unsafe",color:"red;display:none"}]},
    {repo:"owner/private",number:2,title:"B",state:"OPEN",labels:[{name:"status:backlog",color:"112233"}]}
  ]};
  p._renderIssueBoard();
  assert.match(host.innerHTML,/pb-density-compact/);
  assert.match(host.innerHTML,/--lane-color:#aabbcc/);
  assert.match(host.innerHTML,/Priorytet: High/);
  assert.match(host.innerHTML,/class="pb-advanced">/);
  assert.match(host.innerHTML,/data-pb-move="testing"/);
  assert.doesNotMatch(host.innerHTML,/red;display:none/);
  p._moveBoardLane("testing","backlog");
  assert.ok(host.innerHTML.indexOf("Testing <span>1")<host.innerHTML.indexOf("Backlog <span>1"));
  assert.equal(p._boardPreferences().issue_board_order,"testing,backlog");
});

test("board refresh is opt-in and only schedules while connected as admin",async()=>{
  const p=panel();p._tab="issuesboard";p._hass.user={is_admin:true,id:"admin"};p.isConnected=true;
  const before=timers.length;
  p._scheduleBoardRefresh();
  assert.equal(timers.length,before);
  p._settings={issue_board_refresh:5};
  let request;
  p._loadIssueBoard=(...args)=>{request=args;};
  p._scheduleBoardRefresh();
  assert.equal(timers.at(-1).ms,300000);
  timers.at(-1).fn();
  assert.deepEqual(request,[false,true]);
  p._tab="settings";
  const count=timers.length;
  p._scheduleBoardRefresh();
  assert.equal(timers.length,count);
});


test("saved board views capture presentation and labels, never free search or issue payloads",async()=>{
  const p=panel();p._hass.language="pl";p._hass.user={is_admin:true,id:"admin"};p._tab="issuesboard";
  const host={innerHTML:"",querySelector:()=>null,querySelectorAll:()=>[]};
  p.shadowRoot.getElementById=id=>id==="issuesboard"?host:null;
  p._settings={issue_board_mode:"table",issue_board_state:"OPEN"};
  p._issueBoardRepo="owner/private";p._issueBoardFilters={area:"area:ha",search:"secret search",status:"testing"};
  p._issueBoard={total:1,issues:[{repo:"owner/private",number:1,title:"secret title",state:"OPEN",labels:[{name:"area:ha"},{name:"status:testing"}]}]};
  p._boardViews=[];p._boardViewsRevision=0;p._boardViewName="HomeLab";
  const ident="a".repeat(32);let request;
  p._hass.callWS=async msg=>{
    request=msg;
    if(msg.type==="github_card/board_views")return {ok:true,revision:1,selected:ident,views:[{id:ident,view:msg.view}]};
    return {total:0,issues:[]};
  };
  await p._writeBoardView("create");
  assert.equal(request.action,"create");
  assert.equal(request.view.repository,"owner/private");
  assert.equal(request.view.filters.area,"area:ha");
  assert.equal(request.view.filters.status,"testing");
  assert.equal(request.view.preferences.issue_board_mode,"table");
  assert.doesNotMatch(JSON.stringify(request),/secret search|secret title/);
  assert.match(host.innerHTML,/Zapisane widoki/);
  assert.match(host.innerHTML,/HomeLab/);
  p._issueBoardFilters={search:"another search"};
  await p._selectBoardView(ident);
  assert.equal(request.type,"github_card/dashboard_issues");
  assert.equal(request.repository,"owner/private");
  assert.equal(request.board_state,"OPEN");
  assert.equal(p._issueBoardFilters.area,"area:ha");
  assert.equal(p._issueBoardFilters.search,undefined);
  const oldSettings=p._settings;
  await p._saveBoardPrefix("stage");
  assert.equal(p._boardPrefix,"stage");
  assert.equal(p._settings,oldSettings);
  assert.match(host.innerHTML,/Niezapisane zmiany/);
  await p._selectBoardView("");
  assert.equal(request.repository,"");
  assert.equal(p._boardPrefix,undefined);
});

test("saved views reject late responses after identity change and require explicit delete confirmation",async()=>{
  const p=panel();p._hass.user={is_admin:true,id:"admin"};p._tab="issuesboard";
  let resolve;p._hass.callWS=()=>new Promise(r=>{resolve=r;});
  const pending=p._loadBoardViews();
  p._clearIssueBoard();
  p._hass.user={is_admin:false,id:"other"};
  resolve({ok:true,revision:1,views:[]});
  await pending;
  assert.equal(p._boardViews,undefined);
  p._hass.user={is_admin:true,id:"admin"};
  const ident="b".repeat(32);
  p._boardViews=[{id:ident,view:p._savedBoardSnapshot("Test")}];
  p._boardSelectedView=ident;p._boardViewsRevision=0;
  let calls=0;p._hass.callWS=async msg=>{calls++;return msg.type==="github_card/board_views"?{ok:true,revision:1,views:[],selected:null}:{total:0,issues:[]};};
  await p._writeBoardView("delete");
  assert.equal(calls,0);
  assert.equal(p._boardDeleteConfirm,true);
  await p._writeBoardView("delete");
  assert.equal(calls,2);
  assert.equal(p._boardSelectedView,"");
  assert.equal(p._boardViewsMessage,"deleted");
});
