"""All the token user's own repositories, for the panel's My repositories tab, and their background fetch.

The Repositories tab shows live counters only for the repositories the GitHub integration follows (its sensors).
This tab lists every repository the token user owns, followed or not, with the same counters and latest activity,
read from one paginated GitHub GraphQL query with the access token of the GitHub integration (50 repositories per
page). Kept a few minutes; ``refresh`` asks GitHub again.

When an interval is set in Settings, ``pollers.OwnedPoller`` fetches them in the background (the panel then reads that
result) and, if chosen, notifies each new issue, pull request or release: a latest issue / pull request number
higher than at the previous fetch, or another latest release tag. The first fetch after a start only takes note.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections import Counter
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store

from .branches import CACHE_SECONDS, GRAPHQL_URL, _headers, _token, async_cached_viewer
from .const import (
    CONF_OWNED_NOTIFY_ISSUES,
    CONF_OWNED_NOTIFY_PULLS,
    CONF_OWNED_NOTIFY_RELEASES,
    CONF_OWNED_REFRESH_MINUTES,
    DEFAULT_OWNED_REFRESH_MINUTES,
    DOMAIN,
    MAX_REFRESH_MINUTES,
)

CACHE = "owned"
_LOGGER = logging.getLogger(__name__)

_STORE_KEY = "downloads_store"  # hass.data: the store of the highest totals and its data
_COUNT = "_count_releases"  # set on a fresh fetch: the downloads of every release are still to count

_LATEST = "first: 1, orderBy: {field: CREATED_AT, direction: DESC}"

QUERY = (
    """
query($endCursor: String) {
  viewer {
    login
    repositories(first: 50, after: $endCursor, ownerAffiliations: OWNER, privacy: PUBLIC, orderBy: {field: NAME, direction: ASC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        nameWithOwner url description isPrivate isFork isArchived pushedAt
        stargazerCount forkCount
        watchers { totalCount }
        issues(states: OPEN) { totalCount }
        closedIssues: issues(states: CLOSED) { totalCount }
        pullRequests(states: OPEN) { totalCount }
        merged: pullRequests(states: MERGED) { totalCount }
        discussions { totalCount }
        latestRelease { name tagName url releaseAssets(first: 100) { nodes { downloadCount } } }
        refs(refPrefix: "refs/tags/", first: 1, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) { nodes { name } }
        defaultBranchRef { target { ... on Commit { oid messageHeadline url } } }
        lastPull: pullRequests(LATEST) { nodes { title number url } }
        lastIssue: issues(LATEST) { nodes { title number url } }
        lastDiscussion: discussions(LATEST) { nodes { title number url } }
      }
    }
  }
}
"""
).replace("LATEST", _LATEST)

# Every release of one repository with the downloads of its assets, page by page: asked apart from QUERY, whose
# pages of 50 repositories would be too heavy for GitHub with them (a release may ship one file per language).
# Like the Marketplace, a release counts the downloads of the file it installs (``filename`` of hacs.json, else
# the first asset), not of the files it loads next (one per language): summed over every release, as the
# Marketplace counts only the latest
RELEASES = """
query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    hacs: object(expression: "HEAD:hacs.json") { ... on Blob { text } }
    releases(first: 50, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { releaseAssets(first: 100) { nodes { name downloadCount } } }
    }
  }
}
"""
MAX_RELEASE_PAGES = 40  # 2,000 releases per repository
PARALLEL_COUNTS = 2  # repositories counted at once (GitHub limits bursts)
COUNT_TRIES = 3  # a page turned down is asked again twice
COUNT_RETRY_SECONDS = 5  # pause before asking again, longer each time


@dataclass
class Owned:
    repositories: list[dict[str, Any]] = field(default_factory=list)
    login: str | None = None
    fetched_at: float | None = None
    error: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "repositories": self.repositories,
            "login": self.login,
            "fetched_at": self.fetched_at,
            "error": self.error,
        }


def _total(node: dict[str, Any], key: str) -> int:
    return int((node.get(key) or {}).get("totalCount") or 0)


def _first(node: dict[str, Any], key: str) -> dict[str, Any] | None:
    nodes = (node.get(key) or {}).get("nodes") or []
    return nodes[0] if nodes and nodes[0] else None


def _downloads(release: dict[str, Any]) -> int:
    """Downloads of a release: the sum over its assets."""
    assets = (release.get("releaseAssets") or {}).get("nodes") or []
    return sum(int((a or {}).get("downloadCount") or 0) for a in assets)


def _installed_downloads(release: dict[str, Any], filename: str) -> int:
    """Downloads of the file the Marketplace installs from a release: the asset named ``filename``, else the first."""
    assets = [a for a in (release.get("releaseAssets") or {}).get("nodes") or [] if a]
    asset = next((a for a in assets if filename and a.get("name") == filename), assets[0] if assets else None)
    return int((asset or {}).get("downloadCount") or 0)


def _releases_downloads(releases: dict[str, Any] | None, filename: str) -> int:
    """Downloads of a page of releases: the installed file of each, summed."""
    return sum(_installed_downloads(r, filename) for r in (releases or {}).get("nodes") or [] if r)


def _marketplace_file(node: dict[str, Any]) -> str:
    """The ``filename`` of the repository's hacs.json ("" when none)."""
    try:
        data = json.loads((node.get("hacs") or {}).get("text") or "{}")
    except ValueError:
        return ""
    name = data.get("filename") if isinstance(data, dict) else None
    return name if isinstance(name, str) else ""


