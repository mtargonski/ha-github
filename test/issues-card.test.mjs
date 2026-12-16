import assert from "node:assert/strict";
import { test } from "node:test";

globalThis.HTMLElement = class {
  constructor() { this.isConnected = true; }
  attachShadow() { this.shadowRoot = { innerHTML: "", querySelector: () => null }; }
};
globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
const { GitHubIssuesCard, issueCardConfig, issueCardRows, issueOrder, issueFilterRows, issueLayout } = await import("../src/github-card/issues-card.js");

const row = { repo: "owner/private", number: 7, title: '<script>alert(1)</script>', updated: "2026-12-01T10:00:00Z", labels: [{ name: "<bad>", color: "red;display:none" }] };
function card(callWS, admin = true) {
  const instance = new GitHubIssuesCard();
  instance._hass = { user: { id: "a", is_admin: admin }, language: "pl", callWS };
  instance._config = issueCardConfig({ repository: "owner/private" });
  instance._visible = true;
  return instance;
}

test("filters and deduplicates newest issues and clamps configuration", () => {
  const config = issueCardConfig({ repository: " owner/private ", max_issues: 900, refresh_minutes: 0 });
  assert.equal(config.repository, "owner/private");
  assert.equal(config.max_issues, 100);
  assert.equal(config.refresh_minutes, 1);
  assert.throws(() => issueCardConfig({ repository: "https://github.com/x/y" }));
  const newer = { ...row, updated: "2026-12-03T10:00:00Z" };
  assert.deepEqual(issueCardRows([row, newer, { ...row, repo: "other/public" }, { ...row, number: -1 }], "OWNER/private", 20), [newer]);
});

test("non-admin makes no request and never renders private rows", async () => {
  let calls = 0;
  const c = card(async () => { calls++; return {}; }, false);
  c._rows = [row];
  c._config.title = "Private title";
  await c._load();
  c._render();
  assert.equal(calls, 0);
  assert.match(c.shadowRoot.innerHTML, /Wymagany dostęp administratora/);
  assert.doesNotMatch(c.shadowRoot.innerHTML, /owner\/private|Private title|alert\(1\)/);
});

test("admin card escapes titles and labels, creates only GitHub issue links", async () => {
  let request;
  const c = card(async (msg) => {
    request = msg;
    return { issues: [{ ...row, url: "javascript:alert(1)" }], total: 1, fetched_at: 1797410000 };
  });
  await c._load(true);
  assert.deepEqual(request, { type: "github_card/dashboard_issues", repository: "owner/private", refresh: true });
  assert.match(c.shadowRoot.innerHTML, /https:\/\/github.com\/owner\/private\/issues\/7/);
  assert.match(c.shadowRoot.innerHTML, /&lt;script&gt;/);
  assert.match(c.shadowRoot.innerHTML, /&lt;bad&gt;/);
  assert.doesNotMatch(c.shadowRoot.innerHTML, /<script>|javascript:|red;display:none/);
  c.disconnectedCallback();
  assert.deepEqual(c._rows, []);
});

test("response is discarded when visibility or authorization changes", async () => {
  let resolve;
  const c = card(() => new Promise((done) => { resolve = done; }));
  const pending = c._load();
  c._visible = false;
  c._syncVisibility();
  resolve({ issues: [row], total: 1 });
  await pending;
  assert.deepEqual(c._rows, []);
  assert.doesNotMatch(c.shadowRoot.innerHTML, /owner\/private/);
});

test("refresh failure clears previous private data", async () => {
  const c = card(async () => { throw new Error("secret transport error"); });
  c._rows = [row];
  await c._load();
  assert.deepEqual(c._rows, []);
  assert.match(c.shadowRoot.innerHTML, /Nie udało się pobrać zgłoszeń/);
  assert.doesNotMatch(c.shadowRoot.innerHTML, /owner\/private|secret transport error/);
  c.disconnectedCallback();
});


test("projects metadata is escaped, grouped, and redaction is shown without hiding issues", async () => {
  const c = card(async () => ({
    issues: [{ ...row, project: { status: "<In Progress>", priority: "High" } }, { ...row, number: 8 }],
    total: 2, project: { configured: true, matched: 1, redacted: 1 },
  }));
  c._config.group_by_status = true;
  await c._load();
  assert.match(c.shadowRoot.innerHTML, /&lt;In Progress&gt;/);
  assert.match(c.shadowRoot.innerHTML, /Priorytet: High/);
  assert.match(c.shadowRoot.innerHTML, /Brak dostępnego statusu/);
  assert.match(c.shadowRoot.innerHTML, /GitHub ukrył elementy projektu/);
  assert.match(c.shadowRoot.innerHTML, /Dopasowania w projekcie: 1/);
  assert.equal(c._rows.length, 2);
  c.disconnectedCallback();
  assert.equal(c._project, null);
});

test("project permission failure does not hide repository issues", async () => {
  const c = card(async () => ({
    issues: [row], total: 1, project: { configured: true, error: "project_access" },
  }));
  await c._load();
  assert.equal(c._rows.length, 1);
  assert.match(c.shadowRoot.innerHTML, /Dane projektu niedostępne/);
  c.disconnectedCallback();
});


