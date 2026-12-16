"""Optional private discussion and release counters, never persisted.

Only the administrator-owned repository response invokes this reader.
Unknown or truncated counts are never represented as zero.
"""
from __future__ import annotations

import asyncio
import copy
import hashlib
import json
import time

from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .account import access_token
from .board_data import _query
from .const import DOMAIN
from .owned import _marketplace_file
from .private_repositories import REPO_NAME, pat_token
from .repositories import github_entry

CACHE = "private_extra_metrics"
TTL = 300
MAX_REPOS = 20
MAX_PAGES = 10
MAX_REQUESTS = 40
DISCUSSIONS = """
query($owner: String!, $name: String!) {
  viewer { login }
  rateLimit { remaining }
  repository(owner: $owner, name: $name) {
    nameWithOwner isPrivate discussions { totalCount }
  }
}
"""
RELEASES = """
query($owner: String!, $name: String!, $after: String) {
  viewer { login }
  rateLimit { remaining }
  repository(owner: $owner, name: $name) {
    nameWithOwner isPrivate
    hacs: object(expression: "HEAD:hacs.json") { ... on Blob { text } }
    releases(first: 25, after: $after) {
      totalCount pageInfo { hasNextPage endCursor }
      nodes { id releaseAssets(first: 100) {
        totalCount pageInfo { hasNextPage }
        nodes { name downloadCount }
      } }
    }
  }
}
"""


def _number(value):
    return value if type(value) is int and value >= 0 else None


def _node(data, name, login):
    viewer = (data.get("viewer") or {}).get("login")
    row = data.get("repository")
    if (not isinstance(viewer, str) or viewer.casefold() != login.casefold()
            or not isinstance(row, dict) or row.get("isPrivate") is not True
            or str(row.get("nameWithOwner", "")).casefold() != name.casefold()):
        return None
    return row


async def _repo_metrics(read, name, login):
    owner, repo = name.split("/", 1)
    variables = {"owner": owner, "name": repo}
    stats = {}
    data, error = await read(DISCUSSIONS, variables)
    node = _node(data, name, login)
    if node is not None and not error:
        count = _number((node.get("discussions") or {}).get("totalCount"))
        if count is not None:
            stats["discussions_count"] = count
    if error in ("http_401", "http_429", "rate_limit", "budget", "account_changed"):
        return stats
    # Match the existing public metric: installed asset per release, not all assets.
    # An explicit hacs filename wins, otherwise use the first asset.
    total, after, seen, releases_seen = 0, None, set(), set()
    filename = None
    expected = None
    for _ in range(MAX_PAGES):
        data, error = await read(RELEASES, {**variables, "after": after})
        node = _node(data, name, login)
        if error or node is None:
            return stats
        if filename is None:
            filename = _marketplace_file(node)
        releases = node.get("releases")
        if not isinstance(releases, dict):
            return stats
        count = _number(releases.get("totalCount"))
        if count is None or (expected is not None and expected != count):
            return stats
        expected = count
        nodes = releases.get("nodes")
        if not isinstance(nodes, list):
            return stats
        for release in nodes:
            if not isinstance(release, dict) or not isinstance(release.get("id"), str) or release["id"] in releases_seen:
                return stats
            releases_seen.add(release["id"])
            assets = release.get("releaseAssets")
            if not isinstance(assets, dict):
                return stats
            info = assets.get("pageInfo")
            rows = assets.get("nodes")
            if (not isinstance(info, dict) or info.get("hasNextPage") is not False
                    or not isinstance(rows, list) or _number(assets.get("totalCount")) != len(rows)):
                return stats
            if any(not isinstance(a, dict) or not isinstance(a.get("name"), str)
                   or _number(a.get("downloadCount")) is None for a in rows):
                return stats
            if rows:
                asset = next((a for a in rows if filename and a["name"] == filename), rows[0])
                total += asset["downloadCount"]
        info = releases.get("pageInfo")
        if not isinstance(info, dict) or type(info.get("hasNextPage")) is not bool:
            return stats
        if not info["hasNextPage"]:
            if len(releases_seen) == expected:
                stats["downloads_total"] = total
            return stats
        after = info.get("endCursor")
        if not isinstance(after, str) or not after or after in seen:
            return stats
        seen.add(after)
    return stats


async def async_enrich_private_metrics(hass, token, private, refresh=False):
    """Enrich a copy of an already authorized snapshot. Cache only counters in RAM."""
    if private.error or not private.login or private.items is None:
        return private
    oauth = access_token(hass, github_entry(hass))
    def unchanged():
        return pat_token(hass) == token and access_token(hass, github_entry(hass)) == oauth

    names = sorted({row["name"] for row in private.repositories if row.get("private") is True
                    and not row.get("archived") and isinstance(row.get("name"), str)
                    and REPO_NAME.fullmatch(row["name"])}, key=str.casefold)
    if not names:
        return private
    key = hashlib.sha256(json.dumps([token, oauth, private.login, names]).encode()).hexdigest()
    data = hass.data.setdefault(DOMAIN, {})
    lock = data.setdefault("private_extra_metrics_lock", asyncio.Lock())
    async with lock:
        if not unchanged():
            data.pop(CACHE, None)
            return type(private)(error="account_changed")
        saved = data.get(CACHE)
        if not refresh and saved and saved[0] == key and time.monotonic() - saved[1] < TTL:
            metrics = copy.deepcopy(saved[2])
        else:
            data.pop(CACHE, None)
            session = async_get_clientsession(hass)
            requests = 0
            stopped = False

            async def read(query, variables):
                nonlocal requests, stopped
                if not unchanged():
                    stopped = True
                    return {}, "account_changed"
                if stopped or requests >= MAX_REQUESTS:
                    return {}, "budget"
                requests += 1
                result, error = await _query(session, token, query, variables)
                if not unchanged():
                    stopped = True
                    return {}, "account_changed"
                if error in ("http_401", "http_429") or (result.get("rateLimit") or {}).get("remaining", 1000) < 100:
                    stopped = True
                    return {}, "rate_limit"
                return result, error

            metrics = {}
            for name in names[:MAX_REPOS]:
                if stopped or requests >= MAX_REQUESTS:
                    break
                metrics[name] = await _repo_metrics(read, name, private.login)
            if not unchanged():
                return type(private)(error="account_changed")
            # Cache bounded partial answers as well to avoid hammering denied endpoints.
            data[CACHE] = (key, time.monotonic(), copy.deepcopy(metrics))
        if not unchanged():
            data.pop(CACHE, None)
            return type(private)(error="account_changed")
        result = copy.deepcopy(private)
        for row in result.repositories:
            if row["name"] in metrics:
                row.setdefault("stats", {}).update(metrics[row["name"]])
        return result
