import assert from "node:assert/strict";
import { test } from "node:test";

globalThis.HTMLElement = class {
  constructor() { this.isConnected = true; }
  attachShadow() { this.shadowRoot = { innerHTML: "", querySelector: () => null }; }
};
globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
const { GitHubIssuesCard, issueCardConfig, issueCardRows } = await import("../src/github-card/issues-card.js");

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
