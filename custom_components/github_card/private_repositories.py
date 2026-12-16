"""Read-only private repository access, isolated from OAuth and background data."""

from __future__ import annotations

import asyncio
import copy
import hashlib
import json
import re
import time
from dataclasses import dataclass, field
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .items import GRAPHQL_URL, Items, Mine, _FIELDS, _mine_item, build_query, parse
from .account import access_token
from .const import DOMAIN
from .repositories import github_entry
from .owned import Owned
from .pat_auth import PAT_KEY, validate_pat
from .settings import config_entry

REPOS_URL = "https://api.github.com/user/repos"
REPO_NAME = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
MAX_PAGES = 20
PAGE_SIZE = 100
ITEM_BATCH = 10
MAX_ITEM_REPOS = 100
PRIVATE_SNAPSHOT_TTL = 30
PRIVATE_CACHE = "private_admin_snapshot"


@dataclass
class PrivateOwned:
    """A private list for a single administrator request; never stored in HA."""

    repositories: list[dict[str, Any]] = field(default_factory=list)
    login: str | None = None
    error: str | None = None
    items: Items | None = None


def pat_token(hass: HomeAssistant) -> str | None:
    """Read the secret from config entry data, not from panel settings."""
    entry = config_entry(hass)
    token = entry.data.get(PAT_KEY) if entry else None
    return token if isinstance(token, str) and token else None


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}


def private_repository(row: dict[str, Any]) -> dict[str, Any] | None:
    """Map REST metadata to the panel shape; unknown counters are not invented."""
    name = row.get("full_name")
    if row.get("private") is not True or not isinstance(name, str) or not REPO_NAME.fullmatch(name):
        return None
    return {
        "name": name,
        "description": row.get("description") or "",
        "private": True,
        "pat_only": True,
        "fork": bool(row.get("fork")),
        "archived": bool(row.get("archived")),
        "pushed": row.get("pushed_at"),
        "stats": {
            "stargazers_count": row.get("stargazers_count"),
            "forks_count": row.get("forks_count"),
            "subscribers_count": row.get("subscribers_count"),
            # REST open_issues_count also counts pull requests; don't display it as issues.
        },
        "latest": {},
    }


async def _private_pages(session: aiohttp.ClientSession, token: str) -> list[dict[str, Any]]:
    """Read only private repositories accessible to this token."""
    rows: list[dict[str, Any]] = []
    for page in range(1, MAX_PAGES + 1):
        async with session.get(
            REPOS_URL,
            params={"visibility": "private", "affiliation": "owner", "per_page": PAGE_SIZE, "page": page},
            headers=_headers(token),
            timeout=aiohttp.ClientTimeout(total=20),
            allow_redirects=False,
        ) as response:
            if response.status != 200:
                raise ValueError(f"http_{response.status}")
            body = await response.json()
        if not isinstance(body, list):
            raise ValueError("invalid_response")
        rows.extend(item for item in body if isinstance(item, dict))
        if len(body) < PAGE_SIZE:
            return rows
    raise ValueError("too_many_repositories")


async def async_private_owned(hass: HomeAssistant, token: str) -> PrivateOwned:
    """Read private metadata on demand; discard a response if credentials changed."""
    try:
        session = async_get_clientsession(hass)
        login = await validate_pat(session, token)
        rows = await _private_pages(session, token)
        repos = [repo for row in rows if (repo := private_repository(row)) is not None]
        if pat_token(hass) != token:
            return PrivateOwned(error="account_changed")
        return PrivateOwned(repos, login)
    except (aiohttp.ClientError, asyncio.TimeoutError):
        return PrivateOwned(error="cannot_connect")
    except ValueError as err:
        code = str(err)
        allowed = {"invalid_token", "cannot_connect", "invalid_response", "too_many_repositories"}
        return PrivateOwned(error=code if code in allowed or re.fullmatch(r"http_[0-9]{3}", code) else "invalid_response")


def merge_owned(public: Owned, private: PrivateOwned) -> dict[str, Any]:
    """Preserve the OAuth response and add only distinct, authorized private rows."""
    result = public.as_dict()
    result["pat_enabled"] = True
    if public.login and private.login and public.login.casefold() != private.login.casefold():
        private = PrivateOwned(error="account_mismatch")
    result["pat_error"] = private.error or (private.items.error if private.items else None)
    result["oauth_error"] = public.error
    if not private.error:
        combined = {row["name"].casefold(): row for row in public.repositories}
        for row in private.repositories:
            key = row["name"].casefold()
            if key not in combined:
                combined[key] = row
            else:
                existing = combined[key]
                stats = {**row.get("stats", {}), **{k: v for k, v in existing.get("stats", {}).items() if v is not None}}
                combined[key] = {**existing, "stats": stats}
        result["repositories"] = sorted(combined.values(), key=lambda row: row["name"].casefold())
        result["login"] = public.login or private.login
        result["error"] = None
        result["fetched_at"] = time.time()
    result["global_counts"] = global_counts(result["repositories"], bool(result.get("pat_error") or result.get("oauth_error")))
    return result