def _numbered(item: dict[str, Any] | None) -> dict[str, Any] | None:
    if not item:
        return None
    return {"state": item.get("title") or "", "number": item.get("number"), "url": item.get("url")}


def repository(node: dict[str, Any]) -> dict[str, Any]:
    """One repository: the counters and the latest activity under the keys of the GitHub integration's sensors."""
    release = node.get("latestRelease") or None
    commit = ((node.get("defaultBranchRef") or {}).get("target")) or None
    tag = _first(node, "refs")
    name = node["nameWithOwner"]
    stats: dict[str, int | None] = {
        "stargazers_count": int(node.get("stargazerCount") or 0),
        "forks_count": int(node.get("forkCount") or 0),
        "subscribers_count": _total(node, "watchers"),
        "issues_count": _total(node, "issues"),
        "closed_issues_count": _total(node, "closedIssues") if isinstance(node.get("closedIssues"), dict) else None,
        "pulls_count": _total(node, "pullRequests"),
        "merged_pulls_count": _total(node, "merged"),
        "discussions_count": _total(node, "discussions"),
        "latest_release_downloads": _downloads(release) if release else None,
        # Every release, not only the latest (a new release does not bring it back to zero): counted after the list
        "downloads_total": None,
    }
    latest: dict[str, dict[str, Any] | None] = {
        "latest_release": (
            {
                "state": release.get("name") or release.get("tagName") or "",
                "tag": release.get("tagName"),
                "url": release.get("url"),
            }
            if release
            else None
        ),
        "latest_tag": (
            # A tag name may hold #, %, ? or spaces: encoded in its address
            {"state": tag["name"], "url": f"https://github.com/{name}/releases/tag/{quote(tag['name'], safe='')}"}
            if tag
            else None
        ),
        "latest_commit": (
            {"state": commit.get("messageHeadline") or "", "sha": commit.get("oid"), "url": commit.get("url")}
            if commit and commit.get("oid")
            else None
        ),
        "latest_pull_request": _numbered(_first(node, "lastPull")),
        "latest_issue": _numbered(_first(node, "lastIssue")),
        "latest_discussion": _numbered(_first(node, "lastDiscussion")),
    }
    out = {
        "name": name,
        "description": node.get("description") or "",
        "private": bool(node.get("isPrivate")),
        "fork": bool(node.get("isFork")),
        "archived": bool(node.get("isArchived")),
        "pushed": node.get("pushedAt"),
        "stats": stats,
        "latest": {k: v for k, v in latest.items() if v},
    }
    if release:  # a repository with releases has a latest one (the list's query stays as light as before)
        out[_COUNT] = True
    return out


