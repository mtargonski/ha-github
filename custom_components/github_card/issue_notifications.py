"""Opt-in, read-only issue workflow notifications.

Only explicitly selected repositories are read. The persisted baseline contains
salted fingerprints and issue states, never issue titles, URLs, numbers or tokens.
Events and notifications carry aggregate counts only.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import re
import secrets
import time
from collections import Counter
from typing import Any

import voluptuous as vol
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store

from .account import access_token
from .board_data import _query
from .const import DOMAIN, ISSUE_NOTIFY_DEFAULTS as NOTIFY_DEFAULTS
from .pollers import IntervalPoller
from .private_repositories import REPO_NAME, pat_token
from .repositories import github_entry

STORAGE_KEY = f"{DOMAIN}.issue_notifications"
EVENT = f"{DOMAIN}_issue_workflow"
MAX_REPOS = 5
MAX_PAGES = 5
PAGE_SIZE = 100
TARGET = re.compile(r"notify\.mobile_app_[a-z0-9_]+")
QUERY = """
query($owner: String!, $name: String!, $after: String) {
  viewer { login }
  rateLimit { remaining }
  repository(owner: $owner, name: $name) {
    nameWithOwner isPrivate isArchived
    issues(states: [OPEN, CLOSED], first: 100, after: $after,
      orderBy: {field: CREATED_AT, direction: ASC}) {
      totalCount pageInfo { hasNextPage endCursor }
      nodes { number state labels(first: 100) { nodes { name } pageInfo { hasNextPage } } }
    }
  }
}
"""

def _parts(value: str) -> list[str]:
    return list(dict.fromkeys(part.strip().casefold() for part in value.split(",") if part.strip()))


def _csv(pattern, maximum):
    def validate(value):
        if not isinstance(value, str) or len(value) > 1000:
            raise vol.Invalid("invalid list")
        parts = _parts(value)
        if len(parts) > maximum or any(not pattern.fullmatch(part) for part in parts):
            raise vol.Invalid("invalid list")
        return ",".join(parts)
    return validate


NOTIFY_SCHEMA = {
    vol.Optional("issue_notify_enabled"): bool,
    vol.Optional("issue_notify_repositories"): _csv(REPO_NAME, MAX_REPOS),
    vol.Optional("issue_notify_prefix"): vol.All(str, vol.Match(r"^[a-z0-9][a-z0-9_.-]{0,39}$")),
    vol.Optional("issue_notify_statuses"): _csv(re.compile(r"[^\x00-\x1f\x7f,]{1,80}"), 20),
    vol.Optional("issue_notify_targets"): _csv(TARGET, 5),
    vol.Optional("issue_notify_minutes"): vol.All(int, vol.Range(min=5, max=1440)),
    vol.Optional("issue_notify_new"): bool,
    vol.Optional("issue_notify_closed"): bool,
    vol.Optional("issue_notify_events"): bool,
}


def notification_config(options):
    """Validate persisted settings too; malformed options disable the watcher."""
    try:
        values = {k: options.get(k, v) for k, v in NOTIFY_DEFAULTS.items()}
        return vol.Schema(NOTIFY_SCHEMA)(values)
    except vol.Invalid:
        return dict(NOTIFY_DEFAULTS)


def _digest(salt: str, *parts: Any) -> str:
    return hmac.new(bytes.fromhex(salt), json.dumps(parts, ensure_ascii=False).encode(), hashlib.sha256).hexdigest()


def _status(row, prefix):
    start = prefix + ":"
    labels = row.get("labels")
    if not isinstance(labels, dict) or (labels.get("pageInfo") or {}).get("hasNextPage"):
        raise ValueError("incomplete_labels")
    nodes = labels.get("nodes")
    if not isinstance(nodes, list):
        raise ValueError("incomplete_labels")
    values = set()
    for label in nodes:
        if not isinstance(label, dict) or not isinstance(label.get("name"), str):
            raise ValueError("incomplete_labels")
        name = label["name"].casefold()
        if name.startswith(start) and name[len(start):].strip():
            values.add(name[len(start):].strip())
    # No status, or ambiguous status: never announce a guessed transition.
    return next(iter(values)) if len(values) == 1 else None


async def _viewer(session, token):
    if not token:
        return None, None
    data, error = await _query(session, token, "query { viewer { login } rateLimit { remaining } }")
    login = (data.get("viewer") or {}).get("login")
    if error or not isinstance(login, str) or not login:
        return None, error or "account_unavailable"
    if (data.get("rateLimit") or {}).get("remaining", 1000) < 100:
        return None, "rate_limit"
    return login.casefold(), None


async def _read_repo(session, token, repo, private, login, prefix):
    """Return a complete bounded snapshot, or no snapshot on any uncertain page."""
    owner, name = repo.split("/", 1)
    cursor = None
    seen = set()
    rows = {}
    total = None
    for _ in range(MAX_PAGES):
        data, error = await _query(session, token, QUERY, {"owner": owner, "name": name, "after": cursor})
        if error:
            return None, error
        if (data.get("rateLimit") or {}).get("remaining", 1000) < 100:
            return None, "rate_limit"
        viewer = (data.get("viewer") or {}).get("login")
        if not isinstance(viewer, str) or viewer.casefold() != login:
            return None, "account_changed"
        node = data.get("repository")
        if not isinstance(node, dict) or node.get("isArchived"):
            return None, "repo_unavailable"
        if str(node.get("nameWithOwner", "")).casefold() != repo or node.get("isPrivate") is not private:
            return None, "repo_unavailable"
        issues = node.get("issues")
        if not isinstance(issues, dict) or type(issues.get("totalCount")) is not int:
            return None, "incomplete_issues"
        count = issues["totalCount"]
        if count < 0 or count > PAGE_SIZE * MAX_PAGES or (total is not None and count != total):
            return None, "issue_limit"
        total = count
        nodes = issues.get("nodes")
        if not isinstance(nodes, list):
            return None, "incomplete_issues"
        for row in nodes:
            if not isinstance(row, dict) or type(row.get("number")) is not int or row["number"] < 1:
                return None, "incomplete_issues"
            if row["number"] in rows or row.get("state") not in ("OPEN", "CLOSED"):
                return None, "incomplete_issues"
            try:
                rows[row["number"]] = (row["state"], _status(row, prefix))
            except ValueError:
                return None, "incomplete_labels"
        info = issues.get("pageInfo")
        if not isinstance(info, dict) or type(info.get("hasNextPage")) is not bool:
            return None, "incomplete_issues"
        if not info["hasNextPage"]:
            return (rows, None) if len(rows) == total else (None, "incomplete_issues")
        cursor = info.get("endCursor")
        if not isinstance(cursor, str) or not cursor or cursor in seen:
            return None, "incomplete_issues"
        seen.add(cursor)
    return None, "issue_limit"


async def _public_visibility(session, token, repo, login):
    """Check visibility before requesting any issue nodes with OAuth."""
    owner, name = repo.split("/", 1)
    data, error = await _query(session, token,
        "query($owner: String!, $name: String!) { viewer { login } rateLimit { remaining } repository(owner: $owner, name: $name) { nameWithOwner isPrivate isArchived } }",
        {"owner": owner, "name": name})
    if error:
        return False, error
    if (data.get("rateLimit") or {}).get("remaining", 1000) < 100:
        return False, "rate_limit"
    viewer = (data.get("viewer") or {}).get("login")
    if not isinstance(viewer, str) or viewer.casefold() != login:
        return False, "account_changed"
    node = data.get("repository")
    if not isinstance(node, dict) or node.get("isArchived") or str(node.get("nameWithOwner", "")).casefold() != repo:
        return False, "repo_unavailable"
    return node.get("isPrivate") is False, "repo_unavailable"


async def async_read_workflow(hass, config, oauth, pat):
    """No OAuth private rows, no PAT rows from a different identity."""
    session = async_get_clientsession(hass)
    public_login, error = await _viewer(session, oauth)
    if error:
        return None, error
    private_login, error = await _viewer(session, pat)
    if error:
        return None, error
    if public_login and private_login and public_login != private_login:
        return None, "account_mismatch"
    if not public_login and not private_login:
        return None, "no_token"
    result = {}
    for repo in _parts(config["issue_notify_repositories"]):
        rows, error = None, "repo_unavailable"
        if oauth:
            is_public, error = await _public_visibility(session, oauth, repo, public_login)
            if is_public:
                rows, error = await _read_repo(session, oauth, repo, False, public_login, config["issue_notify_prefix"])
        # OAuth cannot supply private data. A PAT may independently authorize it.
        if rows is None and pat and error not in ("rate_limit", "http_429", "http_403", "http_401", "account_changed"):
            rows, error = await _read_repo(session, pat, repo, True, private_login, config["issue_notify_prefix"])
        if rows is None:
            return None, error
        result.update({(repo, number): value for number, value in rows.items()})
    return result, None


def calculate_changes(salt, old, rows, config):
    """Hash identities/statuses before storage; only counts leave the detector."""
    current = {}
    counts = Counter()
    watched = set(_parts(config["issue_notify_statuses"]))
    for (repo, number), (state, status) in rows.items():
        key = _digest(salt, repo, number)
        stamp = _digest(salt, status)
        previous = old.get(key) if old is not None else None
        current[key] = [state, stamp]
        if old is None:
            continue
        if previous is None:
            if config["issue_notify_new"]:
                counts["new"] += 1
            continue
        changed = previous[1] != stamp
        # A done label and the later issue closure are one logical completion.
        completed = (state == "CLOSED" and previous[0] != "CLOSED" and previous[1] != _digest(salt, "done")) or (
            status == "done" and changed and previous[0] != "CLOSED"
        )
        if completed and config["issue_notify_closed"]:
            counts["completed"] += 1
        elif changed and status and (not watched or status in watched):
            counts["testing" if status == "testing" else "status_changed"] += 1
    return current, dict(counts)


class IssueWorkflowPoller(IntervalPoller):
    name = "issue workflow"
    def __init__(self, hass: HomeAssistant, options):
        super().__init__(hass, options)
        self._store = Store(hass, 1, STORAGE_KEY, private=True)
        self._lock = asyncio.Lock()
        self._active = False
        self._next = 0.0
        self._failures = 0
        self.last_result = "disabled"
        self._last_config = None
        self._last_scan_at = None
        self._last_success_at = None
        self._last_issue_count = None
        self._last_changes = {}
        self._last_delivery = None
        self._last_test = None
        self._last_manual = {"scan": -60.0, "test": -60.0}

    def _interval(self):
        config = notification_config(self._options())
        return config["issue_notify_minutes"] if (
            config["issue_notify_enabled"] and config["issue_notify_repositories"]
            and (config["issue_notify_targets"] or config["issue_notify_events"])
        ) else 0

    @callback
    def async_start(self):
        self._active = True
        self._last_config = notification_config(self._options())
        stop = super().async_start()
        @callback
        def _stop():
            self._active = False
            stop()
        return _stop

    @callback
    def async_reschedule(self):
        config = notification_config(self._options())
        changed = config != self._last_config
        self._last_config = config
        if changed:
            self._next = 0.0
            self._failures = 0
        if not self._interval():
            self.last_result = "disabled"
        super().async_reschedule()
        if changed and self._interval():
            self.async_refresh_soon()

    def diagnostics(self):
        """Aggregate, in-memory diagnostics; timestamps are Unix seconds."""
        now = time.time()
        delay = max(0.0, self._next - time.monotonic())
        return {
            "status": self.last_result, "busy": self._lock.locked(),
            "last_scan_at": self._last_scan_at, "last_success_at": self._last_success_at,
            "issue_count": self._last_issue_count, "changes": dict(self._last_changes),
            "backoff_until": now + delay if delay else None,
            "next_scan_estimate": max(now, self._last_scan_at + self._interval() * 60, now + delay)
                if self._interval() and self._last_scan_at is not None else None,
            "delivery": dict(self._last_delivery) if self._last_delivery else None,
            "test_delivery": dict(self._last_test) if self._last_test else None,
        }

    async def async_action(self, action):
        """Explicit administrator request; respect the same lock, backoff and cooldown."""
        if action not in ("scan", "test"):
            return "invalid_action"
        if not self._active or not self._interval():
            return "disabled"
        now = time.monotonic()
        if self._lock.locked():
            return "busy"
        if now - self._last_manual[action] < 30:
            return "cooldown"
        if action == "scan" and now < self._next:
            return "backoff"
        self._last_manual[action] = now
        if action == "scan":
            await self._fetch()
            return self.last_result
        async with self._lock:
            config = notification_config(self._options())
            credentials = self._credentials()
            if not config["issue_notify_targets"]:
                return "no_recipient"
            pl = (self._hass.config.language or "").startswith("pl")
            self._last_test = await self._send_mobile(config, credentials,
                "Test powiadomienia GitHub Card" if pl else "GitHub Card notification test")
            return self._last_test["result"]

    def _credentials(self):
        return access_token(self._hass, github_entry(self._hass)), pat_token(self._hass)

    def _unchanged(self, config, credentials):
        return self._active and bool(self._interval()) and notification_config(self._options()) == config and self._credentials() == credentials

    async def _fetch(self):
        if not self._active or not self._interval():
            self.last_result = "disabled"
            return
        if self._lock.locked() or time.monotonic() < self._next:
            return
        async with self._lock:
            self._last_scan_at = time.time()
            config = notification_config(self._options())
            credentials = self._credentials()
            rows, error = await async_read_workflow(self._hass, config, *credentials)
            if not self._unchanged(config, credentials):
                self.last_result = "account_or_settings_changed"
                return
            if rows is None:
                self._failures += 1
                self._next = time.monotonic() + min(3600, config["issue_notify_minutes"] * 60 * 2 ** min(self._failures, 6))
                self.last_result = error or "read_failed"
                return
            try:
                stored = await self._store.async_load() or {}
            except Exception:
                self.last_result = "storage_failed"
                return
            if not isinstance(stored, dict):
                stored = {}
            salt = stored.get("salt")
            if not isinstance(salt, str) or not re.fullmatch(r"[a-f0-9]{64}", salt):
                salt = secrets.token_hex(32)
                stored = {}
            scope = _digest(salt, *credentials, config["issue_notify_repositories"], config["issue_notify_prefix"])
            old = stored.get("marks") if stored.get("scope") == scope else None
            if not isinstance(old, dict) or any(
                not isinstance(key, str) or not isinstance(value, list) or len(value) != 2 or value[0] not in ("OPEN", "CLOSED")
                for key, value in old.items()
            ):
                old = None
            marks, counts = calculate_changes(salt, old, rows, config)
            if not self._unchanged(config, credentials):
                return
            # At-most-once delivery: save before notifying. A crash between save
            # and delivery can lose a notification, but cannot replay private data.
            try:
                await self._store.async_save({"salt": salt, "scope": scope, "marks": marks})
            except Exception:
                self.last_result = "storage_failed"
                return
            self._failures = 0
            self._next = 0.0
            self._last_success_at = time.time()
            self._last_issue_count = len(rows)
            self._last_changes = counts
            self.last_result = "baseline" if old is None else "ok"
            if not counts or not self._unchanged(config, credentials):
                return
            await self._deliver(config, credentials, counts)

    async def _deliver(self, config, credentials, counts):
        hass = self._hass
        pl = (hass.config.language or "").startswith("pl")
        captions = {
            "new": "Nowe zadania" if pl else "New issues",
            "testing": "Gotowe do testów" if pl else "Ready for testing",
            "completed": "Zakończone zadania" if pl else "Completed issues",
            "status_changed": "Zmiana statusu" if pl else "Status changes",
        }
        message = "\n".join(f"{captions[k]}: {v}" for k, v in counts.items())
        if config["issue_notify_events"]:
            for kind, count in counts.items():
                if not self._unchanged(config, credentials):
                    return
                hass.bus.async_fire(EVENT, {"kind": kind, "count": count})
        self._last_delivery = await self._send_mobile(config, credentials, message)
        if self._last_delivery["result"] in ("recipient_unavailable", "delivery_failed"):
            self.last_result = self._last_delivery["result"]

    async def _send_mobile(self, config, credentials, message):
        hass = self._hass
        accepted = failed = 0
        result = "no_recipient"
        for target in _parts(config["issue_notify_targets"]):
            if not self._unchanged(config, credentials):
                result = "account_or_settings_changed"
                break
            service = target.split(".", 1)[1]
            if not TARGET.fullmatch(target) or not hass.services.has_service("notify", service):
                failed += 1
                result = "recipient_unavailable"
                continue
            try:
                await hass.services.async_call("notify", service, {"title": "GitHub Card", "message": message,
                    "data": {"url": "/github-config", "clickAction": "/github-config"}}, blocking=True)
                accepted += 1
                if not failed:
                    result = "accepted"
            except Exception:
                failed += 1
                result = "delivery_failed"
        return {"at": time.time(), "accepted": accepted, "failed": failed, "result": result}