def global_counts(repositories, partial=False):
    """Administrator-only totals; distinguish unknown values from zero."""
    rows = [row for row in repositories if not row.get("archived")]
    result = {}
    for key in ("issues_count", "closed_issues_count", "pulls_count", "merged_pulls_count",
                "stargazers_count", "forks_count", "subscribers_count", "discussions_count", "downloads_total"):
        known = [row["stats"][key] for row in rows if type(row.get("stats", {}).get(key)) is int]
        result[key] = {"value": sum(known) if known else None, "known": len(known), "repositories": len(rows),
                       "complete": not partial and len(known) == len(rows)}
    return result


async def _private_batch(hass: HomeAssistant, token: str, repos: list[str]) -> Items:
    """Fetch a bounded batch of private repositories, with no background cache."""
    if not repos:
        return Items(fetched_at=time.time())
    if not all(REPO_NAME.fullmatch(repo) for repo in repos):
        return Items(error="invalid")
    query = build_query(repos).replace("nameWithOwner ", "nameWithOwner isPrivate watchers { totalCount } closedIssues: issues(states: CLOSED) { totalCount } mergedPulls: pullRequests(states: MERGED) { totalCount } ")
    try:
        session = async_get_clientsession(hass)
        async with session.post(
            GRAPHQL_URL,
            json={"query": query},
            headers=_headers(token),
            timeout=aiohttp.ClientTimeout(total=30),
            allow_redirects=False,
        ) as response:
            if response.status != 200:
                return Items(error=f"http_{response.status}")
            body = await response.json()
        if pat_token(hass) != token:
            return Items(error="account_changed")
        if not isinstance(body, dict) or not isinstance(body.get("data"), dict):
            return Items(error="pat_permissions_or_query")
        data = body.get("data") or {}
        # Only the requested aliases and confirmed private repository names can be returned.
        allowed = {repo.casefold() for repo in repos}
        private = {
            key: node
            for key, node in data.items()
            if key != "viewer"
            and isinstance(node, dict)
            and node.get("isPrivate") is True
            and str(node.get("nameWithOwner", "")).casefold() in allowed
            and all(isinstance(node.get(field), dict) and type(node[field].get("totalCount")) is int
                    and isinstance(node[field].get("nodes"), list) for field in ("issues", "pullRequests"))
        }
        issues, pulls, totals = parse(private)
        for node in private.values():
            counts = totals[node["nameWithOwner"]]
            for field, key in (("watchers", "watchers"), ("closedIssues", "closed_issues"), ("mergedPulls", "merged_pulls")):
                value = (node.get(field) or {}).get("totalCount")
                if type(value) is int and value >= 0:
                    counts[key] = value
        if len(totals) != len(allowed):
            return Items(issues, pulls, totals, time.time(), error="pat_partial_access")
        return Items(issues, pulls, totals, time.time())
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, KeyError, TypeError, AttributeError):
        return Items(error="cannot_read_private_items")


async def async_private_items(hass: HomeAssistant, repo: str) -> Items:
    """Fetch one private repository's open items, without shared caches or pollers."""
    token = pat_token(hass)
    if not token:
        return Items(error="no_pat")
    items = await _private_batch(hass, token, [repo])
    if items.error == "pat_partial_access":
        return Items(error="not_found")
    return items


