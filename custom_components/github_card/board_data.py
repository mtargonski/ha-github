"""Bounded administrator-only Issues Board data using the existing OAuth and repository PAT."""

from __future__ import annotations

import asyncio
import copy
import hashlib
import json
import time

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .account import access_token
from .const import DOMAIN
from .items import GRAPHQL_URL, _FIELDS, _item
from .private_repositories import REPO_NAME, async_private_owned, pat_token
from .repositories import github_entry

MAX_REPOS = 40
MAX_PAGES = 10
BATCH = 5
ISSUE_LIMIT = 50
CACHE_KEY = "admin_issue_board"
CACHE_SECONDS = 30
SCOPE_QUERY = """
query($after: String) {
  viewer { login repositories(first: 100, after: $after, ownerAffiliations: OWNER,
    orderBy: {field: NAME, direction: ASC}) {
      nodes { nameWithOwner isPrivate isArchived }
      pageInfo { hasNextPage endCursor }
  } }
}
"""


async def _query(session, token, query, variables=None):
    """Return sanitized data, never raw API error messages or credentials."""
    try:
        async with session.post(
            GRAPHQL_URL,
            json={"query": query, "variables": variables or {}},
            headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
            timeout=aiohttp.ClientTimeout(total=25), allow_redirects=False,
        ) as response:
            if response.status != 200:
                return {}, f"http_{response.status}"
            body = await response.json()
        if not isinstance(body, dict) or not isinstance(body.get("data"), dict):
            return {}, "invalid_response"
        return body["data"], "partial_access" if body.get("errors") else None
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, TypeError):
        return {}, "cannot_connect"


async def _public_scope(session, token):
    if not token:
        return [], None, "no_oauth"
    names, login, cursor, seen = [], None, None, set()
    for _ in range(MAX_PAGES):
        data, error = await _query(session, token, SCOPE_QUERY, {"after": cursor})
        viewer = data.get("viewer") or {}
        page = viewer.get("repositories") or {}
        new_login = viewer.get("login")
        if not isinstance(new_login, str) or not new_login or (login and login != new_login):
            return [], None, error or "account_changed"
        login = new_login
        for row in page.get("nodes") or []:
            if not isinstance(row, dict) or row.get("isPrivate") is not False or row.get("isArchived"):
                continue
            name = row.get("nameWithOwner")
            if isinstance(name, str) and REPO_NAME.fullmatch(name):
                names.append(name)
        if error:
            return names, login, error
        info = page.get("pageInfo") or {}
        if not info.get("hasNextPage"):
            return names, login, None
        cursor = info.get("endCursor")
        if not isinstance(cursor, str) or not cursor or cursor in seen:
            break
        seen.add(cursor)
    return names, login, "repository_limit"


def _board_query(names, state):
    states = "[OPEN, CLOSED]" if state == "ALL" else state
    parts = []
    for i, repo in enumerate(names):
        owner, name = repo.split("/", 1)
        parts.append(
            f"r{i}: repository(owner: {json.dumps(owner)}, name: {json.dumps(name)}) {{ "
            "nameWithOwner isPrivate isArchived "
            "labels(first: 100) { nodes { name color } pageInfo { hasNextPage } } "
            f"issues(states: {states}, first: {ISSUE_LIMIT}, orderBy: {{field: UPDATED_AT, direction: DESC}}) "
            f"{{ totalCount nodes {{ {_FIELDS} state }} pageInfo {{ hasNextPage }} }} }}"
        )
    return "query { " + " ".join(parts) + " }"


async def _board_batch(session, token, names, private, state):
    data, error = await _query(session, token, _board_query(names, state))
    rows, catalog, totals = [], {}, {}
    limited = bool(error)
    for i, name in enumerate(names):
        node = data.get(f"r{i}")
        if (not isinstance(node, dict) or node.get("isPrivate") is not private or node.get("isArchived")
                or str(node.get("nameWithOwner", "")).casefold() != name.casefold()):
            limited = True
            continue
        labels = node.get("labels") or {}
        catalog[name] = [
            {"name": label["name"], "color": label.get("color", "")}
            for label in labels.get("nodes") or []
            if isinstance(label, dict) and isinstance(label.get("name"), str)
        ]
        issues = node.get("issues")
        if not isinstance(issues, dict) or type(issues.get("totalCount")) is not int:
            limited = True
            continue
        totals[name] = max(0, issues["totalCount"])
        limited |= bool((labels.get("pageInfo") or {}).get("hasNextPage") or (issues.get("pageInfo") or {}).get("hasNextPage"))
        for issue in issues.get("nodes") or []:
            if not isinstance(issue, dict) or type(issue.get("number")) is not int or issue["number"] < 1:
                limited = True
                continue
            actual = issue.get("state")
            if actual not in ("OPEN", "CLOSED") or (state != "ALL" and actual != state):
                limited = True
                continue
            row = _item(name, issue, False)
            row["state"] = actual
            rows.append(row)
            issue_labels = issue.get("labels") or {}
            limited |= int(issue_labels.get("totalCount") or 0) > len(row["labels"])
    return rows, catalog, totals, limited, error