def parse(pages: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], str | None]:
    """The repositories, by name (any case); the viewer's login."""
    repos: list[dict[str, Any]] = []
    login = None
    for page in pages:
        viewer = page.get("viewer") or {}
        login = login or viewer.get("login")
        repos += [
            repository(node)
            for node in (viewer.get("repositories") or {}).get("nodes") or []
            if node and node.get("nameWithOwner") and node.get("isPrivate") is False
        ]
    repos.sort(key=lambda r: r["name"].casefold())
    return repos, login


def _owned(pages: list[dict[str, Any]], now: float) -> Owned:
    repos, login = parse(pages)
    return Owned(repos, login, now)


def owned_interval(options: dict[str, Any]) -> int:
    """The background fetch interval of Settings, in minutes (0: off)."""
    try:
        minutes = int(options.get(CONF_OWNED_REFRESH_MINUTES, DEFAULT_OWNED_REFRESH_MINUTES))
    except (TypeError, ValueError):
        minutes = DEFAULT_OWNED_REFRESH_MINUTES
    return max(0, min(MAX_REFRESH_MINUTES, minutes))


async def _releases_page(
    session: aiohttp.ClientSession, token: str, owner: str, name: str, after: str | None
) -> tuple[dict[str, Any] | None, str | None]:
    """One page of a repository's releases, asked again after a pause when GitHub turns it down for a moment
    (rate limit, server error, query error): (repository, None), or (None, why) once it still fails."""
    why = None
    for attempt in range(COUNT_TRIES):
        if attempt:
            await asyncio.sleep(COUNT_RETRY_SECONDS * attempt)
        try:
            async with session.post(
                GRAPHQL_URL,
                json={"query": RELEASES, "variables": {"owner": owner, "name": name, "after": after}},
                headers=_headers(token),
                timeout=aiohttp.ClientTimeout(total=60),
            ) as resp:
                if resp.status != 200:
                    why = f"http_{resp.status}"
                    continue
                body = await resp.json()
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            why = type(err).__name__
            continue
        repository = (body.get("data") or {}).get("repository") or {}
        if body.get("errors") or repository.get("releases") is None:
            why = str(((body.get("errors") or [{}])[0] or {}).get("type") or "no_data")
            continue
        return repository, None
    return None, why


async def _count_releases(session: aiohttp.ClientSession, token: str, repo: dict[str, Any]) -> str | None:
    """Sets ``repo``'s total downloads over every release; on a failure leaves it unknown and says why."""
    owner, name = repo["name"].split("/", 1)
    total, after, filename = 0, None, ""
    has_assets = False
    for _ in range(MAX_RELEASE_PAGES):
        repository, why = await _releases_page(session, token, owner, name, after)
        if repository is None:
            return why
        releases = repository["releases"]
        if after is None:  # hacs.json, read with the first page
            filename = _marketplace_file(repository)
        has_assets = has_assets or any(
            any((r.get("releaseAssets") or {}).get("nodes") or []) for r in releases.get("nodes") or [] if r
        )
        total += _releases_downloads(releases, filename)
        info = releases.get("pageInfo") or {}
        if not info.get("hasNextPage"):
            break
        after = info.get("endCursor")
    else:
        return "too_many_releases"  # more releases than counted: no partial total
    repo["stats"]["downloads_total"] = total if has_assets else None
    return None


async def _downloads_store(hass: HomeAssistant) -> tuple[Store, dict[str, int]]:
    """The highest total downloads seen for each repository, kept across restarts (loaded once)."""
    data = hass.data.setdefault(DOMAIN, {})
    if _STORE_KEY not in data:
        store: Store = Store(hass, 1, f"{DOMAIN}.downloads")
        saved = await store.async_load()
        data[_STORE_KEY] = (store, saved if isinstance(saved, dict) else {})
    return data[_STORE_KEY]