test("project status and priority order follow GitHub options, unknown values last", () => {
  assert.deepEqual(issueOrder(["Analysis", "", "Backlog", "Testing", "Other"], ["Backlog", "Analysis", "Testing"]), ["Backlog", "Analysis", "Testing", "Other", ""]);
  const a = { ...row, number: 1, project: { status: "Backlog", priority: "P2" }, labels: [{ name: "area:ha" }] };
  const b = { ...row, number: 2, project: { status: "Analysis", priority: "P0" }, labels: [{ name: "area:homelab" }] };
  assert.deepEqual(issueFilterRows([a, b], {}, ["P0", "P2"], true), [b, a]);
  assert.deepEqual(issueFilterRows([a, b], { status: "Backlog", area: "area:ha" }), [a]);
  assert.deepEqual(issueFilterRows([a, b], { search: "#2" }), [b]);
  assert.deepEqual(issueFilterRows([a, b], { priority: "P0", area: "area:ha" }), []);
});

test("groups are collapsible, project order is preserved and optional metadata displayed", async () => {
  const c = card(async () => ({
    issues: [{ ...row, number: 1, project: { status: "Analysis" } }, { ...row, number: 2, project: { status: "Backlog", package: "Release A", target_date: "2027-01-05" } }],
    total: 2, project: { configured: true, matched: 2, redacted: 0, status_order: ["Backlog", "Analysis"] },
  }));
  c._config.group_by_status = true;
  c._config.collapse_groups = true;
  await c._load();
  const html = c.shadowRoot.innerHTML;
  assert.match(html, /<details data-group="0">/);
  assert.ok(html.indexOf('class="group">Backlog') < html.indexOf('class="group">Analysis'));
  assert.match(html, /Pakiet: Release A/);
  assert.match(html, /Termin: 2027-01-05/);
  assert.doesNotMatch(html, /Dopasowania w projekcie: 2/);
  c.disconnectedCallback();
});


test("table mode uses full grid width and filters arbitrary labels", async () => {
  const c = card(async () => ({ issues: [{ ...row, labels: [{ name: "bug" }], project: { status: "Backlog" } }, { ...row, number: 8, labels: [{ name: "enhancement" }] }], total: 2 }));
  c._config = issueCardConfig({ repository: "owner/private", view_mode: "table" });
  c._filters.label = "bug";
  await c._load();
  assert.equal(c.getGridOptions().columns, "full");
  assert.match(c.shadowRoot.innerHTML, /<table>/);
  assert.match(c.shadowRoot.innerHTML, /data-view-mode="table" aria-pressed="true"/);
  assert.match(c.shadowRoot.innerHTML, /issues\/7/);
  assert.doesNotMatch(c.shadowRoot.innerHTML, /issues\/8/);
  c.disconnectedCallback();
});

test("auto layout uses container width and legacy config remains compatible", () => {
  assert.equal(issueCardConfig({}).view_mode, "auto");
  assert.equal(issueCardConfig({ compact: true }).view_mode, "compact");
  assert.equal(issueCardConfig({ compact: false }).view_mode, "list");
  assert.equal(issueCardConfig({ view_mode: "vertical" }).view_mode, "list");
  assert.equal(issueCardConfig({ compact: true, view_mode: "auto" }).view_mode, "auto");
  assert.equal(issueLayout("auto", 320), "compact");
  assert.equal(issueLayout("auto", 550), "list");
  assert.equal(issueLayout("auto", 900), "table");
  assert.equal(issueLayout("table", 300), "table");
});

test("auto rendering changes with width and display limit is applied after label filtering", async () => {
  const c = card(async () => ({ issues: [{ ...row, number: 8, updated: "2026-12-10", labels: [{ name: "other" }] }, { ...row, labels: [{ name: "bug" }] }], total: 2 }));
  c._config = issueCardConfig({ repository: "owner/private", max_issues: 1, view_mode: "auto" });
  c._filters.label = "bug";
  c._width = 320;
  await c._load();
  assert.match(c.shadowRoot.innerHTML, /class="issue compact"/);
  assert.match(c.shadowRoot.innerHTML, /issues\/7/);
  assert.doesNotMatch(c.shadowRoot.innerHTML, /issues\/8/);
  c._width = 900;
  c._render();
  assert.match(c.shadowRoot.innerHTML, /<table>/);
  assert.match(c.shadowRoot.innerHTML, /data-view-mode="auto" aria-pressed="true"/);
  c.disconnectedCallback();
});

test("empty table and non-admin auto mode do not render private content", async () => {
  const c = card(async () => ({ issues: [], total: 0 }));
  c._config = issueCardConfig({ view_mode: "auto" });
  c._width = 900;
  await c._load();
  assert.match(c.shadowRoot.innerHTML, /Brak otwartych zgłoszeń/);
  c._hass.user.is_admin = false;
  c._rows = [row];
  c._render();
  assert.doesNotMatch(c.shadowRoot.innerHTML, /owner\/private|alert\(1\)/);
  c.disconnectedCallback();
});