async def _fetch_private_snapshot(hass: HomeAssistant, token: str) -> PrivateOwned:
    """Load counts before expansion and open items for the administrator's tabs."""
    owned = await async_private_owned(hass, token)
    if owned.error:
        return owned
    names = list(dict.fromkeys(row["name"] for row in owned.repositories))
    combined = Items(fetched_at=time.time())
    if len(names) > MAX_ITEM_REPOS:
        combined.error = "pat_repository_limit"
    for start in range(0, min(len(names), MAX_ITEM_REPOS), ITEM_BATCH):
        if pat_token(hass) != token:
            return PrivateOwned(error="account_changed")
        result = await _private_batch(hass, token, names[start : start + ITEM_BATCH])
        if result.error == "account_changed" or pat_token(hass) != token:
            return PrivateOwned(error="account_changed")
        combined.issues.extend(result.issues)
        combined.pulls.extend(result.pulls)
        combined.totals.update(result.totals)
        if result.error:
            combined.error = result.error
            if result.error in ("http_401", "http_403", "http_429"):
                return PrivateOwned(error=result.error)
    totals = {name.casefold(): counts for name, counts in combined.totals.items()}
    for row in owned.repositories:
        if counts := totals.get(row["name"].casefold()):
            row["stats"].update(issues_count=counts["issues"], pulls_count=counts["pulls"])
            for key, field in (("watchers", "subscribers_count"), ("closed_issues", "closed_issues_count"), ("merged_pulls", "merged_pulls_count")):
                if key in counts:
                    row["stats"][field] = counts[key]
    owned.items = combined
    return owned


async def async_private_snapshot(hass: HomeAssistant, token: str, refresh: bool = False) -> PrivateOwned:
    """Short-lived administrator-only snapshot; never persisted or used by public pollers."""
    cache = hass.data.setdefault(DOMAIN, {})
    oauth = access_token(hass, github_entry(hass))
    key = hashlib.sha256((token + "\\0" + (oauth or "")).encode()).hexdigest()
    if pat_token(hass) != token:
        cache.pop(PRIVATE_CACHE, None)
        return PrivateOwned(error="account_changed")
    saved = cache.get(PRIVATE_CACHE)
    if saved and saved[0] != key:
        cache.pop(PRIVATE_CACHE, None)
        saved = None
    if not refresh and saved and time.monotonic() - saved[1] < PRIVATE_SNAPSHOT_TTL:
        return copy.deepcopy(saved[2])
    cache.pop(PRIVATE_CACHE, None)
    answer = await _fetch_private_snapshot(hass, token)
    if pat_token(hass) != token or access_token(hass, github_entry(hass)) != oauth:
        cache.pop(PRIVATE_CACHE, None)
        return PrivateOwned(error="account_changed")
    if not answer.error and answer.items is not None and not answer.items.error:
        cache[PRIVATE_CACHE] = (key, time.monotonic(), copy.deepcopy(answer))
    return answer


PRIVATE_MINE_PAGES = 5


async def async_private_mine(hass: HomeAssistant, token: str) -> PrivateOwned:
    """Search the PAT user's own private PRs, including permitted collaborator repositories."""
    oauth = access_token(hass, github_entry(hass))
    session = async_get_clientsession(hass)
    try:
        login = await validate_pat(session, token)
        rows, repositories, cursor, seen = [], {}, None, set()
        limited = False
        for _ in range(PRIVATE_MINE_PAGES):
            after = f", after: {json.dumps(cursor)}" if cursor else ""
            query = (
                "query { viewer { login } "
                'search(query: "is:pr is:open author:@me archived:false", type: ISSUE, first: 100'
                + after + ") { issueCount pageInfo { hasNextPage endCursor } nodes { "
                + f"... on PullRequest {{ {_FIELDS} isDraft reviewDecision repository {{ nameWithOwner isPrivate isArchived }} }} }} }} }}"
            )
            async with session.post(
                GRAPHQL_URL, json={"query": query}, headers=_headers(token),
                timeout=aiohttp.ClientTimeout(total=25), allow_redirects=False,
            ) as response:
                if response.status != 200:
                    return PrivateOwned(error=f"http_{response.status}")
                body = await response.json()
            if pat_token(hass) != token or access_token(hass, github_entry(hass)) != oauth:
                return PrivateOwned(error="account_changed")
            data = body.get("data") or {}
            viewer = (data.get("viewer") or {}).get("login")
            search = data.get("search")
            if not isinstance(viewer, str) or viewer.casefold() != login.casefold() or not isinstance(search, dict):
                return PrivateOwned(error="pat_permissions_or_query")
            limited |= bool(body.get("errors"))
            for node in search.get("nodes") or []:
                if not isinstance(node, dict):
                    continue
                repo = node.get("repository") or {}
                name = repo.get("nameWithOwner")
                if (repo.get("isPrivate") is not True or repo.get("isArchived") or not isinstance(name, str)
                        or not REPO_NAME.fullmatch(name) or type(node.get("number")) is not int or node["number"] < 1
                        or ((node.get("author") or {}).get("login") or "").casefold() != login.casefold()):
                    continue
                rows.append(_mine_item(node))
                repositories[name.casefold()] = {"name": name, "private": True}
            info = search.get("pageInfo") or {}
            if not info.get("hasNextPage"):
                break
            cursor = info.get("endCursor")
            if not isinstance(cursor, str) or not cursor or cursor in seen:
                limited = True
                break
            seen.add(cursor)
        else:
            limited = True
        items = Items(pulls=_merge_items([], rows), fetched_at=time.time(), error="pat_search_limit" if limited else None)
        return PrivateOwned(list(repositories.values()), login, items=items)
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, TypeError, AttributeError):
        return PrivateOwned(error="cannot_read_private_items")