async def _keep_highest(hass: HomeAssistant, repos: list[dict[str, Any]]) -> None:
    """A repository's total never goes down: the highest seen is kept (a release deleted, or a count that failed
    — then the last total known is shown rather than nothing)."""
    store, seen = await _downloads_store(hass)
    changed = False
    for repo in repos:
        name, stats = repo["name"], repo["stats"]
        before = seen.get(name)
        # Older versions stored zero even when no release had any assets.
        known = [v for v in (stats.get("downloads_total"), before or None) if isinstance(v, int)]
        if not known:
            continue
        best = max(known)
        stats["downloads_total"] = best
        if best != before:
            seen[name] = best
            changed = True
    if changed:
        store.async_delay_save(lambda: seen, 10)


async def _count_all_releases(hass: HomeAssistant, repos: list[dict[str, Any]]) -> None:
    """The total downloads of the repositories of a fresh fetch (each flagged once, so never counted twice)."""
    pending = [r for r in repos if r.pop(_COUNT, False)]
    token, error = _token(hass)
    if pending and not error and token:
        session = async_get_clientsession(hass)
        gate = asyncio.Semaphore(PARALLEL_COUNTS)

        async def one(repo: dict[str, Any]) -> str | None:
            async with gate:
                return await _count_releases(session, token, repo)

        failed = [why for why in await asyncio.gather(*(one(r) for r in pending)) if why]
        if failed:
            _LOGGER.warning(
                "Downloads of %d of %d repositories not counted this time (their last total is kept): %s",
                len(failed),
                len(pending),
                ", ".join(f"{why} ×{n}" for why, n in Counter(failed).most_common()),
            )
    if pending:
        await _keep_highest(hass, repos)


async def async_owned(hass: HomeAssistant, refresh: bool = False) -> Owned:
    """The token user's own repositories, from the cache unless stale or ``refresh`` — with a background fetch,
    its result is kept until the next one."""
    poller = hass.data.get(DOMAIN, {}).get("owned_poller")
    minutes = poller.minutes if poller else 0

    async def prepare(result: Owned) -> None:
        await _count_all_releases(hass, result.repositories)

    # Subscribers read current_owned directly, so publish only after all counts finish.
    lock = hass.data.setdefault(DOMAIN, {}).setdefault("owned_fetch_lock", asyncio.Lock())
    async with lock:
        return await async_cached_viewer(
            hass,
            CACHE,
            QUERY,
            refresh,
            _owned,
            lambda error: Owned(error=error),
            max(CACHE_SECONDS, minutes * 60 + 60),
            prepare=prepare,
        )


def current_owned(hass: HomeAssistant) -> Owned | None:
    """The last fetched list, without querying GitHub (None before the first fetch)."""
    if _token(hass)[1]:
        return None
    return hass.data.get(DOMAIN, {}).get(CACHE)


# What a notification follows, per kind (a key of notify.KINDS): its setting, and what is compared between fetches
NOTIFY = {
    "latest_issue": CONF_OWNED_NOTIFY_ISSUES,
    "latest_pull_request": CONF_OWNED_NOTIFY_PULLS,
    "latest_release": CONF_OWNED_NOTIFY_RELEASES,
}


def _mark(kind: str, latest: dict[str, Any] | None) -> Any:
    """What identifies the latest item of a kind: the number of an issue / pull request, the tag of a release."""
    if not latest:
        return None
    return latest.get("tag") or latest.get("state") if kind == "latest_release" else latest.get("number")


def news(before: dict[str, dict[str, Any]], repos: list[dict[str, Any]]) -> list[tuple[str, str, dict[str, Any]]]:
    """The new items since the previous fetch (``before``: name → kind → mark): ``(kind, repo, latest)``.

    A repository not seen before, or a kind without a previous item, says nothing new (a new repository's first
    issue is not notified).
    """
    found = []
    for repo in repos:
        old = before.get(repo["name"])
        if old is None:
            continue
        for kind in NOTIFY:
            latest = repo["latest"].get(kind)
            mark, previous = _mark(kind, latest), old.get(kind)
            if mark is None or previous is None or mark == previous:
                continue
            if kind != "latest_release" and not (
                isinstance(mark, int) and isinstance(previous, int) and mark > previous
            ):
                continue
            found.append((kind, repo["name"], latest))
    return found


def marks(repos: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {r["name"]: {kind: _mark(kind, r["latest"].get(kind)) for kind in NOTIFY} for r in repos}
