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