def merge_mine(public: Mine, private: PrivateOwned) -> dict[str, Any]:
    """Own authorized private PRs, distinct from others' PRs in To handle."""
    result = public.as_dict()
    if public.viewer and private.login and public.viewer.casefold() != private.login.casefold():
        private = PrivateOwned(error="account_mismatch")
    result["pat_error"] = private.error or (private.items.error if private.items else None)
    if private.error or private.items is None or not private.login:
        return result
    eligible = {row["name"].casefold() for row in private.repositories if not row.get("archived")}
    rows = [row for row in private.items.pulls if row["repo"].casefold() in eligible
            and (row.get("author") or "").casefold() == private.login.casefold()]
    result["pulls"] = _merge_items(public.pulls, rows)
    result["viewer"] = public.viewer or private.login
    result["oauth_error"] = public.error
    result["error"] = None
    result["pending"] = False
    result["fetched_at"] = time.time()
    result["pat_truncated"] = sum(max(0, counts.get("pulls", 0) -
        sum(row["repo"] == name for row in private.items.pulls))
        for name, counts in private.items.totals.items() if name.casefold() in eligible)
    return result


def _merge_items(public: list[dict], private: list[dict]) -> list[dict]:
    """Prefer the current private item over its duplicate from OAuth."""
    by_key = {(row["repo"].casefold(), row["number"]): row for row in [*public, *private]}
    return sorted(by_key.values(), key=lambda row: row.get("updated") or "", reverse=True)


def merge_todo(public: Items, private: PrivateOwned) -> dict[str, Any]:
    """Merge private open issues and others' PRs for the existing admin-only tabs."""
    result = public.as_dict()
    owner = next(iter(public.totals), None)
    if owner and private.login and owner.casefold() != private.login.casefold():
        private = PrivateOwned(error="account_mismatch")
    result["pat_enabled"] = True
    result["pat_error"] = private.error or (private.items.error if private.items else None)
    result["oauth_error"] = public.error
    if private.error or private.items is None:
        return result
    eligible = {row["name"].casefold() for row in private.repositories if not row.get("archived")}
    login = (private.login or "").casefold()
    issues = [row for row in private.items.issues if row["repo"].casefold() in eligible]
    pulls = [
        row for row in private.items.pulls
        if row["repo"].casefold() in eligible and (row.get("author") or "").casefold() != login
    ]
    result["issues"] = _merge_items(public.issues, issues)
    result["pulls"] = _merge_items(public.pulls, pulls)
    result["error"] = None
    result["pending"] = False
    result["fetched_at"] = time.time()
    # Counts from distinct private repositories can be added to known public-only rows.
    # A capped OAuth search may overlap unseen private rows: never report an inflated exact total.
    totals_limited = bool(public.error or private.items.error)
    totals = {}
    for kind in ("issues", "pulls"):
        public_rows = getattr(public, kind)
        private_rows = issues if kind == "issues" else pulls
        public_count = max(len(public_rows), sum(counts.get(kind, 0) for counts in public.totals.values()))
        covered = {name.casefold(): counts for name, counts in private.items.totals.items() if name.casefold() in eligible}
        known_private = 0
        for repo, counts in covered.items():
            visible = sum(row["repo"].casefold() == repo for row in private_rows)
            if kind == "issues":
                known_private += max(visible, counts.get("issues", 0))
            else:
                all_pulls = sum(row["repo"].casefold() == repo for row in private.items.pulls)
                totals_limited |= counts.get("pulls", 0) > all_pulls
                known_private += visible
        outside = sum(row["repo"].casefold() not in covered for row in public_rows)
        totals[kind] = max(public_count, len(result[kind]), outside + known_private)
        totals_limited |= public_count > len(public_rows)
    result["totals"] = {owner or private.login or "account": totals}
    result["totals_limited"] = totals_limited
    result["pat_truncated"] = sum(
        max(0, counts["issues"] - sum(row["repo"] == name for row in private.items.issues))
        for name, counts in private.items.totals.items()
        if name.casefold() in eligible
    )
    return result
