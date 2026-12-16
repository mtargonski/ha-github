"""Read repository label catalogs using existing credentials, never a separate token."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .items import GRAPHQL_URL
from .private_repositories import REPO_NAME

MAX_CATALOG_REPOS = 30
BATCH = 10


async def _catalog_batch(session, token: str, names: list[str], private: bool) -> tuple[dict, bool]:
    aliases = {}
    parts = []
    for i, repo in enumerate(names):
        owner, name = repo.split("/", 1)
        alias = f"r{i}"
        aliases[alias] = repo
        parts.append(
            f"{alias}: repository(owner: {json.dumps(owner)}, name: {json.dumps(name)}) "
            "{ nameWithOwner isPrivate labels(first: 100) { nodes { name color } pageInfo { hasNextPage } } }"
        )
    try:
        async with session.post(
            GRAPHQL_URL, json={"query": "query { " + " ".join(parts) + " }"},
            headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
            timeout=aiohttp.ClientTimeout(total=15), allow_redirects=False,
        ) as response:
            if response.status != 200:
                return {}, False
            body = await response.json()
        data = body.get("data") or {}
        result = {}
        truncated = False
        for alias, repo in aliases.items():
            node = data.get(alias)
            if not isinstance(node, dict) or node.get("isPrivate") is not private:
                continue
            if str(node.get("nameWithOwner", "")).casefold() != repo.casefold():
                continue
            labels = node.get("labels")
            if not isinstance(labels, dict) or not isinstance(labels.get("nodes"), list):
                continue
            result[repo] = [
                {"name": label["name"], "color": label.get("color", "")}
                for label in labels["nodes"] if isinstance(label, dict) and isinstance(label.get("name"), str)
            ]
            truncated |= bool((labels.get("pageInfo") or {}).get("hasNextPage"))
        return result, truncated
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, TypeError, AttributeError):
        return {}, False


async def async_issue_label_catalog(
    hass: HomeAssistant, repositories: list[str], oauth: str | None, pat: str | None,
) -> tuple[dict[str, list[dict[str, Any]]], bool]:
    """Only read labels of repositories already authorized by the issue request.

    OAuth catalogs are public only; private catalogs require the repository PAT.
    Results stay in the individual administrator request, never in shared caches.
    Bounds are explicit so a large account cannot trigger unbounded API calls.
    """
    names = list(dict.fromkeys(name for name in repositories if isinstance(name, str) and REPO_NAME.fullmatch(name)))
    limited = len(names) > MAX_CATALOG_REPOS
    names = names[:MAX_CATALOG_REPOS]
    catalog = {}
    session = async_get_clientsession(hass)
    for token, private in ((oauth, False), (pat, True)):
        if not token:
            continue
        remaining = [name for name in names if name not in catalog]
        for start in range(0, len(remaining), BATCH):
            rows, truncated = await _catalog_batch(session, token, remaining[start:start+BATCH], private)
            catalog.update(rows)
            limited |= truncated
    return catalog, limited or len(catalog) != len(names)