async def async_board_data(hass: HomeAssistant, state="ALL", repository="", refresh=False):
    """Only enumerate accessible owned repositories; PAT is independently checked for private rows."""
    oauth, pat = access_token(hass, github_entry(hass)), pat_token(hass)
    if state not in ("OPEN", "CLOSED", "ALL"):
        return {"issues": [], "error": "invalid_state"}
    if repository and not REPO_NAME.fullmatch(repository):
        return {"issues": [], "error": "invalid_repository"}
    data = hass.data.setdefault(DOMAIN, {})
    key = hashlib.sha256(json.dumps([oauth, pat, state, repository.casefold()]).encode()).hexdigest()
    saved = data.get(CACHE_KEY)
    if not refresh and saved and saved[0] == key and time.monotonic() - saved[1] < CACHE_SECONDS:
        return copy.deepcopy(saved[2])
    data.pop(CACHE_KEY, None)
    if not oauth and not pat:
        return {"issues": [], "error": "no_token"}
    session = async_get_clientsession(hass)
    public, login, public_error = await _public_scope(session, oauth)
    private = await async_private_owned(hass, pat) if pat else None
    if pat_token(hass) != pat or access_token(hass, github_entry(hass)) != oauth:
        return {"issues": [], "error": "account_changed"}
    private_error = private.error if private else None
    if private and login and private.login and login.casefold() != private.login.casefold():
        private_error = "account_mismatch"
    private_names = [
        row["name"] for row in private.repositories if not row.get("archived")
    ] if private and not private_error else []
    # A name is represented once. Private access is never inferred from OAuth.
    names = {name.casefold(): (name, False) for name in public}
    names.update({name.casefold(): (name, True) for name in private_names})
    repositories = sorted((name for name, _ in names.values()), key=str.casefold)
    if repository and repository.casefold() not in names:
        return {"issues": [], "repositories": repositories, "error": "not_found"}
    selected = [names[repository.casefold()]] if repository else [names[name.casefold()] for name in repositories]
    limited = len(selected) > MAX_REPOS or bool(public_error or private_error)
    selected = selected[:MAX_REPOS]
    rows, catalog, totals, errors = [], {}, {}, []
    for token, is_private in ((oauth, False), (pat, True)):
        scope = [name for name, flag in selected if flag == is_private]
        if not token:
            continue
        for start in range(0, len(scope), BATCH):
            if pat_token(hass) != pat or access_token(hass, github_entry(hass)) != oauth:
                return {"issues": [], "error": "account_changed"}
            items, labels, counts, partial, error = await _board_batch(session, token, scope[start:start+BATCH], is_private, state)
            rows.extend(items)
            catalog.update(labels)
            totals.update(counts)
            limited |= partial
            if error:
                errors.append(error)
            if error in ("http_401", "http_403", "http_429"):
                break
    if pat_token(hass) != pat or access_token(hass, github_entry(hass)) != oauth:
        return {"issues": [], "error": "account_changed"}
    total = sum(totals.values())
    result = {
        "issues": sorted(rows, key=lambda row: row.get("updated") or "", reverse=True),
        "repositories": repositories,
        "label_catalog": catalog,
        "total": total,
        "repository_totals": totals,
        "catalog_limited": limited or len(totals) != len(selected),
        "warning": private_error or public_error or (errors[0] if errors else None),
        "state": state,
        "fetched_at": time.time(),
    }
    if selected and not totals:
        result["error"] = "cannot_read_issues"
    if not names and (public_error or private_error):
        result["error"] = private_error or public_error
    if not result.get("error") and not result["catalog_limited"]:
        data[CACHE_KEY] = (key, time.monotonic(), copy.deepcopy(result))
    return result
