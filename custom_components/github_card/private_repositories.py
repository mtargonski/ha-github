"""Read-only private repository access, isolated from OAuth and background data."""

from __future__ import annotations

import asyncio
import re
import time
from dataclasses import dataclass, field
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .items import GRAPHQL_URL, Items, build_query, parse
from .owned import Owned
from .pat_auth import PAT_KEY, validate_pat
from .settings import config_entry

REPOS_URL = "https://api.github.com/user/repos"
REPO_NAME = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
MAX_PAGES = 20
PAGE_SIZE = 100


@dataclass
class PrivateOwned:
    """A private list for a single administrator request; never stored in HA."""

    repositories: list[dict[str, Any]] = field(default_factory=list)
    login: str | None = None
    error: str | None = None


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
    result["pat_error"] = private.error
    result["oauth_error"] = public.error
    if not private.error:
        combined = {row["name"].casefold(): row for row in public.repositories}
        for row in private.repositories:
            combined.setdefault(row["name"].casefold(), row)
        result["repositories"] = sorted(combined.values(), key=lambda row: row["name"].casefold())
        result["login"] = public.login or private.login
        result["error"] = None
        result["fetched_at"] = time.time()
    return result


async def async_private_items(hass: HomeAssistant, repo: str) -> Items:
    """Fetch one private repository's open items, without shared caches or pollers."""
    token = pat_token(hass)
    if not token:
        return Items(error="no_pat")
    if not REPO_NAME.fullmatch(repo):
        return Items(error="invalid")
    # Use the same result shape as OAuth, but explicitly verify private visibility.
    query = build_query([repo]).replace("nameWithOwner ", "nameWithOwner isPrivate ", 1)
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
        if not isinstance(body, dict) or body.get("errors"):
            return Items(error="pat_permissions_or_query")
        data = body.get("data") or {}
        node = data.get("r0") or {}
        if node.get("isPrivate") is not True:
            return Items(error="not_found")
        issues, pulls, totals = parse(data)
        return Items(issues, pulls, totals, time.time())
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, KeyError, TypeError, AttributeError):
        return Items(error="cannot_read_private_items")
